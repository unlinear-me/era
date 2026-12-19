import {
  type SyncApplyResult,
  canonicalStringify,
  computeChecksum,
  lifecycleTime,
  logLifecycleTime,
  mergedDiffers,
  reconcileEntries
} from '../syncUtils'
import { logger } from '../../platform/logger'
import type { DataManager } from '../../db/dataManager'
import type { LogEntry } from '@shared/types/log'
import type { Task } from '@shared/types/task'
import { remoteFileChanged, type SyncContext } from './SyncContext'

const CONCURRENCY_LIMIT = 10
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

export interface SyncableEntry {
  id: string
}

/**
 * Describes an entity stored remotely as one file per calendar month.
 */
export interface DatedEntity<T extends SyncableEntry> {
  label: string
  /** File name prefix before the month, e.g. `goals-`. */
  monthPrefix: string
  lifecycleTime: (entry: T) => number
  compare: (a: T, b: T) => number
  getAllDates: (dm: DataManager) => Promise<string[]>
  /** The dates of one month (`YYYY-MM`) that hold entries, deleted ones included. */
  getDatesInMonth: (dm: DataManager, month: string) => string[]
  read: (dm: DataManager, date: string) => Promise<T[]>
  write: (dm: DataManager, date: string, entries: T[]) => Promise<SyncApplyResult>
  /** Which of the given ids were purged. */
  getPurgedAmong?: (dm: DataManager, ids: string[]) => Set<string>
  /** Called with every entry written locally once all dates are done. */
  afterWrites?: (dm: DataManager, entries: T[]) => void
}

