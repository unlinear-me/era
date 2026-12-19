import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { logger } from '../platform/logger'
import { type Task } from '@shared/types/task'
import { type LogEntry } from '@shared/types/log'
import { type SyncTarget } from '@shared/types/sync'

interface FileManifestEntry {
  fileId?: string
  checksum?: string
  remoteModifiedTime?: string
  /** Fingerprint of the local entries the last time they matched the remote file. */
  localHash?: string
  localTimestamp: number
}

export interface SyncManifest {
  version: number
  lastSyncedAt: number
  files: Record<string, FileManifestEntry>
  wipedAt?: number
}

/** The part of a manifest that outlives a disconnect. */
export interface SyncAccountRecord {
  lastSyncedAt: number
  wipedAt?: number
}

export type { SyncTarget }

/** What happened to entries that are stored under a different date than the synced file's. */
export interface SyncApplyResult {
  /** Incoming entries that were skipped because a newer version lives under another date. */
  superseded: Set<string>
  /** Dates that entries were moved away from; their files still list them. */
  vacatedDates: Set<string>
}

export function computeChecksum(content: string): string {
  return crypto.createHash('md5').update(content).digest('hex')
}

export function canonicalStringify(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj)
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(canonicalStringify).join(',') + ']'
  }
  // Undefined properties do not survive JSON, so they must not affect the result
  const keys = Object.keys(obj as Record<string, unknown>)
    .filter((k) => (obj as Record<string, unknown>)[k] !== undefined)
    .sort()
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalStringify((obj as Record<string, unknown>)[k]))
      .join(',') +
    '}'
  )
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])
const RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT'
])
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded'])

export function isRetryableError(err: unknown): boolean {
  const e = err as {
    response?: { status?: number }
    status?: number
    reason?: string
    code?: string
    cause?: { code?: string }
  } | null
  const status = e?.response?.status ?? e?.status
  if (status !== undefined) {
    return (
      RETRYABLE_STATUS.has(status) || (status === 403 && RATE_LIMIT_REASONS.has(e?.reason ?? ''))
    )
  }
  // fetch() wraps network failures and keeps their code on the cause
  return RETRYABLE_CODES.has(e?.code ?? '') || RETRYABLE_CODES.has(e?.cause?.code ?? '')
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 1000
): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err: unknown) {
      if (!isRetryableError(err) || attempt === maxAttempts) throw err
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.random() * 500
      await new Promise((r) => setTimeout(r, delay))
    }
  }
  throw new Error('Unreachable')
}

export function idSetsDiffer(a: { id: string }[], b: { id: string }[]): boolean {
  if (a.length !== b.length) return true
  const setA = new Set(a.map((x) => x.id))
  for (const item of b) {
    if (!setA.has(item.id)) return true
  }
  return false
}

export function mergedDiffers<T extends { id: string }>(
  merged: T[],
  original: T[],
  lifecycleFn?: (item: T) => number
): boolean {
  if (merged.length !== original.length) return true
  if (!lifecycleFn) return idSetsDiffer(merged, original)
  const origMap = new Map(original.map((o) => [o.id, o]))
  for (const m of merged) {
    const o = origMap.get(m.id)
    if (!o) return true
    if (lifecycleFn(m) !== lifecycleFn(o)) return true
    const mDel = (m as { deletedAt?: string }).deletedAt || undefined
    const oDel = (o as { deletedAt?: string }).deletedAt || undefined
    if (mDel !== oDel) return true
    // reconcileEntries can keep a completion without changing the winner's timestamps
    if ((m as { status?: unknown }).status !== (o as { status?: unknown }).status) return true
  }
  return false
}

const CLOCK_SKEW_TOLERANCE_MS = 60000

/** Whether a deleted replica was deleted after the restore at `restoredAt`, which it still carries. */
function hasSeenRestore(deleted: { restoredAt?: string }, restoredAt: string): boolean {
  const seen = Date.parse(deleted.restoredAt ?? '')
  const restore = Date.parse(restoredAt)
  return !Number.isNaN(seen) && !Number.isNaN(restore) && seen >= restore
}

export function shouldIncomingOverwrite<
  T extends { id: string; deletedAt?: string; restoredAt?: string }
