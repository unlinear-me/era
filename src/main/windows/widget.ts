import { BrowserWindow, screen, app } from 'electron'
import { join } from 'path'
import { IpcChannels } from '@shared/types/ipc'
import { appIcon } from './appIcon'
import { logger } from '../platform/logger'
import { reloadAfterCrash } from './crashRecovery'
import { WINDOW_HEIGHT, WINDOW_WIDTH, getDefaultWidgetPosition } from './widgetGeometry'
import { loadSavedPosition } from './widgetPosition'
import { loadTrayDetector } from './trayDetector'
import {
  getActiveMainWindow,
  rebindWidgetMainWindow,
  setWidgetMainWindow
} from './widgetMainWindow'
import { getWidgetWindow } from './widgetControls'
import { registerWidgetIpcAndListeners } from './widgetIpc'
import {
  WIDGET_VISIBLE_ON_FULLSCREEN,
  WIDGET_WINDOW_LEVEL,
  ensureWidgetTopmost,
  isWidgetActive,
  startTopmostMonitoring,
  stopTopmostMonitoring,
  widgetState,
  type WidgetOptions
} from './widgetState'

export { broadcastToWidget, getWidgetWindow, hideWidgetWindow } from './widgetControls'
export { rebindWidgetMainWindow } from './widgetMainWindow'

/** Shows the widget again, creating it when it was off since the app started. */
export function showWidgetWindow(): void {
  widgetState.isUserInitiatedHide = false
  if (!getWidgetWindow()) {
    initWidgetWindow()
    return
  }
  ensureWidgetTopmost()
  startTopmostMonitoring()
}

export function initWidgetWindow(
  mainWindow?: BrowserWindow | (() => BrowserWindow | null),
  options?: WidgetOptions
): BrowserWindow | null {
  if (mainWindow) setWidgetMainWindow(mainWindow)
  if (options) {
    widgetState.options = options
  }
  registerWidgetIpcAndListeners()

  if (widgetState.options.getShowWidget && !widgetState.options.getShowWidget()) {
    return null
  }

  if (widgetState.window && !widgetState.window.isDestroyed()) {
    return widgetState.window
  }

  const saved = loadSavedPosition()
  const initialPos = saved || getDefaultWidgetPosition(screen.getPrimaryDisplay())

  widgetState.window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: WINDOW_WIDTH,
    maxWidth: WINDOW_WIDTH,
    minHeight: WINDOW_HEIGHT,
    maxHeight: WINDOW_HEIGHT,
    useContentSize: true,
    x: initialPos.x,
    y: initialPos.y,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    type: 'toolbar',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false, // Prevents window from participating in OS focus deactivation cycle
    hasShadow: false,
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  widgetState.window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  // The notification area may only be measurable once its lookup has loaded. Until the user
  // places the widget, it moves to the measured spot then
  if (!saved) {
    const win = widgetState.window
    void loadTrayDetector().then(() => {
      if (win.isDestroyed() || loadSavedPosition()) return
      const pos = getDefaultWidgetPosition(screen.getPrimaryDisplay())
      const bounds = win.getBounds()
      if (bounds.x !== pos.x || bounds.y !== pos.y) {
        win.setBounds({ x: pos.x, y: pos.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT })
      }
    })
  }
  reloadAfterCrash(widgetState.window, 'Widget window')

  // Strictly prevent any resizing by OS, DWM, or Aero Snap
  widgetState.window.on('will-resize', (e: Electron.Event) => e.preventDefault())

  // Configure topmost level above Windows taskbar and make visible across workspaces
  widgetState.window.setAlwaysOnTop(true, WIDGET_WINDOW_LEVEL, 1)
  try {
    widgetState.window.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: WIDGET_VISIBLE_ON_FULLSCREEN
    })
  } catch (err) {
    logger.debug('main:widget', 'setVisibleOnAllWorkspaces failed in initWidgetWindow:', err)
  }

  // Prevent Chromium from resetting title
  widgetState.window.on('page-title-updated', (e: Electron.Event) => e.preventDefault())

  // Safeguard against OS, DWM, or external utilities auto-hiding or minimizing widget on app switch
  // (A hide for a full-screen app is era's own and stays.)
  widgetState.window.on('hide', () => {
    if (
      !widgetState.isUserInitiatedHide &&
      !widgetState.isHiddenForFullScreen &&
      isWidgetActive()
    ) {
      setTimeout(() => {
        if (
          widgetState.window &&
          !widgetState.window.isDestroyed() &&
          !widgetState.isUserInitiatedHide &&
          !widgetState.isHiddenForFullScreen &&
          isWidgetActive()
        ) {
          widgetState.window.showInactive()
          ensureWidgetTopmost({ moveTop: true })
        }
      }, 50)
    }
  })

  widgetState.window.on('minimize', () => {
    if (!widgetState.isUserInitiatedHide && isWidgetActive()) {
      widgetState.window?.restore()
      widgetState.window?.showInactive()
      ensureWidgetTopmost({ moveTop: true })
    }
  })

  const revealWidget = (): void => {
    if (widgetState.options.getShowWidget && !widgetState.options.getShowWidget()) {
      return
    }
    if (
      widgetState.window &&
      !widgetState.window.isDestroyed() &&
      !widgetState.window.isVisible()
    ) {
      widgetState.window.setAlwaysOnTop(true, WIDGET_WINDOW_LEVEL, 1)
      try {
        widgetState.window.setVisibleOnAllWorkspaces(true, {
          visibleOnFullScreen: WIDGET_VISIBLE_ON_FULLSCREEN
        })
      } catch (err) {
        logger.debug('main:widget', 'setVisibleOnAllWorkspaces failed in revealWidget:', err)
      }
      widgetState.window.showInactive()
      widgetState.window.moveTop()
      startTopmostMonitoring()
    }
  }

  // Bind reveal listeners BEFORE initiating load to eliminate race conditions
  widgetState.window.once('ready-to-show', revealWidget)
  widgetState.window.webContents.once('did-finish-load', () => {
    revealWidget()
    if (
      widgetState.sessionPayload &&
      widgetState.window &&
      !widgetState.window.isDestroyed() &&
      widgetState.window.webContents
    ) {
      widgetState.window.webContents.send(
        IpcChannels.UpdateSessionTimer,
        widgetState.sessionPayload
      )
    }
  })

  // Safe timeout fallback ensures the window never stays hidden
  setTimeout(() => {
    revealWidget()
  }, 400)

  // When main application window blurs, minimizes, or hides, immediately ensure floating widget stays on top
  rebindWidgetMainWindow(getActiveMainWindow())

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    widgetState.window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/widget.html`)
  } else {
    widgetState.window.loadFile(join(__dirname, '../renderer/widget.html'))
  }

  widgetState.window.on('closed', () => {
    stopTopmostMonitoring()
    widgetState.window = null
  })

  return widgetState.window
}
