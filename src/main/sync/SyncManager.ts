import { type BrowserWindow } from 'electron'
import { type DataManager } from '../db/dataManager'
import { type ReminderScheduler } from '../scheduler/scheduler'
import { type SyncTarget } from '@shared/types/sync'
import { DriveSyncManager } from './driveSync'
import { logger } from '../platform/logger'

/**
 * Unified SyncManager orchestrating Google Drive cloud storage provider.
 * Manages write-trigger debounce, active provider routing, and lifecycle teardown.
 */
export class SyncManager {
  private dataManager: DataManager
  private scheduler: ReminderScheduler
  private onDataUpdated?: (target?: SyncTarget) => void
  private getMainWindow?: () => BrowserWindow | null

  public readonly driveSync: DriveSyncManager

  constructor(
    dataManager: DataManager,
    scheduler: ReminderScheduler,
    onDataUpdated?: (target?: SyncTarget) => void,
    getMainWindow?: () => BrowserWindow | null
  ) {
    this.dataManager = dataManager
    this.scheduler = scheduler
    this.onDataUpdated = onDataUpdated
    this.getMainWindow = getMainWindow

    const getWin = this.getMainWindow ?? (() => null)

    this.driveSync = new DriveSyncManager(
      this.dataManager,
      this.scheduler,
      this.onDataUpdated,
      getWin
    )
  }

  /**
   * Routes dirty target sets to active cloud sync providers.
   */
  public scheduleSyncAfterWrite(target?: SyncTarget): void {
    if (this.scheduler.getSettings().syncProvider === 'google-drive') {
      try {
        this.driveSync.scheduleSyncAfterWrite(target)
      } catch (err) {
        logger.error('sync:manager', 'Failed scheduling Google Drive sync after write:', err)
      }
    }
  }

  /** Lets a running sync finish, or cancels it and waits until it has stopped. Never throws. */
  public async shutdown(): Promise<void> {
    try {
      await this.driveSync.waitForInFlightSync(3000)
      await this.driveSync.syncEngine.stop()
    } catch (err) {
      logger.warn('sync:manager', 'Error stopping sync on shutdown:', err)
    }
    this.destroy()
  }

  public destroy(): void {
    try {
      this.driveSync.destroy()
    } catch (err) {
      logger.warn('sync:manager', 'Error destroying DriveSyncManager:', err)
    }
  }
}
