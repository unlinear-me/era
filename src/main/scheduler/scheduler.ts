import { type BrowserWindow } from 'electron'
import { loadFullScreenDetector } from '../windows/fullScreenDetector'
import { type AppSettings } from '@shared/types/settings'
import { type LogEntry } from '@shared/types/log'
import { type ReminderStatus, type SessionTimerPayload } from '@shared/types/session'
import { type DataManager } from '../db/dataManager'
import { type SettingsRepository } from '../repositories/SettingsRepository'
import { SettingsService } from '../services/SettingsService'
import { logger } from '../platform/logger'
import { wasAsleep } from '../platform/sleepWitness'
import { PowerMonitorWatch } from './powerMonitorWatch'
import { BreakNudgeTracker } from './breakNudges'
import { enrichLogWithCurrentBlock as enrichLog, isStaleDayRollover } from './blockEnrichment'
import { processResumeTransition } from './resumeLogic'
import { SchedulerSessionState } from './sessionState'
import {
  bindPromptDismiss,
  clearPromptSnoozeHandler,
  tryShowSessionEnd,
  tryTriggerScheduledPrompt
} from './promptBridge'

export class ReminderScheduler {
  private intervalId: NodeJS.Timeout | null = null
  private nextPromptTime: number = 0
  private currentBlockStartedAt: number = 0
  /** Time away recorded as breaks since the current block started; its check-in leaves it out. */
  private blockAwayMs: number = 0
  private isPendingPrompt: boolean = false
  /** A session ran out and its check-in waits for a moment it does not interrupt. */
  private isSessionEndPromptDue = false
  private promptTriggeredAt: number = 0
  private gracePeriodMs: number = 30 * 1000 // 30 seconds
  private dismissCleanup: (() => void) | null = null
  private suspendedOrLockedAt: number | null = null
  private resumeTimeout: NodeJS.Timeout | null = null
  private lastTickTime: number = 0
  private snoozeCount: number = 0
  private getMainWindow?: () => BrowserWindow | null
  private settingsService: SettingsService
  private powerWatch: PowerMonitorWatch
  private breakNudges = new BreakNudgeTracker()
  private sessionState = new SchedulerSessionState()
  private onResetSession?: () => void
  private onLogBreak?: (entry: LogEntry, date: string) => Promise<void> | void

  constructor(
    settingsSource: SettingsRepository | DataManager,
    getMainWindow?: () => BrowserWindow | null,
    settingsService?: SettingsService
  ) {
    this.getMainWindow = getMainWindow
    const settingsRepo =
      'settingsRepo' in settingsSource && settingsSource.settingsRepo
        ? settingsSource.settingsRepo
        : (settingsSource as SettingsRepository)
    this.settingsService = settingsService ?? new SettingsService(settingsRepo)

    this.settingsService.addOnSettingsUpdated((newSettings, oldSettings) => {
      const intervalChanged =
        typeof newSettings.sessionDurationMinutes === 'number' &&
        newSettings.sessionDurationMinutes !== oldSettings.sessionDurationMinutes

      if (intervalChanged || !this.nextPromptTime) {
        this.rescheduleNextPrompt()
        this.isPendingPrompt = false
      }

      // Locking or sleep stopped it on purpose
      if (!this.intervalId && !this.suspendedOrLockedAt) {
        this.startTimer()
      }
    })

    this.powerWatch = new PowerMonitorWatch({
      onSuspendOrLock: (event) => this.handleSuspendOrLock(event),
      onResume: () => this.handleResume()
    })
    this.ensureDismissListener()
    this.startTimer()
  }

  public setOnSettingsChanged(fn: (settings: AppSettings) => void): void {
    this.settingsService.setOnSettingsChanged(fn)
  }

  public setOnLogBreak(fn: (entry: LogEntry, date: string) => Promise<void> | void): void {
    this.onLogBreak = fn
  }

  public getSettings(): AppSettings {
    return this.settingsService.getSettings()
  }

  public getSettingsService(): SettingsService {
    return this.settingsService
  }

