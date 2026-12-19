import { type BrowserWindow } from 'electron'
import { logger } from '../platform/logger'
import { ensureWidgetTopmost, isWidgetActive, widgetState } from './widgetState'

let mainWindowRef: BrowserWindow | null = null
let getMainWindowRef: (() => BrowserWindow | null) | null = null

let boundMainWindow: BrowserWindow | null = null
let onBlurListener: (() => void) | null = null
let onMinimizeListener: (() => void) | null = null
let onHideListener: (() => void) | null = null
let onFocusListener: (() => void) | null = null
let onShowListener: (() => void) | null = null
let onRestoreListener: (() => void) | null = null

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
      if (onBlurListener) {
        boundMainWindow.removeListener('blur', onBlurListener)
      }
      if (onMinimizeListener) {
        boundMainWindow.removeListener('minimize', onMinimizeListener)
      }
      if (onHideListener) {
        boundMainWindow.removeListener('hide', onHideListener)
      }
      if (onFocusListener) {
        boundMainWindow.removeListener('focus', onFocusListener)
      }
      if (onShowListener) {
        boundMainWindow.removeListener('show', onShowListener)
      }
      if (onRestoreListener) {
        boundMainWindow.removeListener('restore', onRestoreListener)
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
  onBlurListener = null
  onMinimizeListener = null
  onHideListener = null
  onFocusListener = null
  onShowListener = null
  onRestoreListener = null

  if (targetWin && !targetWin.isDestroyed()) {
    onBlurListener = () => ensureWidgetTopmost({ moveTop: true })
    onMinimizeListener = () => {
      if (widgetState.window && !widgetState.window.isDestroyed() && isWidgetActive()) {
        ensureWidgetTopmost({ moveTop: true })
        widgetState.window.showInactive()
      }
    }
    onHideListener = () => {
      if (widgetState.window && !widgetState.window.isDestroyed() && isWidgetActive()) {
        ensureWidgetTopmost({ moveTop: true })
        widgetState.window.showInactive()
      }
    }
    onFocusListener = () => ensureWidgetTopmost({ moveTop: true })
    onShowListener = () => ensureWidgetTopmost({ moveTop: true })
    onRestoreListener = () => ensureWidgetTopmost({ moveTop: true })

    targetWin.on('blur', onBlurListener)
    targetWin.on('minimize', onMinimizeListener)
    targetWin.on('hide', onHideListener)
    targetWin.on('focus', onFocusListener)
    targetWin.on('show', onShowListener)
    targetWin.on('restore', onRestoreListener)
    boundMainWindow = targetWin
  }
}

export function setWidgetMainWindow(
  mainWindow: BrowserWindow | (() => BrowserWindow | null)
): void {
  if (typeof mainWindow === 'function') {
    getMainWindowRef = mainWindow
  } else {
    mainWindowRef = mainWindow
    getMainWindowRef = () => mainWindowRef
  }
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
  return mainWindowRef && !mainWindowRef.isDestroyed() ? mainWindowRef : null
}

export function getActiveMainWindow(): BrowserWindow | null {
  const win = getActiveMainWindowInternal()
  if (win && win !== boundMainWindow) {
    rebindWidgetMainWindow(win)
  }
  return win
}
