import { type BrowserWindow } from 'electron'
import { type TrayGenerator } from './tray'
import { type ReminderScheduler } from '../scheduler/scheduler'
import { type SessionTimerPayload } from '@shared/types/session'
import {
  formatTaskbarTitle,
  formatTaskbarThumbnailTooltip,
  formatTrayTooltip,
  calculateTaskbarProgress,
  formatSecondsForTaskbar
} from '@shared/taskbar'
import { logger } from './logger'

export class TaskbarManager {
  private getMainWindow: () => BrowserWindow | null
  private trayGenerator: TrayGenerator
  private scheduler?: ReminderScheduler
  private currentSession: SessionTimerPayload | null = null
  private idleTimerId: NodeJS.Timeout | null = null
  private lastFlashedZero = false
  private lastAppliedTitle: string | null = null
  private lastAppliedProgress: number | null = null
  private lastAppliedProgressMode: string | null = null
  private lastAppliedTooltip: string | null = null
  private lastAppliedIdleTitle: string | null = null
  private lastAppliedIdleTooltip: string | null = null
  private lastAppliedIdleProgress: number | null = null
  private lastAppliedIdleTimeDisplay: string | null = null
  private boundWindow: BrowserWindow | null = null
  private boundFocusListener: (() => void) | null = null

  constructor(
    mainWindow: BrowserWindow | (() => BrowserWindow | null),
    trayGenerator: TrayGenerator,
    scheduler?: ReminderScheduler
  ) {
    this.getMainWindow = typeof mainWindow === 'function' ? mainWindow : () => mainWindow
    this.trayGenerator = trayGenerator
    this.scheduler = scheduler

    this.rebindWindow()
    this.startIdleMonitor()
  }

  private getWindowInternal(): BrowserWindow | null {
    const win = this.getMainWindow()
    return win && !win.isDestroyed() ? win : null
  }

  private getWindow(): BrowserWindow | null {
    const win = this.getWindowInternal()
    if (win && win !== this.boundWindow) {
      this.rebindWindow(win)
    }
    return win
  }

  private onFocus(): void {
    try {
      const currentWin = this.getWindowInternal()
      currentWin?.flashFrame(false)
    } catch (err) {
      logger.debug('taskbar', 'Failed to clear flashFrame on focus:', err)
    }
  }

  public rebindWindow(newWin?: BrowserWindow | null): void {
    const targetWin =
      newWin !== undefined
        ? newWin && !newWin.isDestroyed()
          ? newWin
          : null
        : this.getWindowInternal()

    if (this.boundWindow === targetWin) return

    if (this.boundWindow && !this.boundWindow.isDestroyed() && this.boundFocusListener) {
      try {
        this.boundWindow.removeListener('focus', this.boundFocusListener)
      } catch (err) {
        logger.debug('taskbar', 'Failed to remove focus listener from boundWindow:', err)
      }
    }

    this.boundWindow = null
    this.boundFocusListener = null

    if (targetWin && !targetWin.isDestroyed()) {
      const listener = (): void => this.onFocus()
      targetWin.on('focus', listener)
      this.boundWindow = targetWin
      this.boundFocusListener = listener
    }
  }

  /**
   * Called when renderer sends session timer updates (e.g. tick, pause, resume, start, end)
   */
  public updateSession(payload: SessionTimerPayload): void {
    const win = this.getWindow()
    if (!win) return

    this.currentSession = payload

    if (payload.isActive) {
      this.applyActiveSession(payload)
    } else {
      this.applyIdle()
    }
  }

  private applyActiveSession(payload: SessionTimerPayload): void {
    const win = this.getWindow()
    if (!win) return

    this.lastAppliedIdleTitle = null
    this.lastAppliedIdleTooltip = null
    this.lastAppliedIdleProgress = null
    this.lastAppliedIdleTimeDisplay = null

    const title = formatTaskbarTitle(payload)
    const thumbnailTooltip = formatTaskbarThumbnailTooltip(payload)
    const trayTooltip = formatTrayTooltip(payload)
    const { progress, mode } = calculateTaskbarProgress(payload)

    try {
      // 1. Taskbar Window Title
      if (this.lastAppliedTitle !== title) {
        win.setTitle(title)
        this.lastAppliedTitle = title
      }

      // 2. Taskbar Progress Bar (native Windows / macOS)
      if (this.lastAppliedProgress !== progress || this.lastAppliedProgressMode !== mode) {
        win.setProgressBar(progress, { mode })
        this.lastAppliedProgress = progress
        this.lastAppliedProgressMode = mode
      }

      // 3. Taskbar Thumbnail Tooltip (Windows)
      if (this.lastAppliedTooltip !== thumbnailTooltip) {
        if (process.platform === 'win32') {
          win.setThumbnailToolTip(thumbnailTooltip)
        }
        this.lastAppliedTooltip = thumbnailTooltip
      }

      // 4. System Tray Tooltip and Menu
      const timeStr = payload.isOvertime
        ? `+${formatSecondsForTaskbar(Math.abs(payload.secondsRemaining))}`
        : formatSecondsForTaskbar(Math.max(0, payload.secondsRemaining))
      const macTitle = payload.isBreak
        ? `Break: ${timeStr}`
        : payload.isPaused
          ? `Paused: ${timeStr}`
          : timeStr

      this.trayGenerator.updateStatus({
        tooltip: trayTooltip,
        title: macTitle
      })

      // 5. Flash taskbar frame on reaching 0 seconds (completion alert). The session pauses the
      // moment its timer runs out, so a paused session counts too.
      if (
        payload.isActive &&
        payload.secondsRemaining <= 0 &&
        !payload.isBreak &&
        !payload.isAfk &&
        !this.lastFlashedZero
      ) {
        this.lastFlashedZero = true
        win.flashFrame(true)
      } else if (payload.secondsRemaining > 0) {
        this.lastFlashedZero = false
      }
    } catch (err) {
      logger.warn('taskbar', 'Failed to update taskbar session state:', err)
    }
  }