  public updateFocusSession(payload: SessionTimerPayload): void {
    const now = Date.now()
    const transition = this.sessionState.update(
      payload,
      now,
      this.currentBlockStartedAt,
      this.frequencyMinutes
    )
    this.breakNudges.updateFromSession(payload, transition.isOnBreak, now)
    if (transition.action === 'extend' && transition.nextPromptTime !== undefined) {
      this.promptTriggeredAt = 0
      this.isSessionEndPromptDue = false
      this.nextPromptTime = transition.nextPromptTime
    } else if (transition.action === 'reset') {
      this.promptTriggeredAt = 0
      this.isSessionEndPromptDue = false
      this.startBlock(now)
      this.rescheduleNextPrompt()
    }
  }

  public setSettings(settings: AppSettings, updateTimestamp: boolean = true): void {
    this.settingsService.setSettings(settings, updateTimestamp)
  }

  public patchSettings(
    partial: Partial<AppSettings>,
    updateTimestamp: boolean = true
  ): AppSettings {
    return this.settingsService.patchSettings(partial, updateTimestamp)
  }

  public getStatus(): ReminderStatus {
    const now = Date.now()
    const blockStarted = this.currentBlockStartedAt || now

    const isDayRollover = isStaleDayRollover(blockStarted, now)
    const effectiveBlockStarted = isDayRollover ? now : blockStarted
    const effectiveNextPrompt = isDayRollover
      ? now + this.frequencyMinutes * 60 * 1000
      : this.nextPromptTime || now + this.frequencyMinutes * 60 * 1000
    const effectiveIsPendingPrompt = isDayRollover ? false : this.isPendingPrompt

    return {
      intervalMinutes: this.frequencyMinutes,
      currentBlockStartedAt: new Date(effectiveBlockStarted).toISOString(),
      nextPromptTime: new Date(effectiveNextPrompt).toISOString(),
      isPendingPrompt: effectiveIsPendingPrompt,
      snoozeCount: this.snoozeCount,
      awayMs: isDayRollover ? 0 : this.blockAwayMs
    }
  }

  public enrichLogWithCurrentBlock(entry: LogEntry): LogEntry {
    this.ensureBlockStarted()
    return enrichLog(entry, {
      currentBlockStartedAt: this.currentBlockStartedAt,
      promptTriggeredAt: this.promptTriggeredAt,
      frequencyMinutes: this.frequencyMinutes,
      resetBlockTo: (startedAt) => this.startBlock(startedAt)
    })
  }

  public notifyPromptHidden(): void {
    this.isPendingPrompt = false
    this.isSessionEndPromptDue = false
    this.promptTriggeredAt = 0
  }

  /**
   * Asks about a session whose timer ran out. Like a scheduled check-in it waits while another app
   * is full screen, but a session waiting at zero does not hold it back.
   */
  public promptSessionEnd(): void {
    this.isSessionEndPromptDue = true
    this.tryShowSessionEndPrompt()
  }

  private tryShowSessionEndPrompt(): void {
    if (!this.isSessionEndPromptDue) return
    const result = tryShowSessionEnd(this.resumeTimeout !== null)
    if (result === 'already-open') {
      this.isSessionEndPromptDue = false
    } else if (result === 'shown') {
      this.isSessionEndPromptDue = false
      this.notifyPromptTriggered()
    }
  }

  public setOnResetSession(fn: () => void): void {
    this.onResetSession = fn
  }

  private get frequencyMinutes(): number {
    const mins = this.settingsService.getSettings().sessionDurationMinutes
    return typeof mins === 'number' && mins >= 1 ? mins : 45
  }

  private handleSuspendOrLock(event: 'suspend' | 'lock'): void {
    logger.debug('scheduler', `Power state changed: ${event}, pausing timer`)
    if (!this.suspendedOrLockedAt) {
      this.suspendedOrLockedAt = Date.now()
    }
    if (this.resumeTimeout) {
      clearTimeout(this.resumeTimeout)
      this.resumeTimeout = null
    }
    this.stopTimer()
  }

