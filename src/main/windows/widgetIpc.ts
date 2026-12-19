import { ipcMain, app, Menu, powerMonitor } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { logger } from '../platform/logger'
import { assertSenderIsAppWindow } from '../platform/ipcSecurity'
import { getPromptWindow, showPromptWindow } from './prompt'
import { ensureWidgetTopmost, widgetState } from './widgetState'
import { getActiveMainWindow } from './widgetMainWindow'
import {
  WINDOW_HEIGHT,
  WINDOW_WIDTH,
  clampPosition,
  getDefaultWidgetPosition
} from './widgetGeometry'
import { savePosition, setupScreenListeners } from './widgetPosition'
import { getWidgetWindow } from './widgetControls'

let widgetIpcInitialized = false

export function registerWidgetIpcAndListeners(): void {
  if (widgetIpcInitialized) return
  widgetIpcInitialized = true

  setupScreenListeners()

  try {
    app.on('browser-window-blur', () => {
      ensureWidgetTopmost({ moveTop: true })
    })
    app.on('browser-window-focus', () => {
      ensureWidgetTopmost({ moveTop: true })
    })
    if (powerMonitor) {
      powerMonitor.on('resume', () => ensureWidgetTopmost({ moveTop: true }))
      powerMonitor.on('unlock-screen', () => ensureWidgetTopmost({ moveTop: true }))
    }
  } catch (err) {
    logger.warn(
      'main:widget',
      'Failed to register window blur/focus and powerMonitor listeners for widget:',
      err
    )
  }

  const assertSender = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void => {
    assertSenderIsAppWindow(event, getActiveMainWindow, getPromptWindow, getWidgetWindow)
  }

  // IPC registration for widget actions and drag movement
  ipcMain.handle(IpcChannels.WidgetGetBounds, (event) => {
    assertSender(event)
    if (widgetState.window && !widgetState.window.isDestroyed()) {
      const bounds = widgetState.window.getBounds()
      const clamped = clampPosition(bounds.x, bounds.y, WINDOW_WIDTH, WINDOW_HEIGHT)
      if (
        bounds.x !== clamped.x ||
        bounds.y !== clamped.y ||
        bounds.width !== WINDOW_WIDTH ||
        bounds.height !== WINDOW_HEIGHT
      ) {
        widgetState.window.setBounds({
          x: clamped.x,
          y: clamped.y,
          width: WINDOW_WIDTH,
          height: WINDOW_HEIGHT
        })
      }
      return { ...clamped, width: WINDOW_WIDTH, height: WINDOW_HEIGHT }
    }
    return { ...getDefaultWidgetPosition(), width: WINDOW_WIDTH, height: WINDOW_HEIGHT }
  })

  ipcMain.on(IpcChannels.WidgetSetPosition, (event, payload: unknown) => {
    assertSender(event)
    if (widgetState.window && !widgetState.window.isDestroyed()) {
      if (!payload || typeof payload !== 'object') return
      const { x, y } = payload as { x?: unknown; y?: unknown }
      if (
        typeof x !== 'number' ||
        typeof y !== 'number' ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        return
      }
      const clamped = clampPosition(x, y, WINDOW_WIDTH)
      widgetState.window.setBounds({
        x: clamped.x,
        y: clamped.y,
        width: WINDOW_WIDTH,
        height: WINDOW_HEIGHT
      })
    }
  })

  ipcMain.handle(IpcChannels.WidgetSavePosition, async (event) => {
    assertSender(event)
    if (widgetState.window && !widgetState.window.isDestroyed()) {
      const [currX, currY] = widgetState.window.getPosition()
      const clamped = clampPosition(currX, currY, WINDOW_WIDTH)
      widgetState.window.setBounds({
        x: clamped.x,
        y: clamped.y,
        width: WINDOW_WIDTH,
        height: WINDOW_HEIGHT
      })
      ensureWidgetTopmost({ moveTop: true })
      await savePosition(clamped.x, clamped.y)
      return clamped
    }
    return null
  })

  function openSettings(): void {
    const mainWin = getActiveMainWindow()
    if (mainWin) {
      if (mainWin.isMinimized()) {
        mainWin.restore()
      }
      mainWin.show()
      mainWin.focus()
      const sendNavigate = (): void => {
        mainWin.webContents.send(IpcChannels.NavigateTab, 'settings')
      }
      if (mainWin.webContents.isLoading()) {
        mainWin.webContents.once('did-finish-load', sendNavigate)
      } else {
        sendNavigate()
      }
    }
  }

  ipcMain.on(IpcChannels.WidgetContextMenu, async (event) => {
    assertSender(event)
    if (!widgetState.window || widgetState.window.isDestroyed()) return

    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Log Now',
        click: () => {
          // Through the scheduler, so the check-in's answer time is capped as for the tray's
          if (widgetState.options.logNow) widgetState.options.logNow()
          else showPromptWindow()
        }
      },
      {
        label: 'Settings',
        click: () => {
          openSettings()
        }
      }
    ]

    const menu = Menu.buildFromTemplate(template)
    if (menu) {
      menu.popup()
    }
  })

  ipcMain.on(IpcChannels.WidgetShowApp, (event) => {
    assertSender(event)
    const mainWin = getActiveMainWindow()
    if (mainWin) {
      if (mainWin.isMinimized()) {
        mainWin.restore()
      }
      mainWin.show()
      mainWin.focus()
      ensureWidgetTopmost({ moveTop: true })
    }
  })

  ipcMain.on(IpcChannels.WidgetToggleSession, (event) => {
    assertSender(event)
    const mainWin = getActiveMainWindow()
    if (mainWin && mainWin.webContents) {
      mainWin.webContents.send(IpcChannels.SessionTogglePause)
    }
  })
}
