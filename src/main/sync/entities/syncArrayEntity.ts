import { logger } from '../../platform/logger'
import { remoteFileChanged, type SyncContext } from './SyncContext'

export interface SyncArrayEntityOptions<T> {
  fileName: string
  label: string
  readLocal: () => Promise<T[]>
  merge: (local: T[], remote: T[]) => T[]
  differs: (merged: T[], original: T[]) => boolean
  writeLocal: (merged: T[]) => Promise<void>
}

export interface SyncArrayEntityOutcome<T> {
  changed: boolean
  merged: T[] | null
}

/**
 * Shared sync flow for single-file JSON-array entities (learning tracks, horizon goals,
 * purged records). Handles incremental skipping, corrupt-file recovery, post-download
 * local re-read, merging, conditional upload, and manifest updates.
 */
export async function syncArrayEntity<T>(
  ctx: SyncContext,
  isDirty: boolean,
  options: SyncArrayEntityOptions<T>
): Promise<SyncArrayEntityOutcome<T>> {
  const { fileName, label, readLocal, merge, differs, writeLocal } = options
  if (ctx.isIncremental && !isDirty && !remoteFileChanged(ctx, fileName)) {
    return { changed: false, merged: null }
  }

  ctx.checkActive()
  const { provider, localManifest, syncId } = ctx
  const remoteFile = ctx.remoteFiles.find((f) => f.name === fileName)

  const record = (fileId?: string, remoteModifiedTime?: string): void => {
    localManifest.files[fileName] = { fileId, remoteModifiedTime }
  }

  const upload = async (entries: T[]): Promise<void> => {
    const body = JSON.stringify(entries, null, 2)
    ctx.checkActive()
    const res = await provider.writeRemoteFile(fileName, body, remoteFile?.id, syncId)
    record(res?.fileId ?? remoteFile?.id, res?.modifiedTime)
  }

  if (!remoteFile) {
    const local = await readLocal()
    if (local.length > 0) await upload(local)
    return { changed: false, merged: null }
  }

  const raw = await provider.readRemoteFile(fileName, remoteFile.id, syncId, ctx.getSignal())
  if (!raw) return { changed: false, merged: null }

  let remote: T[]
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error(`Remote ${label} payload is not an array`)
    remote = parsed as T[]
  } catch (err) {
    // Skipping it would download the bad file on every sync and never upload local changes
    logger.warn(
      provider.providerId,
      `Failed to parse ${fileName}, replacing it with local data:`,
      err
    )
    await upload(await readLocal())
    return { changed: false, merged: null }
  }

  // Read again after the download, so edits made in the meantime are kept
  const local = await readLocal()
  const merged = merge(local, remote)
  const changed = differs(merged, local)
  if (changed) await writeLocal(merged)

  if (differs(merged, remote)) {
    await upload(merged)
  } else {
    record(remoteFile.id, remoteFile.modifiedTime)
  }

  return { changed, merged }
}
