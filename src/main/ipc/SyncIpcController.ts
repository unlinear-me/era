import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import {
  type DriveBackupListResult,
  type DriveBackupRecoveryResult,
  type DriveStatus
} from '@shared/types/sync'
import { removeHandlers } from '../platform/ipcSecurity'

export type DriveStatusResult = DriveStatus

export interface SyncIpcDependencies {
  driveSync: {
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

const SYNC_CHANNELS = [
  IpcChannels.DriveConnect,
  IpcChannels.DriveDisconnect,
  IpcChannels.DriveSyncNow,
  IpcChannels.DriveStatus,
  IpcChannels.DriveBackupList,
  IpcChannels.DriveBackupPreview,
  IpcChannels.DriveBackupRecover
] as const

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
      return await driveSync.connect()
    })

    ipcMain.handle(IpcChannels.DriveDisconnect, async (event) => {
      security.assertSenderIsMainWindow(event)
      await driveSync.disconnect()
    })

    ipcMain.handle(IpcChannels.DriveSyncNow, async (event) => {
      security.assertSenderIsMainWindow(event)
      return await driveSync.syncAndBackUp()
    })

    ipcMain.handle(IpcChannels.DriveStatus, (event): DriveStatusResult => {
      security.assertSenderIsMainWindow(event)
      return driveSync.getStatus()
    })

    ipcMain.handle(IpcChannels.DriveBackupList, async (event) => {
      security.assertSenderIsMainWindow(event)
      return await driveSync.backups.list()
    })

    const handleForFile = (channel: IpcChannels, action: 'preview' | 'recover'): void => {
      ipcMain.handle(channel, async (event, fileId: unknown) => {
        security.assertSenderIsMainWindow(event)
        if (typeof fileId !== 'string' || !fileId) throw new Error('Invalid backup id')
        return await driveSync.backups[action](fileId)
      })
    }
    handleForFile(IpcChannels.DriveBackupPreview, 'preview')
    handleForFile(IpcChannels.DriveBackupRecover, 'recover')
  }

  public unregisterDrive(): void {
    removeHandlers(SYNC_CHANNELS, 'sync:ipc')
  }
}
