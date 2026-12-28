import { type BrowserWindow } from 'electron'
import { logger } from '../platform/logger'
import { ensureWidgetTopmost, isWidgetActive, widgetState } from './widgetState'

let getMainWindowRef: (() => BrowserWindow | null) | null = null
let boundMainWindow: BrowserWindow | null = null

const TOPMOST_EVENTS = ['blur', 'focus', 'show', 'restore'] as const
const VISIBILITY_EVENTS = ['minimize', 'hide'] as const

const handleTopmostEvent = (): void => {
  ensureWidgetTopmost({ moveTop: true })
}

const handleVisibilityEvent = (): void => {
  if (widgetState.window && !widgetState.window.isDestroyed() && isWidgetActive()) {
    ensureWidgetTopmost({ moveTop: true })
    widgetState.window.showInactive()
  }
}

export function rebindWidgetMainWindow(newMain?: BrowserWindow | null): void {
  const targetWin =
    newMain !== undefined
      ? newMain && !newMain.isDestroyed()
        ? newMain
        : null
      : getActiveMainWindowInternal()

  if (boundMainWindow === targetWin) return

  if (boundMainWindow && !boundMainWindow.isDestroyed()) {
    try {
      for (const event of TOPMOST_EVENTS) {
        boundMainWindow.removeListener(event as 'blur', handleTopmostEvent)
      }
      for (const event of VISIBILITY_EVENTS) {
        boundMainWindow.removeListener(event as 'hide', handleVisibilityEvent)
      }
    } catch (err) {
      logger.debug(
        'main:widget',
        'Failed removing listeners from old main window during rebind:',
        err
      )
    }
  }

  boundMainWindow = null

  if (targetWin && !targetWin.isDestroyed()) {
    for (const event of TOPMOST_EVENTS) {
      targetWin.on(event as 'blur', handleTopmostEvent)
    }
    for (const event of VISIBILITY_EVENTS) {
      targetWin.on(event as 'hide', handleVisibilityEvent)
    }
    boundMainWindow = targetWin
  }
}

export function setWidgetMainWindow(mainWindow: () => BrowserWindow | null): void {
  getMainWindowRef = mainWindow
  rebindWidgetMainWindow(getActiveMainWindowInternal())
}

function getActiveMainWindowInternal(): BrowserWindow | null {
  if (getMainWindowRef) {
    try {
      const win = getMainWindowRef()
      if (win && !win.isDestroyed()) return win
    } catch (err) {
      logger.debug('main:widget', 'Failed resolving main window from getMainWindowRef:', err)
    }
  }
  return null
}

export function getActiveMainWindow(): BrowserWindow | null {
  const win = getActiveMainWindowInternal()
  if (win && win !== boundMainWindow) {
    rebindWidgetMainWindow(win)
  }
  return win
}
