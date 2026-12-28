import { type BrowserWindow } from 'electron'
import { DEFAULT_SNOOZE_MINUTES } from '@shared/types/session'
import { MINUTE_MS } from '@shared/date'
import {
  isPromptVisible,
  onPromptDismiss,
  setPromptSnoozeHandler,
  showPromptWindow
} from '../windows/prompt'
import { isOtherAppFullScreen } from '../windows/fullScreenDetector'
import { IpcChannels } from '@shared/types/ipc'
import { logger } from '../platform/logger'

const DEFER_ACTIVE_OR_FULLSCREEN_MS = MINUTE_MS
const DEFER_ALREADY_OPEN_MS = 2 * MINUTE_MS

/** Subscribes to external prompt dismiss/snooze events and returns a cleanup callback. */
export function bindPromptDismiss(
  snooze: (minutes: number) => void,
  getMainWindow?: () => BrowserWindow | null
): (() => void) | null {
  const cleanup = onPromptDismiss(() => {
    logger.info('scheduler', 'Prompt window dismissed externally, snoozing to preserve work block')
    snooze(DEFAULT_SNOOZE_MINUTES)
    const mainWin = getMainWindow?.()
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send(IpcChannels.SessionQuickAction, 'snooze')
    }
  })
  setPromptSnoozeHandler((minutes) => snooze(minutes || DEFAULT_SNOOZE_MINUTES))
  return cleanup
}

export function clearPromptSnoozeHandler(): void {
  setPromptSnoozeHandler(null)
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
    return { outcome: 'defer', delayMs: DEFER_ACTIVE_OR_FULLSCREEN_MS }
  }
  if (isOtherAppFullScreen()) {
    // A slideshow, game or video is not interrupted; "Log now" can still open the prompt
    logger.debug('scheduler', 'Another app is full screen, deferring periodic check-in prompt')
    return { outcome: 'defer', delayMs: DEFER_ACTIVE_OR_FULLSCREEN_MS }
  }
  if (promptTriggeredAt || isPromptVisible()) {
    logger.debug('scheduler', 'Prompt window is already open, deferring prompt re-trigger')
    return { outcome: 'defer', delayMs: DEFER_ALREADY_OPEN_MS }
  }
  logger.info('scheduler', 'Interval reached, triggering prompt')
  showPromptWindow()
  return { outcome: 'shown' }
}
