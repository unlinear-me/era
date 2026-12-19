import { app, BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type AppSettings } from '@shared/types/settings'
import { type SettingsRepository } from '../repositories/SettingsRepository'
import { logger } from '../platform/logger'
import { isDeviceSettingKey } from '../platform/settingsSanitizer'

export class SettingsService {
  private settingsRepo: SettingsRepository
  private onSettingsChanged?: (settings: AppSettings) => void
  private settingsUpdatedListeners: ((
    newSettings: AppSettings,
    oldSettings: AppSettings
  ) => void)[] = []

  constructor(settingsRepo: SettingsRepository) {
    this.settingsRepo = settingsRepo
    const current = this.settingsRepo.getSettings()
    this.setAutoLaunch(current.openAtLogin)
  }

  public setAutoLaunch(enabled: boolean): void {
    try {
      if (!app.isPackaged) return
      app.setLoginItemSettings({
        openAtLogin: enabled,
        args: ['--hidden']
      })
    } catch (err) {
      logger.warn('scheduler', 'Failed to configure login item settings:', err)
    }
  }

  public getSettings(): AppSettings {
    return this.settingsRepo.getSettings()
  }

  public setSettings(settings: AppSettings, updateTimestamp = true): void {
    const currentSettings = this.settingsRepo.getSettings()

    if (updateTimestamp) {
      settings.lastUpdated = Date.now()
    }
    this.settingsRepo.setSettings(settings)
    this.applyChange(settings, currentSettings)

    if (updateTimestamp && this.onSettingsChanged) {
      this.onSettingsChanged(settings)
    }
  }

  /** For settings that were replaced in the database directly, such as by deleting all data. */
  public notifyReplaced(previous: AppSettings): void {
    this.applyChange(this.getSettings(), previous)
  }

  private applyChange(settings: AppSettings, previous: AppSettings): void {
    if (settings.theme && settings.theme !== previous.theme) {
      const windows = BrowserWindow.getAllWindows()
      for (const win of windows) {
        if (!win.isDestroyed() && win.webContents) {
          win.webContents.send(IpcChannels.ThemeUpdated, settings.theme)
        }
      }
    }

    if (typeof settings.openAtLogin === 'boolean') {
      this.setAutoLaunch(settings.openAtLogin)
    }

    for (const listener of this.settingsUpdatedListeners) {
      try {
        listener(settings, previous)
      } catch (err) {
        logger.error('settings', 'Settings listener failed:', err)
      }
    }
  }

  public patchSettings(partial: Partial<AppSettings>, updateTimestamp = true): AppSettings {
    const current = this.settingsRepo.getSettings()
    const merged: AppSettings = {
      ...current,
      ...partial,
      groupColors: partial.groupColors
        ? { ...current.groupColors, ...partial.groupColors }
        : current.groupColors,
      collapsedColumns: partial.collapsedColumns
        ? { ...current.collapsedColumns, ...partial.collapsedColumns }
        : current.collapsedColumns
    }
    // Settings that belong to this device are not synced, so they are not a settings change
    const keys = Object.keys(partial)
    const deviceOnly = keys.length > 0 && keys.every(isDeviceSettingKey)
    this.setSettings(merged, updateTimestamp && !deviceOnly)
    return this.getSettings()
  }

  public setOnSettingsChanged(fn: (settings: AppSettings) => void): void {
    this.onSettingsChanged = fn
  }

  /** Called after every settings change, including ones applied by sync. */
  public addOnSettingsUpdated(
    fn: (newSettings: AppSettings, oldSettings: AppSettings) => void
  ): void {
    this.settingsUpdatedListeners.push(fn)
  }

  public destroy(): void {
    this.settingsUpdatedListeners = []
  }
}