  public applyIdle(): void {
    this.lastFlashedZero = false
    this.lastAppliedTitle = null
    this.lastAppliedProgress = null
    this.lastAppliedProgressMode = null
    this.lastAppliedTooltip = null

    const win = this.getWindow()

    try {
      const idle = this.getIdleReminderStatus()

      if (idle) {
        // 1. Taskbar Window Title: constantly visible on taskbar button
        const timeDisplay =
          idle.secondsRemaining < 60 ? `${idle.secondsRemaining}s` : `${idle.minutesRemaining}m`
        const title = `[${timeDisplay}] Next session · era`
        const tooltip = `Next session in ${idle.minutesRemaining}m (${idle.timeString})`

        if (this.lastAppliedIdleTitle !== title) {
          win?.setTitle(title)
          this.lastAppliedIdleTitle = title
        }

        // Clear taskbar progress bar when idle to avoid permanent green fill on Windows taskbar
        if (this.lastAppliedIdleProgress !== -1) {
          win?.setProgressBar(-1)
          this.lastAppliedIdleProgress = -1
        }

        if (this.lastAppliedIdleTooltip !== tooltip) {
          if (process.platform === 'win32' && win) {
            win.setThumbnailToolTip(tooltip)
          }
          this.lastAppliedIdleTooltip = tooltip
        }

        if (this.lastAppliedIdleTimeDisplay !== timeDisplay) {
          this.trayGenerator.updateStatus({
            tooltip: `era - Next session in ${idle.minutesRemaining}m (${idle.timeString})`,
            title: timeDisplay
          })
          this.lastAppliedIdleTimeDisplay = timeDisplay
        }
      } else {
        if (this.lastAppliedIdleTitle === 'era') return
        this.lastAppliedIdleTitle = 'era'
        this.lastAppliedIdleProgress = -1
        this.lastAppliedIdleTooltip = 'era'
        this.lastAppliedIdleTimeDisplay = ''

        win?.setTitle('era')
        win?.setProgressBar(-1)

        if (process.platform === 'win32' && win) {
          win.setThumbnailToolTip('era')
        }

        this.trayGenerator.updateStatus({
          tooltip: 'era',
          title: ''
        })
      }
    } catch (err) {
      logger.warn('taskbar', 'Failed to clear taskbar state:', err)
    }
  }

  private getIdleReminderStatus(): {
    minutesRemaining: number
    secondsRemaining: number
    timeString: string
  } | null {
    if (!this.scheduler || this.scheduler.isCheckInDeferred()) return null
    try {
      const status = this.scheduler.getStatus()
      if (!status || !status.nextPromptTime) return null

      const nextEpoch = new Date(status.nextPromptTime).getTime()
      const now = Date.now()
      const diffMs = nextEpoch - now
      const diffSec = Math.max(0, Math.floor(diffMs / 1000))
      const mins = Math.max(1, Math.ceil(diffMs / 60000))

      const timeStr = new Date(nextEpoch).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      })

      return {
        minutesRemaining: mins,
        secondsRemaining: diffSec,
        timeString: timeStr
      }
    } catch (err) {
      logger.debug('taskbar', 'Error resolving idle reminder status:', err)
      return null
    }
  }

  private startIdleMonitor(): void {
    this.scheduleNextIdleCheck()
  }

  private scheduleNextIdleCheck(): void {
    if (this.idleTimerId) {
      clearTimeout(this.idleTimerId)
      this.idleTimerId = null
    }

    // Seconds only matter in the last minute before an idle reminder. During a session, which
    // shows its own timer, there is no idle status to count down
    const isSessionActive = Boolean(this.currentSession?.isActive)
    const idle = isSessionActive ? null : this.getIdleReminderStatus()
    const delayMs = idle && idle.secondsRemaining <= 60 ? 1000 : 10000

    this.idleTimerId = setTimeout(() => {
      if (!this.currentSession || !this.currentSession.isActive) {
        this.applyIdle()
      }
      this.scheduleNextIdleCheck()
    }, delayMs)
  }

  public destroy(): void {
    if (this.idleTimerId) {
      clearTimeout(this.idleTimerId)
      this.idleTimerId = null
    }
    if (this.boundWindow && !this.boundWindow.isDestroyed() && this.boundFocusListener) {
      try {
        this.boundWindow.removeListener('focus', this.boundFocusListener)
      } catch (err) {
        logger.debug('taskbar', 'Failed to remove focus listener on destroy:', err)
      }
    }
    this.boundWindow = null
    this.boundFocusListener = null
  }
}
