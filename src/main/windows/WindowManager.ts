import { BrowserWindow, shell, app } from 'electron'
import { join } from 'path'
import { appIcon } from './appIcon'
import { WindowLayoutService } from '../services/WindowLayoutService'
import {
  showPromptWindow,
  getPromptWindow,
  isPromptVisible,
  getActiveDisplay,
  setPromptMainWindow
} from './prompt'
import { type SessionTimerPayload } from '@shared/types/session'
import {
  initWidgetWindow,
  broadcastToWidget,
  getWidgetWindow,
  hideWidgetWindow,
  showWidgetWindow,
  rebindWidgetMainWindow
} from './widget'
import { logger } from '../platform/logger'
import { reloadAfterCrash } from './crashRecovery'

export interface WindowManagerOptions {
  getShowWidget: () => boolean
  /** Opens a check-in the user asked for, as the tray and the shortcut do. */
  logNow: () => void
}

/**
 * WindowManager coordinates the lifecycle, bounds persistence, and inter-window
 * broadcasts between MainWindow, PromptWindow, and TaskbarWidget.
 */
export class WindowManager {
  private mainWindow: BrowserWindow | null = null
  private layoutService: WindowLayoutService
  private options?: WindowManagerOptions

  constructor(options?: WindowManagerOptions) {
    this.layoutService = WindowLayoutService.getInstance()
    this.options = options
  }

  public getMainWindow(): BrowserWindow | null {
    return this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : null
  }

  public getPromptWindow(): BrowserWindow | null {
    return getPromptWindow()
  }

  public getWidgetWindow(): BrowserWindow | null {
    return getWidgetWindow()
  }

  public isPromptVisible(): boolean {
    return isPromptVisible()
  }

