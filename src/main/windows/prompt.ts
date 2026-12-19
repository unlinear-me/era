import { BrowserWindow, screen, ipcMain, app } from 'electron'
import { join } from 'path'
import { IpcChannels } from '@shared/types/ipc'
import { appIcon } from './appIcon'
import { logger } from '../platform/logger'
import { reloadAfterCrash } from './crashRecovery'
import { assertSenderIsAppWindow } from '../platform/ipcSecurity'
import { showNativeNotification, closeNativeNotification } from '../platform/notifications'

let promptWindow: BrowserWindow | null = null
let mainWindowRef: BrowserWindow | null = null
let getMainWindowRef: (() => BrowserWindow | null) | null = null
let ipcRegistered = false
let isQuitting = false
let hasPendingLoadNotification = false
let fallbackTimer: NodeJS.Timeout | null = null

export function setPromptMainWindow(
  mainWindow: BrowserWindow | (() => BrowserWindow | null)
): void {
  if (typeof mainWindow === 'function') {
    getMainWindowRef = mainWindow
  } else {
    mainWindowRef = mainWindow
    getMainWindowRef = () => mainWindowRef
  }
}

function getActivePromptMainWindow(): BrowserWindow | null {
  if (getMainWindowRef) {
    const win = getMainWindowRef()
    if (win && !win.isDestroyed()) return win
  }
  return mainWindowRef && !mainWindowRef.isDestroyed() ? mainWindowRef : null
}

app.on('before-quit', () => {
  isQuitting = true
})

type DismissListener = () => void
const dismissListeners: Set<DismissListener> = new Set()
let directSnoozeHandler: ((minutes?: number) => void) | null = null

export function setPromptSnoozeHandler(handler: ((minutes?: number) => void) | null): void {
  directSnoozeHandler = handler
}

export function onPromptDismiss(listener: DismissListener): () => void {
  dismissListeners.add(listener)
  return () => {
    dismissListeners.delete(listener)
  }
}

function emitPromptDismissed(): void {
  let handled = false
  for (const listener of dismissListeners) {
    try {
      listener()
      handled = true
    } catch (err) {
      logger.warn('prompt', 'Error executing prompt dismiss listener:', err)
    }
  }
  if (!handled) {
    hidePromptWindow()
    if (directSnoozeHandler) {
      try {
        directSnoozeHandler(5)
      } catch (err) {
        logger.warn('prompt', 'Error executing direct snooze handler:', err)
      }
    }
  }
}

/**
 * Returns the active display where the user's cursor currently resides.
 * Falls back to primary display if cursor coordinates cannot be resolved.
 */
export function getActiveDisplay(): Electron.Display {
  try {
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    if (display) return display
  } catch (err) {
    logger.debug(
      'prompt',
      'Failed to resolve display under cursor, falling back to primary display:',
      err
    )
  }
  return screen.getPrimaryDisplay()
}

/**
 * Computes bottom-right position for the prompt popup on the target display's
 * usable work area (accounting for multi-monitor offsets and docked taskbars).
 */
function getPromptPosition(
  display: Electron.Display,
  width = 400,
  height = 500
): { x: number; y: number } {
  const workArea = display?.workArea || display?.bounds || { x: 0, y: 0, width: 1920, height: 1080 }
  const padding = 20
  const idealX = Math.round(workArea.x + workArea.width - width - padding)
  const idealY = Math.round(workArea.y + workArea.height - height - padding)
  const minX = workArea.width >= width + padding ? workArea.x + padding : workArea.x
  const minY = workArea.height >= height + padding ? workArea.y + padding : workArea.y
  const x = Math.max(minX, idealX)
  const y = Math.max(minY, idealY)
  return { x, y }
}

function registerIpc(): void {
  if (ipcRegistered) return
  ipcRegistered = true

  const assertSender = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): void => {
    assertSenderIsAppWindow(event, getActivePromptMainWindow, getPromptWindow)
  }

  ipcMain.on(IpcChannels.PromptResize, (event, height: number) => {
    assertSender(event)
    if (!promptWindow || promptWindow.isDestroyed()) return
    if (typeof height !== 'number' || !Number.isFinite(height)) return
    const currentBounds = promptWindow.getBounds()
    let targetDisplay: Electron.Display
    try {
      targetDisplay = screen.getDisplayNearestPoint({
        x: currentBounds.x + Math.floor(currentBounds.width / 2),
        y: currentBounds.y + Math.floor(currentBounds.height / 2)
      })
    } catch (err) {
      logger.debug(
        'prompt',
        'Failed to determine target display for prompt position, using primary display:',
        err
      )
      targetDisplay = screen.getPrimaryDisplay()
    }

    const dipHeight = Math.round(height)
    const workArea = targetDisplay.workArea || targetDisplay.bounds || { height: 1080 }
    const maxScreenHeight = Math.max(160, Math.floor(workArea.height - 40))
    const windowWidth = 400
    const clampedHeight = Math.max(160, Math.min(550, maxScreenHeight, dipHeight))
    const { x, y } = getPromptPosition(targetDisplay, windowWidth, clampedHeight)

    if (
      Math.abs(currentBounds.height - clampedHeight) >= 4 ||
      Math.abs(currentBounds.y - y) >= 4 ||
      Math.abs(currentBounds.x - x) >= 4
    ) {
      promptWindow.setBounds({ x, y, width: windowWidth, height: clampedHeight }, false)
    }
  })
}

