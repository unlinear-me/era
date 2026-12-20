import { type BrowserWindow } from 'electron'
import { type BreakNudgePayload, type SessionTimerPayload } from '@shared/types/session'
import { getPauseClockStart } from '@shared/sessionWork'
import { IpcChannels } from '@shared/types/ipc'
import { showNativeNotification } from '../platform/notifications'
import { isOtherAppFullScreen } from '../windows/fullScreenDetector'
import { logger } from '../platform/logger'

/** After this many reminders the user is taken to be done for now. */
const MAX_BREAK_NUDGES = 3

/** Tracks extended-break duration and emits escalating break reminders. */
export class BreakNudgeTracker {
  private startEpoch = 0
  /**
   * Whether a long-break reminder may flash the main window's taskbar button. Only for time nobody chose
   * to take off: a pause the user made, or a finished session waiting for its check-in, is not.
   */
  private mayFlash = false
  private lastEpoch = 0
  private count = 0

  public updateFromSession(payload: SessionTimerPayload, isOnBreak: boolean, now: number): void {
    this.mayFlash = isOnBreak && !payload.isPaused
    if (isOnBreak) {
      if (this.startEpoch === 0) {
        this.startEpoch =
          payload.afkBreakStartEpoch && payload.afkBreakStartEpoch > 0
            ? payload.afkBreakStartEpoch
            : payload.isPaused && payload.pauseStartEpoch
              ? getPauseClockStart(payload)
              : payload.emptyInProgressStartEpoch && payload.emptyInProgressStartEpoch > 0
                ? payload.emptyInProgressStartEpoch
                : now
        this.count = 0
        this.lastEpoch = 0
      }
    } else {
      this.reset()
    }
  }

  public reset(): void {
    this.startEpoch = 0
    this.count = 0
    this.lastEpoch = 0
  }

  public ensureStarted(now: number): void {
    if (this.startEpoch === 0) {
      this.startEpoch = now
    }
  }

  /** How many long-break reminders are due after this long on break. */
  public dueBreakNudges(breakDurationMs: number, frequencyMinutes: number): number {
    // First nudge at 2x interval, subsequent nudges every 1x interval after that
    const intervalMs = Math.max(1, frequencyMinutes) * 60 * 1000
    const firstNudgeMs = intervalMs * 2
    if (breakDurationMs < firstNudgeMs) return 0
    return Math.min(MAX_BREAK_NUDGES, 1 + Math.floor((breakDurationMs - firstNudgeMs) / intervalMs))
  }

  /** Reminders that fell due while the user was away are not shown the moment they are back. */
  public skipMissed(now: number, frequencyMinutes: number): void {
    if (this.startEpoch === 0) return
    const due = this.dueBreakNudges(now - this.startEpoch, frequencyMinutes)
    if (due > this.count) {
      this.count = due
      this.lastEpoch = now
    }
  }

  public check(
    now: number,
    frequencyMinutes: number,
    getMainWindow?: () => BrowserWindow | null
  ): void {
    if (this.startEpoch === 0) return

    const intervalMs = frequencyMinutes * 60 * 1000
    const breakDurationMs = now - this.startEpoch
    const due = this.dueBreakNudges(breakDurationMs, frequencyMinutes)
    if (due <= this.count) return
    if (this.lastEpoch && now - this.lastEpoch < 60 * 1000) return

    // Several due at once (the app was busy or the interval shrank): one reminder, the latest
    this.count = due
    this.lastEpoch = now

    const breakMins = Math.round(breakDurationMs / 60000)
    const urgency = this.count

    let title: string
    let body: string
    if (urgency === 1) {
      title = 'Break running long'
      body = `${breakMins} minutes on break. That is the length of ${Math.floor(breakDurationMs / intervalMs)} focus sessions.`
    } else if (urgency === 2) {
      title = 'Still on break'
      body = `${breakMins} minutes on break. None of it counts toward your target.`
    } else {
      title = 'Extended break'
      body = `${breakMins} minutes on break, reminder ${urgency}. Start a task or call it a day.`
    }

    const mainWin = getMainWindow?.()

    const nudgePayload: BreakNudgePayload = {
      urgency,
      breakMinutes: breakMins,
      intervalMinutes: frequencyMinutes,
      title,
      body,
      timestamp: now
    }

    if (mainWin && !mainWin.isDestroyed() && mainWin.webContents) {
      try {
        mainWin.webContents.send(IpcChannels.BreakNudge, nudgePayload)
      } catch (err) {
        logger.warn('scheduler', 'Failed to send BreakNudge IPC message to main window:', err)
      }
    }

    showNativeNotification({
      kind: 'break-reminder',
      title,
      body,
      onClick: () => {
        if (mainWin && !mainWin.isDestroyed()) {
          if (mainWin.isMinimized()) mainWin.restore()
          mainWin.show()
          mainWin.focus()
        }
      }
    })

    // From the second reminder on the taskbar button flashes, never taking the screen or keyboard
    // from what the user is doing, and never for time the user chose to take off
    if (
      urgency >= 2 &&
      this.mayFlash &&
      !isOtherAppFullScreen() &&
      mainWin &&
      !mainWin.isDestroyed() &&
      !mainWin.isFocused()
    ) {
      mainWin.flashFrame(true)
      mainWin.once('focus', () => {
        if (!mainWin.isDestroyed()) mainWin.flashFrame(false)
      })
    }

    logger.info(
      'scheduler',
      `Break nudge #${urgency}: ${breakMins}m on break (interval: ${frequencyMinutes}m)`
    )
  }
}
