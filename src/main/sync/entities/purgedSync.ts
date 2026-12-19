import { mergedDiffers, reconcileEntries } from '../syncUtils'
import { logger } from '../../platform/logger'
import type { PurgedRecord } from '../../repositories/types'
import { remoteFileChanged, type SyncContext } from './SyncContext'

const FILE_NAME = 'purged-records.json'

const purgedTime = (p: PurgedRecord): number => new Date(p.purgedAt || 0).getTime()

/** Syncs the list of purged records. Returns true when local data changed. */
export async function syncPurgedRecords(ctx: SyncContext, isDirty: boolean): Promise<boolean> {
  if (ctx.isIncremental && !isDirty && !remoteFileChanged(ctx, FILE_NAME)) return false
  ctx.checkActive()
  const { dataManager, provider, syncId } = ctx
  const remoteFile = ctx.remoteFiles.find((f) => f.name === FILE_NAME)
  const upload = async (entries: PurgedRecord[], fileId?: string): Promise<void> => {
    const body = JSON.stringify(entries, null, 2)
    ctx.checkActive()
    const res = await provider.writeRemoteFile(FILE_NAME, body, fileId, syncId)
    record(fileId ?? res?.fileId, res?.modifiedTime)
  }
  const record = (fileId?: string, remoteModifiedTime?: string): void => {
    ctx.localManifest.files[FILE_NAME] = { fileId, remoteModifiedTime, localTimestamp: 0 }
  }

  if (!remoteFile) {
    const local = await dataManager.getPurgedRecords()
    if (local.length > 0) await upload(local)
    return false
  }

  const remoteRaw = await provider.readRemoteFile(FILE_NAME, remoteFile.id, syncId, ctx.getSignal())
  if (!remoteRaw) return false

  let remoteRecords: PurgedRecord[]
  try {
    const parsed: unknown = JSON.parse(remoteRaw)
    if (!Array.isArray(parsed)) throw new Error('Not an array')
    remoteRecords = parsed as PurgedRecord[]
  } catch (err) {
    // Skipping it would download the bad file on every sync and never upload local changes
    logger.warn(
      provider.providerId,
      `Failed to parse ${FILE_NAME}, replacing it with local data:`,
      err
    )
    await upload(await dataManager.getPurgedRecords(), remoteFile.id)
    return false
  }

  // Read after the download, so edits made in the meantime are kept.
  // Kept forever: a device that was away longer than any limit would bring purged data back.
  const local = await dataManager.getPurgedRecords()
  const merged = reconcileEntries(local, remoteRecords, purgedTime)
  const localChanged = mergedDiffers(merged, local, purgedTime)
  if (localChanged) await dataManager.setPurgedRecords(merged, true)
  if (mergedDiffers(merged, remoteRecords, purgedTime)) await upload(merged, remoteFile.id)
  else record(remoteFile.id, remoteFile.modifiedTime)
  return localChanged
}
