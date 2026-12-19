import { type BrowserWindow } from 'electron'
import {
  isPromptVisible,
  onPromptDismiss,
  setPromptSnoozeHandler,
  showPromptWindow
} from '../windows/prompt'
import { isOtherAppFullScreen } from '../windows/fullScreenDetector'
import { IpcChannels } from '@shared/types/ipc'
import { logger } from '../platform/logger'

/** Subscribes to external prompt dismiss/snooze events and returns a cleanup callback. */
export function bindPromptDismiss(
  snooze: (minutes: number) => void,
  getMainWindow?: () => BrowserWindow | null
): (() => void) | null {
  if (typeof onPromptDismiss !== 'function') return null
  const cleanup = onPromptDismiss(() => {
    logger.info('scheduler', 'Prompt window dismissed externally, snoozing to preserve work block')
    snooze(5)
    const mainWin = getMainWindow?.()
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send(IpcChannels.SessionQuickAction, 'snooze')
    }
  })
  if (typeof setPromptSnoozeHandler === 'function') {
    setPromptSnoozeHandler((minutes) => snooze(minutes || 5))
  }
  return cleanup
}

export function clearPromptSnoozeHandler(): void {
  if (typeof setPromptSnoozeHandler === 'function') {
    setPromptSnoozeHandler(null)
  }
}

export function tryShowSessionEnd(
  hasResumeTimeout: boolean
): 'shown' | 'already-open' | 'deferred' {
  if (hasResumeTimeout) return 'deferred'
  if (isPromptVisible()) return 'already-open'
  if (isOtherAppFullScreen()) {
    logger.debug('scheduler', 'Another app is full screen, deferring session-end check-in')
    return 'deferred'
  }
  showPromptWindow()
  return 'shown'
}

export function tryTriggerScheduledPrompt(
  hasResumeTimeout: boolean,
  isDeferred: boolean,
  promptTriggeredAt: number
): { outcome: 'shown' | 'defer'; delayMs?: number } {
  if (hasResumeTimeout) {
    logger.debug('scheduler', 'Resume grace period is active, deferring prompt')
    return { outcome: 'defer' }
  }
  if (isDeferred) {
    logger.debug(
      'scheduler',
      'Active focus, break, or paused session in progress, deferring periodic check-in prompt'
    )
    return { outcome: 'defer', delayMs: 60 * 1000 }
  }
  if (isOtherAppFullScreen()) {
    // A slideshow, game or video is not interrupted; "Log now" can still open the prompt
    logger.debug('scheduler', 'Another app is full screen, deferring periodic check-in prompt')
    return { outcome: 'defer', delayMs: 60 * 1000 }
  }
  if (promptTriggeredAt || isPromptVisible()) {
    logger.debug('scheduler', 'Prompt window is already open, deferring prompt re-trigger')
    return { outcome: 'defer', delayMs: 2 * 60 * 1000 }
  }
  logger.info('scheduler', 'Interval reached, triggering prompt')
  showPromptWindow()
  return { outcome: 'shown' }
}
