import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import {
  type DriveBackupListResult,
  type DriveBackupRecoveryResult,
  type DriveStatus
} from '@shared/types/sync'
import { logger } from '../platform/logger'

export type DriveStatusResult = DriveStatus

export interface SyncIpcDependencies {
  driveSync?: {
    connect: () => Promise<{ success: boolean; error?: string }>
    disconnect: () => Promise<void>
    syncAndBackUp: () => Promise<{ success: boolean; error?: string }>
    getStatus: () => DriveStatusResult
    backups: {
      list: () => Promise<DriveBackupListResult>
      preview: (fileId: string) => Promise<DriveBackupRecoveryResult>
      recover: (fileId: string) => Promise<DriveBackupRecoveryResult>
    }
  }
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

export class SyncIpcController {
  private deps: SyncIpcDependencies

  constructor(deps: SyncIpcDependencies) {
    this.deps = deps
  }

  public registerDrive(): void {
    this.unregisterDrive()
    const { driveSync, security } = this.deps

    ipcMain.handle(IpcChannels.DriveConnect, async (event) => {
      security.assertSenderIsMainWindow(event)
      return driveSync
        ? await driveSync.connect()
        : { success: false, error: 'Drive sync unavailable' }
    })

    ipcMain.handle(IpcChannels.DriveDisconnect, async (event) => {
      security.assertSenderIsMainWindow(event)
      if (driveSync) await driveSync.disconnect()
    })

    ipcMain.handle(IpcChannels.DriveSyncNow, async (event) => {
      security.assertSenderIsMainWindow(event)
      return driveSync
        ? await driveSync.syncAndBackUp()
        : { success: false, error: 'Drive sync unavailable' }
    })

    ipcMain.handle(IpcChannels.DriveStatus, (event): DriveStatusResult => {
      security.assertSenderIsMainWindow(event)
      return driveSync
        ? driveSync.getStatus()
        : {
            isConfigured: false,
            isConnected: false,
            isSyncing: false,
            needsReconnect: false,
            backup: { enabled: false, needsPermission: false, isRunning: false }
          }
    })

    const unavailable = { success: false as const, error: 'Drive sync unavailable' }
    ipcMain.handle(IpcChannels.DriveBackupList, async (event) => {
      security.assertSenderIsMainWindow(event)
      return driveSync ? await driveSync.backups.list() : unavailable
    })

    const handleForFile = (channel: IpcChannels, action: 'preview' | 'recover'): void => {
      ipcMain.handle(channel, async (event, fileId: unknown) => {
        security.assertSenderIsMainWindow(event)
        if (typeof fileId !== 'string' || !fileId) throw new Error('Invalid backup id')
        return driveSync ? await driveSync.backups[action](fileId) : unavailable
      })
    }
    handleForFile(IpcChannels.DriveBackupPreview, 'preview')
    handleForFile(IpcChannels.DriveBackupRecover, 'recover')
  }

  public unregisterDrive(): void {
    const channels = [
      IpcChannels.DriveConnect,
      IpcChannels.DriveDisconnect,
      IpcChannels.DriveSyncNow,
      IpcChannels.DriveStatus,
      IpcChannels.DriveBackupList,
      IpcChannels.DriveBackupPreview,
      IpcChannels.DriveBackupRecover
    ]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('sync:ipc', `Failed to remove drive handler for ${channel}:`, err)
      }
    }
  }
}