>(incoming: T, existing: T, getTime: (item: T) => number): boolean {
  const incomingTime = getTime(incoming)
  const existingTime = getTime(existing)

  // 1. Explicit restoration intent overrides tombstones:
  // If one replica has an explicit restore timestamp that is at or after (or concurrent with) the other's deletion,
  // the restoration intent wins over the tombstone. A tombstone that already carries that restore (or a later
  // one) was deleted after seeing it, so the restore has nothing left to undo and the normal rules decide.
  if (
    incoming.restoredAt &&
    !incoming.deletedAt &&
    existing.deletedAt &&
    !hasSeenRestore(existing, incoming.restoredAt)
  ) {
    const restoredTime = new Date(incoming.restoredAt).getTime()
    const deletedTime = new Date(existing.deletedAt).getTime()
    if (!isNaN(restoredTime) && !isNaN(deletedTime)) {
      if (restoredTime >= deletedTime - CLOCK_SKEW_TOLERANCE_MS) {
        return true
      }
    } else if (incomingTime >= existingTime - CLOCK_SKEW_TOLERANCE_MS) {
      return true
    }
  }

  if (
    existing.restoredAt &&
    !existing.deletedAt &&
    incoming.deletedAt &&
    !hasSeenRestore(incoming, existing.restoredAt)
  ) {
    const restoredTime = new Date(existing.restoredAt).getTime()
    const deletedTime = new Date(incoming.deletedAt).getTime()
    if (!isNaN(restoredTime) && !isNaN(deletedTime)) {
      if (restoredTime >= deletedTime - CLOCK_SKEW_TOLERANCE_MS) {
        return false
      }
    } else if (existingTime >= incomingTime - CLOCK_SKEW_TOLERANCE_MS) {
      return false
    }
  }

  // 2. Tombstone priority:
  // If one replica is deleted and the other is active (without a newer restoredAt override):
  // - If the deletion timestamp is >= the active update timestamp, the tombstone ALWAYS wins.
  // - If the active update timestamp appears newer due to forward clock skew on the modifying machine,
  //   the tombstone still wins if the divergence is within CLOCK_SKEW_TOLERANCE_MS (60 seconds).
  if (incoming.deletedAt && !existing.deletedAt) {
    if (incomingTime >= existingTime || existingTime - incomingTime <= CLOCK_SKEW_TOLERANCE_MS) {
      return true
    }
  }
  if (!incoming.deletedAt && existing.deletedAt) {
    if (existingTime >= incomingTime || incomingTime - existingTime <= CLOCK_SKEW_TOLERANCE_MS) {
      return false
    }
  }

  // 3. Strict LWW comparison outside the clock skew window or when deletion status matches
  if (incomingTime > existingTime) return true
  if (incomingTime < existingTime) return false

  // 4. Fallback tie-breaker when lifecycle timestamps match:
  // Tombstone always beats active state
  if (incoming.deletedAt && !existing.deletedAt) return true
  if (!incoming.deletedAt && existing.deletedAt) return false

  // 5. Deterministic content tie-breaker:
  // When timestamps and tombstone statuses match identically, both nodes must converge to the same value
  // regardless of replication direction, object key order, or network arrival sequence.
  const incomingHash = computeChecksum(canonicalStringify(incoming))
  const existingHash = computeChecksum(canonicalStringify(existing))
  return incomingHash > existingHash
}

/** Whether `entry` was deliberately reopened after the completion that `done` carries. */
function wasReopenedAfter(entry: object, done: object): boolean {
  const reopenedAt = Date.parse((entry as Partial<Task>).reopenedAt ?? '')
  const completedAt = Date.parse((done as Partial<Task>).completedAt ?? '')
  if (Number.isNaN(reopenedAt)) return false
  return Number.isNaN(completedAt) || reopenedAt >= completedAt
}