  public createMainWindow(): BrowserWindow {
    const windowState = this.layoutService.loadWindowState()
    const targetDisplay = getActiveDisplay()
    const workArea = targetDisplay.workArea || targetDisplay.bounds

    const x =
      typeof windowState.x === 'number'
        ? windowState.x
        : Math.round(workArea.x + Math.max(0, (workArea.width - windowState.width) / 2))
    const y =
      typeof windowState.y === 'number'
        ? windowState.y
        : Math.round(workArea.y + Math.max(0, (workArea.height - windowState.height) / 2))

    const win = new BrowserWindow({
      x,
      y,
      width: windowState.width,
      height: windowState.height,
      minWidth: 780,
      minHeight: 560,
      show: false,
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#00000000',
        symbolColor: '#8e8e93',
        height: 32
      },
      icon: appIcon,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required'
      }
    })

    if (process.platform === 'win32') {
      try {
        if (!appIcon.isEmpty()) {
          win.setIcon(appIcon)
        }
      } catch (err) {
        logger.warn('main:window', 'Failed to explicitly set window icon:', err)
      }
    }

    win.on('resize', () => {
      this.layoutService.scheduleSaveWindowState(win)
    })
    win.on('move', () => {
      this.layoutService.scheduleSaveWindowState(win)
    })
    win.on('maximize', () => {
      this.layoutService.scheduleSaveWindowState(win)
    })
    win.on('unmaximize', () => {
      this.layoutService.scheduleSaveWindowState(win)
    })
    win.on('close', () => {
      this.layoutService.saveWindowStateSync(win)
    })

    win.on('ready-to-show', () => {
      if (process.platform === 'win32') {
        try {
          if (!appIcon.isEmpty()) {
            win.setIcon(appIcon)
          }
        } catch (err) {
          logger.warn('main:window', 'Failed to set main window icon on ready-to-show:', err)
        }
      }
      // Maximizing shows the window, so a hidden start leaves it alone
      if (!process.argv.includes('--hidden')) {
        if (windowState.isMaximized) win.maximize()
        win.show()
        win.focus()
      } else if (windowState.isMaximized) {
        win.once('show', () => win.maximize())
      }
    })

    win.on('page-title-updated', (e) => {
      e.preventDefault()
    })

    win.webContents.setWindowOpenHandler((details) => {
      try {
        const parsed = new URL(details.url)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          shell.openExternal(details.url).catch((err) => {
            logger.warn('main:security', `Failed to open external URL: ${details.url}`, err)
          })
        } else {
          logger.warn(
            'main:security',
            `Blocked attempt to open unsupported protocol: ${parsed.protocol}`
          )
        }
      } catch {
        logger.warn('main:security', `Blocked invalid URL in window open handler: ${details.url}`)
      }
      return { action: 'deny' }
    })

    // The page owns the focus session, which it takes up again when it loads
    reloadAfterCrash(win, 'Main window')

    win.on('unresponsive', () => {
      logger.warn('main:window', 'Main window became unresponsive')
    })

    win.webContents.on('did-fail-load', (_, errorCode, errorDescription, validatedURL) => {
      logger.error(
        'main:window',
        `Failed to load ${validatedURL}: ${errorCode} ${errorDescription}`
      )
    })

    if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
      win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    } else {
      win.loadFile(join(__dirname, '../renderer/index.html'))
    }

    this.mainWindow = win
    return win
  }

  public initAuxiliaryWindows(): void {
    setPromptMainWindow(() => this.getMainWindow())
    if (this.options) {
      initWidgetWindow(() => this.getMainWindow(), {
        getShowWidget: this.options.getShowWidget,
        logNow: this.options.logNow
      })
    }
    this.layoutService.setupScreenChangeListeners({
      getMainWindow: () => this.getMainWindow()
    })
  }

  public setWidgetVisible(visible: boolean): void {
    if (visible) showWidgetWindow()
    else hideWidgetWindow()
  }

  public focusOrRestoreMainWindow(): void {
    const win = this.getMainWindow()
    if (!win) {
      this.createMainWindow()
      return
    }
    if (win.isMinimized()) win.restore()
    if (!win.isVisible()) win.show()
    win.focus()
  }

  public showPrompt(): void {
    showPromptWindow()
  }

  public broadcast(channel: string, ...args: unknown[]): void {
    const sendToWin = (win: BrowserWindow | null): void => {
      if (!win || win.isDestroyed() || !win.webContents) return
      const isDestroyed = win.webContents.isDestroyed()
      if (isDestroyed) return

      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', () => {
          if (!win.isDestroyed() && win.webContents) {
            const stillDestroyed = win.webContents.isDestroyed()
            if (!stillDestroyed) {
              try {
                win.webContents.send(channel, ...args)
              } catch (err) {
                logger.warn(
                  'main:window',
                  `Failed to broadcast message to channel ${channel} after load:`,
                  err
                )
              }
            }
          }
        })
      } else {
        try {
          win.webContents.send(channel, ...args)
        } catch (err) {
          logger.warn('main:window', `Failed to broadcast message to channel ${channel}:`, err)
        }
      }
    }

    sendToWin(this.getMainWindow())
    sendToWin(this.getPromptWindow())
    sendToWin(this.getWidgetWindow())
  }

  public broadcastToWidget(payload: SessionTimerPayload): void {
    broadcastToWidget(payload)
  }

  public rebindAuxiliaryWindows(win: BrowserWindow): void {
    this.mainWindow = win
    rebindWidgetMainWindow(win)
    setPromptMainWindow(() => win)
  }

  public saveWindowState(): void {
    const win = this.getMainWindow()
    if (win) {
      this.layoutService.saveWindowStateSync(win)
    }
  }

  public destroyAllWindows(): void {
    const trackedWindows = [this.getPromptWindow(), this.getWidgetWindow(), this.getMainWindow()]
    for (const win of trackedWindows) {
      if (win && !win.isDestroyed()) {
        try {
          win.removeAllListeners()
          win.destroy()
        } catch (err) {
          logger.warn('main:window', 'Failed to cleanly destroy tracked window:', err)
        }
      }
    }
    // Destroy any remaining BrowserWindow instances in the process
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        try {
          win.removeAllListeners()
          win.destroy()
        } catch (err) {
          logger.warn('main:window', 'Failed to cleanly destroy remaining window:', err)
        }
      }
    }
    this.mainWindow = null
  }
}
