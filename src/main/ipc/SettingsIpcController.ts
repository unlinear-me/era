import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type AppSettings } from '@shared/types/settings'
import { logger } from '../platform/logger'
import type { SettingsService } from '../services/SettingsService'

export interface SettingsIpcDependencies {
  settingsService: SettingsService
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

const sanitize = (settings: AppSettings): AppSettings => {
  const sanitized: AppSettings = { ...settings }
  delete sanitized.driveRefreshToken
  return sanitized
}

export class SettingsIpcController {
  private deps: SettingsIpcDependencies

  constructor(deps: SettingsIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { settingsService, security } = this.deps

    this.destroy()

    ipcMain.handle(IpcChannels.GetSettings, (event) => {
      try {
        security.assertSenderIsAppWindow(event)
      } catch (err) {
        logger.warn('ipc:security', 'Rejected unauthorized GetSettings request:', err)
        throw err
      }
      return sanitize(settingsService.getSettings())
    })

    ipcMain.handle(
      IpcChannels.PatchSettings,
      (event: Electron.IpcMainInvokeEvent, partial: Partial<AppSettings>) => {
        try {
          security.assertSenderIsMainWindow(event)
        } catch (err) {
          logger.warn('ipc:security', 'Rejected unauthorized PatchSettings request:', err)
          throw err
        }

        if (!partial || typeof partial !== 'object') {
          throw new Error('Invalid PatchSettings payload')
        }

        const safePartial: Partial<AppSettings> = { ...partial }
        delete safePartial.driveRefreshToken
        try {
          return sanitize(settingsService.patchSettings(safePartial))
        } catch (err) {
          logger.error('settings:ipc', 'Failed to patch settings in PatchSettings:', err)
          throw err
        }
      }
    )
  }

  public destroy(): void {
    const channels = [IpcChannels.GetSettings, IpcChannels.PatchSettings]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('settings:ipc', `Failed to remove handler for ${channel}:`, err)
      }
    }
  }
}