function createPromptWindow(): BrowserWindow {
  if (promptWindow && !promptWindow.isDestroyed()) {
    return promptWindow
  }

  const targetDisplay = getActiveDisplay()
  const windowWidth = 400
  const windowHeight = 500
  const { x, y } = getPromptPosition(targetDisplay, windowWidth, windowHeight)

  promptWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x,
    y,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    focusable: true,
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  promptWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // A check-in that was open when the page crashed is shown again once it has reloaded
  reloadAfterCrash(promptWindow, 'Prompt window', () => {
    if (promptWindow && !promptWindow.isDestroyed()) {
      promptWindow.webContents.send(
        isPromptVisible() ? IpcChannels.PromptShown : IpcChannels.PromptHidden
      )
    }
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    promptWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/prompt.html`)
  } else {
    promptWindow.loadFile(join(__dirname, '../renderer/prompt.html'))
  }

  promptWindow.on('focus', () => {
    clearPromptFallbackNotification()
  })

  promptWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      const wasVisible = promptWindow
        ? !promptWindow.isDestroyed() && promptWindow.isVisible()
        : false
      hidePromptWindow()
      if (wasVisible) {
        emitPromptDismissed()
      }
    }
  })

  promptWindow.on('closed', () => {
    promptWindow = null
    hasPendingLoadNotification = false
    clearPromptFallbackNotification()
  })

  registerIpc()

  return promptWindow
}

export function isPromptVisible(): boolean {
  return Boolean(promptWindow && !promptWindow.isDestroyed() && promptWindow.isVisible())
}

export function getPromptWindow(): BrowserWindow | null {
  return promptWindow && !promptWindow.isDestroyed() ? promptWindow : null
}

function clearPromptFallbackNotification(): void {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
  closeNativeNotification('check-in')
}

function triggerNotificationFallback(): void {
  const isFocused = Boolean(
    promptWindow && typeof promptWindow.isFocused === 'function' && promptWindow.isFocused()
  )
  if (isPromptVisible() && !isFocused) {
    showNativeNotification({
      kind: 'check-in',
      title: 'era Check-in',
      body: 'Time to record your work or take a break.',
      onClick: () => {
        showPromptWindow()
      }
    })
  }
}

const PROMPT_FOCUS_FALLBACK_MS = 5000

export function showPromptWindow(): void {
  if (!promptWindow || promptWindow.isDestroyed()) {
    createPromptWindow()
  }

  if (promptWindow) {
    // A check-in that is still open keeps its place and its timing ("appeared at", selection);
    // it is only brought to the front again
    const alreadyShown = promptWindow.isVisible() && !promptWindow.webContents.isLoading()

    if (promptWindow.isMinimized()) {
      promptWindow.restore()
    }

    if (!alreadyShown) {
      // Open on the display where the user's cursor currently is
      const targetDisplay = getActiveDisplay()
      const currentBounds = promptWindow.getBounds()
      const windowWidth = currentBounds.width > 0 ? currentBounds.width : 400
      const windowHeight = currentBounds.height > 0 ? currentBounds.height : 500
      const { x, y } = getPromptPosition(targetDisplay, windowWidth, windowHeight)
      promptWindow.setBounds({ x, y, width: windowWidth, height: windowHeight })
    }
    try {
      promptWindow.setAlwaysOnTop(true, 'floating')
    } catch (err) {
      logger.debug(
        'prompt',
        'Floating always-on-top not supported, falling back to standard always-on-top:',
        err
      )
      try {
        promptWindow.setAlwaysOnTop(true)
      } catch (fallbackErr) {
        logger.warn('prompt', 'Failed to set prompt window always-on-top:', fallbackErr)
      }
    }
    try {
      promptWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    } catch (err) {
      logger.debug(
        'prompt',
        'setVisibleOnAllWorkspaces not supported or failed on current platform:',
        err
      )
    }
    // A check-in takes the keyboard so it can be answered without reaching for the mouse.
    // The OS can still refuse to hand over focus; a notification then points to it.
    clearPromptFallbackNotification()
    promptWindow.show()
    promptWindow.focus()
    promptWindow.webContents.focus()
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null
      triggerNotificationFallback()
    }, PROMPT_FOCUS_FALLBACK_MS)

    const notifyRenderer = (): void => {
      hasPendingLoadNotification = false
      if (promptWindow && !promptWindow.isDestroyed() && promptWindow.webContents) {
        // The prompt may have been hidden again while it was still loading
        promptWindow.webContents.send(
          isPromptVisible() ? IpcChannels.PromptShown : IpcChannels.PromptHidden
        )
      }
    }

    if (alreadyShown) return

    if (promptWindow.webContents.isLoading()) {
      if (!hasPendingLoadNotification) {
        hasPendingLoadNotification = true
        promptWindow.webContents.once('did-finish-load', notifyRenderer)
      }
    } else {
      hasPendingLoadNotification = false
      notifyRenderer()
    }
  }
}

export function hidePromptWindow(): void {
  clearPromptFallbackNotification()
  if (promptWindow && !promptWindow.isDestroyed()) {
    promptWindow.hide()
    // The page keeps running while hidden, so tell it to stop its inactivity alarm
    promptWindow.webContents.send(IpcChannels.PromptHidden)
  }
}