export function reconcileEntries<T extends { id: string; deletedAt?: string; restoredAt?: string }>(
  localData: T[],
  remoteData: T[],
  getTime: (item: T) => number,
  sortFn?: (a: T, b: T) => number,
  purgedIds?: Set<string>
): T[] {
  const mergedMap = new Map<string, T>()
  localData.forEach((item) => {
    if (purgedIds && purgedIds.has(item.id)) return
    mergedMap.set(item.id, item)
  })
  remoteData.forEach((item) => {
    if (purgedIds && purgedIds.has(item.id)) return
    const existing = mergedMap.get(item.id)
    if (!existing) {
      mergedMap.set(item.id, item)
    } else {
      const incomingWins = shouldIncomingOverwrite(item, existing, getTime)
      const winner = incomingWins ? item : existing
      const loser = incomingWins ? existing : item
      const mergedItem: T = { ...winner }

      // Terminal completion preservation: if one replica marked the task done with completedAt,
      // and neither replica was deleted, preserve the completion over an uncompleted state,
      // unless the task was reopened after that completion
      if (
        !winner.deletedAt &&
        !loser.deletedAt &&
        'status' in loser &&
        (loser as Record<string, unknown>).status === 'done' &&
        'status' in winner &&
        (winner as Record<string, unknown>).status !== 'done' &&
        !wasReopenedAfter(winner, loser)
      ) {
        ;(mergedItem as Record<string, unknown>).status = 'done'
        if ((loser as Record<string, unknown>).completedAt) {
          ;(mergedItem as Record<string, unknown>).completedAt = (
            loser as Record<string, unknown>
          ).completedAt
        }
      }

      mergedMap.set(item.id, mergedItem)
    }
  })
  const merged = Array.from(mergedMap.values())
  if (sortFn) {
    merged.sort(sortFn)
  }
  return merged
}

export function lifecycleTime(
  item: Task | { id: string; purgedAt?: string; createdAt?: string }
): number {
  const dates = [
    'createdAt' in item && typeof item.createdAt === 'string' ? item.createdAt : undefined,
    'completedAt' in item && typeof (item as Task).completedAt === 'string'
      ? (item as Task).completedAt
      : undefined,
    'deletedAt' in item && typeof item.deletedAt === 'string' ? item.deletedAt : undefined,
    'restoredAt' in item && typeof (item as Task).restoredAt === 'string'
      ? (item as Task).restoredAt
      : undefined,
    'reopenedAt' in item && typeof (item as Task).reopenedAt === 'string'
      ? (item as Task).reopenedAt
      : undefined,
    'purgedAt' in item && typeof (item as { purgedAt?: string }).purgedAt === 'string'
      ? (item as { purgedAt?: string }).purgedAt
      : undefined,
    'updatedAt' in item && typeof (item as Task).updatedAt === 'string'
      ? (item as Task).updatedAt
      : undefined
  ].filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
  const timestamps = dates
    .map((d) => new Date(d).getTime())
    .filter((t) => !isNaN(t) && Number.isFinite(t))
  return timestamps.length > 0 ? timestamps.reduce((max, t) => (t > max ? t : max), 0) : 0
}

export function logLifecycleTime(item: LogEntry): number {
  const dates = [item.timestamp, item.updatedAt].filter(
    (d): d is string => typeof d === 'string' && d.trim().length > 0
  )
  const timestamps = dates
    .map((d) => new Date(d).getTime())
    .filter((t) => !isNaN(t) && Number.isFinite(t))
  return timestamps.length > 0 ? timestamps.reduce((max, t) => (t > max ? t : max), 0) : 0
}

const fileWriteQueues = new Map<string, Promise<void>>()

/** Windows refuses a rename for a moment while another program (an antivirus) has the file open. */
const RENAME_RETRY_DELAYS_MS = [20, 50, 100, 200, 400]
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** Replaces the file in one step, so a crash leaves either the old or the new content. */
async function executeAtomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const content = JSON.stringify(data, null, 2)
  const dir = path.dirname(filePath)
  await fs.promises.mkdir(dir, { recursive: true })
  const tempPath = path.join(
    dir,
    `.era-atomic-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`
  )
  await fs.promises.writeFile(tempPath, content, 'utf-8')
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(tempPath, filePath)
      return
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code
      const delay = RENAME_RETRY_DELAYS_MS[attempt]
      if (code && TRANSIENT_RENAME_CODES.has(code) && delay !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, delay))
        continue
      }
      // The old file stays as it was; the caller logs the failure
      await fs.promises.unlink(tempPath).catch((unlinkErr) => {
        logger.debug('sync:utils', 'Failed to unlink temp file on atomicWrite error:', unlinkErr)
      })
      throw err
    }
  }
}

export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const previous = fileWriteQueues.get(filePath) || Promise.resolve()
  const current = previous.then(
    () => executeAtomicWriteJson(filePath, data),
    () => executeAtomicWriteJson(filePath, data)
  )
  fileWriteQueues.set(filePath, current)
  // Cleanup only: the caller handles a failed write through the promise returned below, so
  // this branch must not leave a second, unhandled rejection
  const forget = (): void => {
    if (fileWriteQueues.get(filePath) === current) fileWriteQueues.delete(filePath)
  }
  current.then(forget, forget)
  return current
}
