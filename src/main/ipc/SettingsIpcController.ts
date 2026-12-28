import { IpcChannels } from '@shared/types/ipc'
import { type AppSettings } from '@shared/types/settings'
import { handleChannel, removeHandlers } from '../platform/ipcSecurity'
import type { SettingsService } from '../services/SettingsService'

export interface SettingsIpcDependencies {
  settingsService: SettingsService
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

const sanitize = (settings: AppSettings): AppSettings => {
  const sanitized: AppSettings = { ...settings }
  delete sanitized.driveRefreshToken
  return sanitized
}

const SETTINGS_CHANNELS = [IpcChannels.GetSettings, IpcChannels.PatchSettings] as const

export class SettingsIpcController {
  private deps: SettingsIpcDependencies

  constructor(deps: SettingsIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { settingsService, security } = this.deps

    this.destroy()

    handleChannel(IpcChannels.GetSettings, 'app', security, () =>
      sanitize(settingsService.getSettings())
    )

    handleChannel(IpcChannels.PatchSettings, 'main', security, (_event, partial) => {
      if (!partial || typeof partial !== 'object') {
        throw new Error('Invalid PatchSettings payload')
      }
      const safePartial: Partial<AppSettings> = { ...partial }
      delete safePartial.driveRefreshToken
      return sanitize(settingsService.patchSettings(safePartial))
    })
  }

  public destroy(): void {
    removeHandlers(SETTINGS_CHANNELS, 'settings:ipc')
  }
}
