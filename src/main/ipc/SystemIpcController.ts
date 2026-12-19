import { ipcMain, type BrowserWindow, shell, dialog, clipboard } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type ClientLogPayload } from '@shared/types/logging'
import { type DeleteDataOptions } from '@shared/types/sync'
import { SUPPORT_EMAIL } from '@shared/config'
import { logger } from '../platform/logger'
import type { DataManager } from '../db/dataManager'
import type { ReminderScheduler } from '../scheduler/scheduler'
import type { DriveSyncManager } from '../sync/driveSync'
import { isMissingScopeError, isReauthError } from '../sync/driveClient'
import { BackupDeleteError } from '../backup/DriveBackupService'
import type { SyncTarget } from '../sync/syncUtils'

export interface SystemIpcDependencies {
  dataManager: DataManager
  scheduler: ReminderScheduler
  getMainWindow: () => BrowserWindow | null
  getDriveSyncManager?: () => DriveSyncManager | null
  getSyncManager?: () => { driveSync?: DriveSyncManager } | null
  syncAfterWrite: (target?: SyncTarget) => void
  /** Called once all local data is deleted. */
  onDataDeleted?: () => void
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

export class SystemIpcController {
  private deps: SystemIpcDependencies

  constructor(deps: SystemIpcDependencies) {
    this.deps = deps
  }

  private getDriveSync(): DriveSyncManager | null {
    return this.deps.getSyncManager?.()?.driveSync ?? this.deps.getDriveSyncManager?.() ?? null
  }