  private ensureDismissListener(): void {
    if (!this.dismissCleanup) {
      this.dismissCleanup = bindPromptDismiss((minutes) => this.snooze(minutes), this.getMainWindow)
    }
  }

  public startTimer(): void {
    if (this.intervalId) return

    this.ensureBlockStarted()
    if (!this.nextPromptTime) {
      this.rescheduleNextPrompt()
    }
    this.lastTickTime = Date.now()
    this.ensureDismissListener()
    void loadFullScreenDetector()

    this.intervalId = setInterval(() => {
      this.checkTimer()
    }, 15 * 1000)
  }

  public stopTimer(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
    if (this.resumeTimeout) {
      clearTimeout(this.resumeTimeout)
      this.resumeTimeout = null
    }
    if (this.dismissCleanup) {
      this.dismissCleanup()
      this.dismissCleanup = null
    }
    clearPromptSnoozeHandler()
  }

  public destroy(): void {
    this.stopTimer()
    this.powerWatch.destroy()
    if (this.resumeTimeout) {
      clearTimeout(this.resumeTimeout)
      this.resumeTimeout = null
    }
    if (this.dismissCleanup) {
      try {
        this.dismissCleanup()
      } catch (err) {
        logger.warn('scheduler', 'Failed running dismissCleanup:', err)
      }
      this.dismissCleanup = null
    }

    try {
      this.settingsService.destroy()
    } catch (err) {
      logger.warn('scheduler', 'Error tearing down scheduler services:', err)
    }
  }

  private resetTimer(): void {
    this.rescheduleNextPrompt()
    this.isPendingPrompt = false
    logger.debug(
      'scheduler',
      `Timer reset, next prompt at ${new Date(this.nextPromptTime).toLocaleTimeString()}`
    )
  }

  public notifyPromptTriggered(): void {
    this.ensureBlockStarted()
    this.promptTriggeredAt = Date.now()
    this.isPendingPrompt = true
  }

  private ensureBlockStarted(): void {
    if (!this.currentBlockStartedAt || this.currentBlockStartedAt > Date.now()) {
      this.startBlock(Date.now())
    }
  }

  private startBlock(at: number): void {
    this.currentBlockStartedAt = at
    this.blockAwayMs = 0
  }

  /** Starts a new block. The main window ends its sessions itself, others ask for it here. */
  public resetBlockAndTimer(options: { keepSession?: boolean } = {}): void {
    const now = Date.now()
    this.promptTriggeredAt = 0
    this.startBlock(now)
    this.snoozeCount = 0
    this.breakNudges.reset()
    this.resetTimer()
    if (options.keepSession) return
    try {
      this.onResetSession?.()
    } catch (err) {
      logger.error('scheduler', 'Error invoking onResetSession callback:', err)
    }
  }

  public snooze(minutes = 5): void {
    this.promptTriggeredAt = 0
    this.snoozeCount = (this.snoozeCount || 0) + 1
    const snoozeDurationMs = Math.max(1, minutes) * 60 * 1000
    this.nextPromptTime = Date.now() + snoozeDurationMs
    this.isPendingPrompt = false
    logger.info(
      'scheduler',
      `Prompt snoozed for ${minutes} min (snooze count: ${this.snoozeCount}), next prompt at ${new Date(this.nextPromptTime).toLocaleTimeString()}`
    )
  }

  private rescheduleNextPrompt(): void {
    const mins = Math.max(1, this.frequencyMinutes)
    this.nextPromptTime = Date.now() + mins * 60 * 1000
  }

