import { Tray, Menu, app, type BrowserWindow, nativeImage } from 'electron'
import { showPromptWindow } from '../windows/prompt'
import trayIconPng from '../../../build/tray-icon.png?asset'
import { IpcChannels } from '@shared/types/ipc'
import { logger } from './logger'

export interface TrayStatusOptions {
  tooltip: string
  title?: string
}

export class TrayGenerator {
  private tray: Tray | null = null
  private getMainWindow: () => BrowserWindow | null
  private onLogNow?: () => void

  constructor(mainWindow: BrowserWindow | (() => BrowserWindow | null), onLogNow?: () => void) {
    this.getMainWindow = typeof mainWindow === 'function' ? mainWindow : () => mainWindow
    this.onLogNow = onLogNow
    this.createTray()
  }

  private getWindow(): BrowserWindow | null {
    const win = this.getMainWindow()
    return win && !win.isDestroyed() ? win : null
  }

  private createTray(): void {
    this.tray = new Tray(nativeImage.createFromPath(trayIconPng))
    this.tray.setToolTip('era')

    this.tray.on('click', () => {
      this.toggleWindow()
    })

    this.tray.on('right-click', () => {
      this.updateContextMenu()
    })

    this.updateContextMenu()
  }

  public showMainWindow(): void {
    const win = this.getWindow()
    if (!win) return
    if (win.isMinimized()) {
      win.restore()
    }
    win.show()
    win.focus()
  }

  private toggleWindow(): void {
    const win = this.getWindow()
    if (!win) return
    if (win.isVisible()) {
      win.hide()
    } else {
      this.showMainWindow()
    }
  }

  public updateStatus(options: TrayStatusOptions): void {
    if (!this.tray) return
    try {
      this.tray.setToolTip(options.tooltip)

      if (process.platform === 'darwin') {
        this.tray.setTitle(options.title || '')
      }
    } catch (err) {
      logger.debug('tray', 'Failed to update tray status during teardown or state change:', err)
    }
  }

  private openSettings(): void {
    this.showMainWindow()
    const win = this.getWindow()
    if (!win) return

    const sendNavigate = (): void => {
      win.webContents.send(IpcChannels.NavigateTab, 'settings')
    }

    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', sendNavigate)
    } else {
      sendNavigate()
    }
  }

  public updateContextMenu(): void {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Log Now',
        click: () => {
          if (this.onLogNow) {
            this.onLogNow()
          } else {
            showPromptWindow()
          }
        }
      },
      {
        label: 'Settings',
        click: () => {
          this.openSettings()
        }
      },
      { type: 'separator' },
      {
        label: 'Quit era',
        click: () => {
          app.quit()
        }
      }
    ]

    const contextMenu = Menu.buildFromTemplate(template)
    this.tray?.setContextMenu(contextMenu)
  }
}