  public register(): void {
    const { dataManager, scheduler, getMainWindow, syncAfterWrite, security } = this.deps

    ipcMain.handle(IpcChannels.DownloadDatabase, async (event) => {
      security.assertSenderIsMainWindow(event)
      try {
        const mainWindow = getMainWindow()
        const targetWindow = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
        const defaultFileName = `era-backup-${new Date().toISOString().slice(0, 10)}.db`
        const result = targetWindow
          ? await dialog.showSaveDialog(targetWindow, {
              title: 'Download SQLite Database',
              defaultPath: defaultFileName,
              filters: [
                { name: 'SQLite Database', extensions: ['db', 'sqlite'] },
                { name: 'All Files', extensions: ['*'] }
              ]
            })
          : await dialog.showSaveDialog({
              title: 'Download SQLite Database',
              defaultPath: defaultFileName,
              filters: [
                { name: 'SQLite Database', extensions: ['db', 'sqlite'] },
                { name: 'All Files', extensions: ['*'] }
              ]
            })

        if (result.canceled || !result.filePath) {
          return { success: false, canceled: true }
        }

        await dataManager.backupDatabaseToFile(result.filePath)
        return { success: true, filePath: result.filePath }
      } catch (err: unknown) {
        logger.error('system:ipc', 'Failed to save database backup to file:', err)
        const message = err instanceof Error ? err.message : String(err)
        return { success: false, error: message }
      }
    })

    ipcMain.handle(IpcChannels.UploadDatabaseToDrive, async (event) => {
      security.assertSenderIsMainWindow(event)
      try {
        const driveSync = this.getDriveSync()
        if (!driveSync) {
          return { success: false, error: 'Google Drive sync is unavailable' }
        }

        return await driveSync.uploadDatabaseBackup()
      } catch (err: unknown) {
        logger.error('system:ipc', 'Failed to upload database backup to Google Drive:', err)
        const message = err instanceof Error ? err.message : String(err)
        return { success: false, error: message }
      }
    })

    // --- Diagnostics & Application Logging IPC ---
    ipcMain.on(IpcChannels.LogMessage, (event, payload: ClientLogPayload) => {
      security.assertSenderIsAppWindow(event)
      logger.logClientMessage(payload)
    })

    ipcMain.handle(IpcChannels.OpenGitHubIssue, async (event, customDescription?: string) => {
      security.assertSenderIsMainWindow(event)
      const report = logger.generateEmailReport(customDescription)
      clipboard.writeText(report)

      let subject = 'era Bug Report'
      if (customDescription) {
        const firstLine = customDescription
          .trim()
          .split('\n')[0]
          .replace(/[*#`_]/g, '')
          .trim()
        if (firstLine.length > 0) {
          subject = `era Bug Report: ${firstLine.slice(0, 60)}`
        }
      }

      const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(report)}`
      shell.openExternal(gmailUrl).catch((err) => {
        logger.warn('main', 'Failed to open Gmail URL:', err)
      })

      // Open File Explorer with era.log highlighted for easy drag & drop attachment
      logger.openLogsFolder()

      return { success: true, report }
    })

    ipcMain.handle(IpcChannels.DeleteAllData, async (event, options?: DeleteDataOptions) => {
      try {
        security.assertSenderIsMainWindow(event)
      } catch (err) {
        logger.warn('system:ipc', 'Unauthorized delete all data request:', err)
        return { success: false, error: 'Unauthorized delete all data request' }
      }

      try {
        const driveSync = this.getDriveSync()

        if (driveSync && options?.deleteBackups) {
          try {
            await driveSync.backups.deleteAll()
          } catch (err) {
            logger.error('system:ipc', 'Failed to delete Google Drive backups:', err)
            // Local and sync data are kept, so the backups the user asked to remove are not left behind
            const partial = err instanceof BackupDeleteError ? err : null
            const cause = partial ? partial.cause : err
            const reason = isReauthError(cause)
              ? 'era is no longer signed in to Google Drive, so your Drive backups could not be deleted. Reconnect Google Drive in Settings and try again, or delete without removing the backups.'
              : isMissingScopeError(cause)
                ? 'era does not have permission to manage its Google Drive backups. Reconnect Google Drive in Settings and allow it, or delete without removing the backups.'
                : 'Some Google Drive backups could not be deleted. Please try again.'
            const kept = partial?.deleted
              ? `${partial.deleted} of ${partial.total} backups were deleted; your local data and Google Drive sync data were kept.`
              : 'Nothing has been deleted.'
            return { success: false, error: `${reason} ${kept}` }
          }
        }

        const remote = driveSync ? await driveSync.deleteAllRemoteData() : null
        const remotePending = remote?.success === false

        const previousSettings = scheduler.getSettings()
        await dataManager.deleteAllData({
          remoteWiped: Boolean(remote?.success && remote.connected),
          keepDriveConnection: remotePending
        })
        if (remotePending) driveSync?.startBackgroundPolling()
        scheduler.getSettingsService().notifyReplaced(previousSettings)
        logger.clearLogs()
        scheduler.resetBlockAndTimer()
        this.deps.onDataDeleted?.()

        syncAfterWrite({
          logDates: [],
          goalDates: [],
          syncSettings: true,
          syncPurged: true
        })

        if (remotePending) {
          return {
            success: true,
            remotePending: true,
            message: `Local data was deleted, but Google Drive data was not fully deleted: ${remote?.error}. era will retry on the next sync.`
          }
        }
        return {
          success: true,
          message: remote?.connected
            ? options?.deleteBackups
              ? 'All local data, Google Drive data and backups deleted successfully.'
              : 'All local and Google Drive sync data deleted. Your backups in Google Drive were kept.'
            : 'All local data deleted. Google Drive was not connected, so nothing was deleted there.'
        }
      } catch (err) {
        logger.error('system:ipc', 'Failed to delete all data:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to delete all data'
        }
      }
    })
  }

  public destroy(): void {
    try {
      ipcMain.removeAllListeners(IpcChannels.LogMessage)
    } catch (err) {
      logger.warn('system:ipc', 'Failed to remove LogMessage listener:', err)
    }

    const channels = [
      IpcChannels.DownloadDatabase,
      IpcChannels.UploadDatabaseToDrive,
      IpcChannels.OpenGitHubIssue,
      IpcChannels.DeleteAllData
    ]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('system:ipc', `Failed to remove handler for ${channel}:`, err)
      }
    }
  }
}
