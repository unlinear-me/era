import type { BrowserWindow } from 'electron'
import type { SessionTimerPayload } from '@shared/types/session'
import { logger } from '../platform/logger'
import { isOtherAppFullScreen, loadFullScreenDetector } from './fullScreenDetector'

export interface WidgetOptions {
  getShowWidget?: () => boolean
  logNow?: () => void
}

/** Mutable state shared by the widget modules. */
export const widgetState: {
  window: BrowserWindow | null
  options: WidgetOptions
  isUserInitiatedHide: boolean
  sessionPayload: SessionTimerPayload | null
  /** Hidden by era itself while another app fills the screen; shown again afterwards. */
  isHiddenForFullScreen: boolean
} = {
  window: null,
  options: {},
  isUserInitiatedHide: false,
  sessionPayload: null,
  isHiddenForFullScreen: false
}

export const WIDGET_WINDOW_LEVEL = 'screen-saver' as const
export const WIDGET_VISIBLE_ON_FULLSCREEN = true

let topmostInterval: NodeJS.Timeout | null = null

export function isWidgetActive(): boolean {
  if (widgetState.isUserInitiatedHide) return false
  if (widgetState.options.getShowWidget && !widgetState.options.getShowWidget()) return false
  return true
}

/**
 * Hides the widget while another app is full screen, and shows it again afterwards. Returns
 * whether it is hidden for that reason, in which case it must not be raised.
 */
function followFullScreen(): boolean {
  const win = widgetState.window
  if (!win || win.isDestroyed()) return false
  widgetState.isHiddenForFullScreen = isOtherAppFullScreen()
  // Also when something else showed it meanwhile
  if (widgetState.isHiddenForFullScreen && win.isVisible()) win.hide()
  return widgetState.isHiddenForFullScreen
}

export function ensureWidgetTopmost(options?: { moveTop?: boolean }): void {
  if (widgetState.window && !widgetState.window.isDestroyed() && isWidgetActive()) {
    // Staying on top of the taskbar must not mean covering a video, game or slideshow
    if (followFullScreen()) return
    if (widgetState.window.isMinimized()) {
      widgetState.window.restore()
    }
    if (!widgetState.window.isVisible()) {
      widgetState.window.showInactive()
    }
    widgetState.window.setAlwaysOnTop(true, WIDGET_WINDOW_LEVEL, 1)
    try {
      widgetState.window.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: WIDGET_VISIBLE_ON_FULLSCREEN
      })
    } catch (err) {
      logger.debug('main:widget', 'setVisibleOnAllWorkspaces failed in ensureWidgetTopmost:', err)
    }
    if (options?.moveTop !== false) {
      widgetState.window.moveTop()
    }
  }
}

export function startTopmostMonitoring(): void {
  if (topmostInterval) return
  void loadFullScreenDetector()
  topmostInterval = setInterval(() => {
    if (widgetState.window && !widgetState.window.isDestroyed() && isWidgetActive()) {
      ensureWidgetTopmost({ moveTop: true })
    }
  }, 1000)
}

export function stopTopmostMonitoring(): void {
  if (topmostInterval) {
    clearInterval(topmostInterval)
    topmostInterval = null
  }
}
