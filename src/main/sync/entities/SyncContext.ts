import type { DataManager } from '../../db/dataManager'
import type { ReminderScheduler } from '../../scheduler/scheduler'
import type { SyncManifest } from '../syncUtils'
import type { RemoteFileInfo, SyncStorageProvider } from '../SyncStorageProvider'

/** True when the store reports another version of the file than the last one synced. */
export function remoteFileChanged(ctx: SyncContext, fileName: string): boolean {
  const remote = ctx.remoteFiles.find((f) => f.name === fileName)
  return (
    Boolean(remote?.modifiedTime) &&
    remote!.modifiedTime !== ctx.localManifest.files[fileName]?.remoteModifiedTime
  )
}

/** Everything an entity sync needs from a single SyncEngine run. */
export interface SyncContext {
  readonly dataManager: DataManager
  readonly scheduler: ReminderScheduler
  readonly provider: SyncStorageProvider
  readonly remoteFiles: RemoteFileInfo[]
  readonly isIncremental: boolean
  readonly localManifest: SyncManifest
  readonly syncId: number
  /** Throws when the run was aborted or superseded. */
  checkActive(): void
  getSignal(): AbortSignal | undefined
}