export const logsEntity: DatedEntity<LogEntry> = {
  label: 'logs',
  monthPrefix: 'logs-',
  lifecycleTime: logLifecycleTime,
  compare: (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  getAllDates: (dm) => dm.getAllLogDates(),
  getDatesInMonth: (dm, month) => dm.logsRepo.getLogDatesInMonth(month),
  read: (dm, date) => dm.getLogs(date),
  write: (dm, date, entries) => dm.applySyncedLogs(date, entries)
}

export const goalsEntity: DatedEntity<Task> = {
  label: 'goals',
  monthPrefix: 'goals-',
  lifecycleTime,
  compare: (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  getAllDates: (dm) => dm.getAllGoalDates(true),
  getDatesInMonth: (dm, month) => dm.goalsRepo.getGoalDatesInMonth(month),
  read: (dm, date) => dm.getGoalsForSync(date),
  write: (dm, date, entries) => dm.setGoals(date, entries, true),
  getPurgedAmong: (dm, ids) => dm.getPurgedAmong(ids),
  afterWrites: (dm, goals) => dm.relinkCarriedGoals(goals)
}

type Days<T> = Map<string, T[]>

const monthOf = (date: string): string => date.slice(0, 7)

/** The month or date between the prefix and the extension, or null for other files. */
function nameKey(name: string, prefix: string, pattern: RegExp): string | null {
  if (!name.startsWith(prefix) || !name.endsWith('.json')) return null
  const key = name.slice(prefix.length, -'.json'.length)
  return pattern.test(key) ? key : null
}

async function readLocalMonth<T extends SyncableEntry>(
  dm: DataManager,
  entity: DatedEntity<T>,
  month: string
): Promise<Days<T>> {
  const days: Days<T> = new Map()
  for (const date of entity.getDatesInMonth(dm, month)) {
    const entries = await entity.read(dm, date)
    if (entries.length > 0) days.set(date, entries)
  }
  return days
}

function serialize<T>(days: Days<T>): string {
  const sorted = [...days].sort(([a], [b]) => (a < b ? -1 : 1))
  return JSON.stringify({ version: 1, days: Object.fromEntries(sorted) })
}

/** Equal for the same entries, whatever order they are stored in. */
function hashDays<T extends SyncableEntry>(days: Days<T>): string {
  const sorted = [...days].map(([date, entries]) => [
    date,
    [...entries].sort((a, b) => (a.id < b.id ? -1 : 1))
  ])
  return computeChecksum(canonicalStringify(Object.fromEntries(sorted)))
}

function parseMonthFile<T>(raw: string): Days<T> {
  const parsed = JSON.parse(raw) as { days?: Record<string, unknown> } | null
  if (!parsed?.days || typeof parsed.days !== 'object') throw new Error('Not a month file')
  const days: Days<T> = new Map()
  for (const [date, entries] of Object.entries(parsed.days)) {
    if (!DATE_RE.test(date) || !Array.isArray(entries)) throw new Error(`Invalid day "${date}"`)
    days.set(date, entries as T[])
  }
  return days
}

async function collectMonths<T extends SyncableEntry>(
  ctx: SyncContext,
  entity: DatedEntity<T>,
  targetDates: string[]
): Promise<string[]> {
  const months = new Set(targetDates.map(monthOf))
  if (!ctx.isIncremental) {
    for (const date of await entity.getAllDates(ctx.dataManager)) months.add(monthOf(date))
  }
  for (const { name } of ctx.remoteFiles) {
    const month = nameKey(name, entity.monthPrefix, MONTH_RE)
    const isNew = !ctx.localManifest.files[name] || remoteFileChanged(ctx, name)
    if (month && (!ctx.isIncremental || isNew)) months.add(month)
  }
  // Newest first: recent days are the ones the user is looking at
  return [...months].sort().reverse()
}

interface SyncOutcome<T> {
  changedDates: Set<string>
  vacatedDates: Set<string>
  written: T[]
}

async function syncMonth<T extends SyncableEntry>(
  ctx: SyncContext,
  entity: DatedEntity<T>,
  month: string,
  outcome: SyncOutcome<T>
): Promise<void> {
  ctx.checkActive()
  const { dataManager, provider, localManifest, syncId } = ctx
  const fileName = `${entity.monthPrefix}${month}.json`
  const remoteFile = ctx.remoteFiles.find((f) => f.name === fileName)
  const known = localManifest.files[fileName]

  const upload = async (days: Days<T>, localHash: string): Promise<void> => {
    const body = serialize(days)
    const checksum = computeChecksum(body)
    // Uploading identical content would make every other device read it again
    const identical = remoteFile?.md5Checksum === checksum
    if (!identical) ctx.checkActive()
    const res = identical
      ? undefined
      : await provider.writeRemoteFile(fileName, body, remoteFile?.id, syncId)
    localManifest.files[fileName] = {
      fileId: res?.fileId ?? remoteFile?.id,
      checksum,
      remoteModifiedTime: res ? res.modifiedTime : remoteFile?.modifiedTime,
      localHash,
      localTimestamp: 0
    }
  }

  const remoteUnchanged =
    Boolean(remoteFile && known) &&
    ((Boolean(remoteFile!.md5Checksum) && remoteFile!.md5Checksum === known!.checksum) ||
      (Boolean(remoteFile!.modifiedTime) && remoteFile!.modifiedTime === known!.remoteModifiedTime))

  if (remoteUnchanged || !remoteFile) {
    const local = await readLocalMonth(dataManager, entity, month)
    if (!remoteFile && local.size === 0) return
    const hash = hashDays(local)
    if (remoteUnchanged && known!.localHash === hash) {
      known!.remoteModifiedTime = remoteFile!.modifiedTime ?? known!.remoteModifiedTime
      return
    }
    if (local.size > 0) {
      await upload(local, hash)
      return
    }
  }

  const remoteRaw = remoteFile
    ? await provider.readRemoteFile(remoteFile.name, remoteFile.id, syncId, ctx.getSignal())
    : null
  if (remoteFile && remoteRaw === null) return

  // An unreadable file is treated as empty, so the merge below replaces it with local data.
  // Other devices whose entries were in it see the new file, find them missing and upload them again.
  let remote: Days<T> = new Map()
  let remoteCorrupt = false
  try {
    if (remoteRaw !== null) remote = parseMonthFile<T>(remoteRaw)
  } catch (err) {
    remoteCorrupt = true
    logger.warn(
      provider.providerId,
      `Failed to parse ${fileName}, replacing it with local data:`,
      err
    )
  }

  // Only the ids of the date being merged are looked up
  const merge = (a: T[], b: T[]): T[] => {
    const ids = [...a, ...b].map((e) => e.id)
    const purgedIds = entity.getPurgedAmong?.(dataManager, ids)
    return reconcileEntries(a, b, entity.lifecycleTime, entity.compare, purgedIds)
  }

  // Read after the downloads, so edits made in the meantime are kept
  const localDates = entity.getDatesInMonth(dataManager, month)
  const merged: Days<T> = new Map()
  let remoteDiffers = false
  for (const date of new Set([...localDates, ...remote.keys()])) {
    ctx.checkActive()
    const local = await entity.read(dataManager, date)
    let entries = merge(local, remote.get(date) ?? [])
    if (mergedDiffers(entries, local, entity.lifecycleTime)) {
      const applied = await entity.write(dataManager, date, entries)
      applied.vacatedDates.forEach((d) => outcome.vacatedDates.add(d))
      // Copies left behind by a move are dropped here and from the remote file
      entries = entries.filter((e) => !applied.superseded.has(e.id))
      if (mergedDiffers(entries, local, entity.lifecycleTime)) outcome.changedDates.add(date)
      outcome.written.push(...entries)
    }
    if (entries.length > 0) merged.set(date, entries)
    if (mergedDiffers(entries, remote.get(date) ?? [], entity.lifecycleTime)) remoteDiffers = true
  }

  const localHash = hashDays(await readLocalMonth(dataManager, entity, month))
  if (remoteDiffers || remoteCorrupt) {
    await upload(merged, localHash)
  } else if (remoteFile) {
    localManifest.files[fileName] = {
      fileId: remoteFile.id,
      checksum: remoteFile.md5Checksum,
      remoteModifiedTime: remoteFile.modifiedTime,
      localHash,
      localTimestamp: 0
    }
  }
}

/** Reconciles every relevant month of an entity with the remote store. */
export async function syncDatedEntity<T extends SyncableEntry>(
  ctx: SyncContext,
  entity: DatedEntity<T>,
  targetDates: string[]
): Promise<{ changed: boolean; changedDates: string[]; vacatedDates: string[] }> {
  const months = await collectMonths(ctx, entity, targetDates)
  const outcome: SyncOutcome<T> = { changedDates: new Set(), vacatedDates: new Set(), written: [] }

  let next = 0
  const errors: unknown[] = []
  const worker = async (): Promise<void> => {
    while (next < months.length && errors.length === 0) {
      try {
        await syncMonth(ctx, entity, months[next++], outcome)
      } catch (err) {
        errors.push(err)
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY_LIMIT }, worker))
  if (errors.length > 0) throw errors[0]

  if (outcome.written.length > 0) entity.afterWrites?.(ctx.dataManager, outcome.written)
  const changedDates = [...new Set([...outcome.changedDates, ...outcome.vacatedDates])]
  return {
    changed: changedDates.length > 0,
    changedDates,
    vacatedDates: [...outcome.vacatedDates]
  }
}