  private checkTimer(): void {
    const now = Date.now()
    const elapsedSinceLastTick = this.lastTickTime ? now - this.lastTickTime : 0
    this.lastTickTime = now

    // Unified heartbeat drift detection threshold (25s): if more than 25 seconds elapsed since a 15-second tick,
    // the system entered sleep, standby, or hibernation without firing an OS powerMonitor event (e.g. Windows Modern Standby)
    // A main thread busy with synchronous work stops the ticks too, but the user was still there
    if (
      elapsedSinceLastTick > 25 * 1000 &&
      !this.suspendedOrLockedAt &&
      wasAsleep(now - elapsedSinceLastTick, now)
    ) {
      logger.info(
        'scheduler',
        `Heartbeat drift detected (${Math.round(elapsedSinceLastTick / 1000)}s elapsed since last tick). Synthesizing resume.`
      )
      this.suspendedOrLockedAt = now - elapsedSinceLastTick
      this.handleResume()
      return
    }

    // Check if calendar day rolled over after prolonged inactivity (> 8h)
    if (this.currentBlockStartedAt && isStaleDayRollover(this.currentBlockStartedAt, now)) {
      this.startBlock(now)
      this.rescheduleNextPrompt()
      this.isPendingPrompt = false
    }

    if (this.resumeTimeout !== null) {
      // Grace period active after resume; resumeTimeout will trigger prompt once grace period expires
      return
    }

    this.tryShowSessionEndPrompt()

    if (now >= this.nextPromptTime) {
      this.tryTriggerPrompt()
    }

    if (!this.suspendedOrLockedAt) {
      this.breakNudges.check(now, this.frequencyMinutes, this.getMainWindow)
    }
  }

  /** A session or break is running, so no check-in is coming up. */
  public isCheckInDeferred(): boolean {
    return this.sessionState.isCheckInDeferred()
  }

  private tryTriggerPrompt(): void {
    const result = tryTriggerScheduledPrompt(
      this.resumeTimeout !== null,
      this.isCheckInDeferred(),
      this.promptTriggeredAt
    )
    if (result.outcome === 'defer') {
      if (result.delayMs) this.nextPromptTime = Date.now() + result.delayMs
      return
    }
    this.promptTriggeredAt = Date.now()
    this.rescheduleNextPrompt()
    this.isPendingPrompt = false
  }

  private handleResume(): void {
    if (this.resumeTimeout) {
      clearTimeout(this.resumeTimeout)
      this.resumeTimeout = null
    }

    const now = Date.now()
    const suspendedAt = this.suspendedOrLockedAt
    this.suspendedOrLockedAt = null

    this.ensureBlockStarted()

    const effects = processResumeTransition({
      now,
      suspendedAt,
      lastTickTime: this.lastTickTime,
      isBreakRecordedBySession: this.sessionState.isBreakRecordedBySession,
      isDeepFocusActive: this.sessionState.isDeepFocusActive,
      isAwaitingSessionEnd: this.sessionState.isAwaitingSessionEnd(),
      onLogBreak: this.onLogBreak
    })

    if (effects.kind === 'away-breaks') {
      this.nextPromptTime += effects.awayDurationMs
      this.blockAwayMs += effects.awayDurationMs
    } else if (effects.kind === 'long-away') {
      if (effects.blockStartedAt !== undefined) this.startBlock(effects.blockStartedAt)
      if (effects.resetBreakNudges) this.breakNudges.reset()
      if (effects.ensureBreakNudgeStarted) this.breakNudges.ensureStarted(now)
      if (effects.reschedulePrompt) this.rescheduleNextPrompt()
    } else if (effects.kind === 'short-away') {
      this.nextPromptTime += effects.awayDurationMs
    }
    if (effects.promptTriggeredReset) this.promptTriggeredAt = 0
    if (effects.pendingPrompt !== undefined) this.isPendingPrompt = effects.pendingPrompt
    if (effects.sessionEndPromptDue) this.isSessionEndPromptDue = true
    this.skipMissedAndRestart(now)
  }

  private skipMissedAndRestart(now: number): void {
    this.breakNudges.skipMissed(now, this.frequencyMinutes)
    this.startTimer()

    // Use grace period for triggering prompt if prompt was pending or due
    this.resumeTimeout = setTimeout(() => {
      this.resumeTimeout = null
      if (this.isSessionEndPromptDue) {
        this.tryShowSessionEndPrompt()
      } else if (this.isPendingPrompt) {
        logger.info('scheduler', 'Pending prompt on resume, triggering')
        this.tryTriggerPrompt()
      } else if (Date.now() > this.nextPromptTime) {
        this.tryTriggerPrompt()
      }
    }, this.gracePeriodMs)
  }
}
