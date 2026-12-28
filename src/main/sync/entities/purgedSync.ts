import { mergedDiffers, reconcileEntries } from '../syncUtils'
import type { PurgedRecord } from '../../repositories/types'
import type { SyncContext } from './SyncContext'
import { syncArrayEntity } from './syncArrayEntity'

const FILE_NAME = 'purged-records.json'

const purgedTime = (p: PurgedRecord): number => new Date(p.purgedAt || 0).getTime()

/** Syncs the list of purged records. Returns true when local data changed. */
export async function syncPurgedRecords(ctx: SyncContext, isDirty: boolean): Promise<boolean> {
  const { dataManager } = ctx
  // Kept forever: a device that was away longer than any limit would bring purged data back.
  const { changed } = await syncArrayEntity<PurgedRecord>(ctx, isDirty, {
    fileName: FILE_NAME,
    label: 'purged records',
    readLocal: () => dataManager.getPurgedRecords(),
    merge: (local, remote) => reconcileEntries(local, remote, purgedTime),
    differs: (merged, original) => mergedDiffers(merged, original, purgedTime),
    writeLocal: (merged) => dataManager.setPurgedRecords(merged, true)
  })
  return changed
}
