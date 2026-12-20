import { MAX_FOCUS_OVERTIME_SECONDS, type SessionTimerPayload } from '@shared/types/session'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import { logger } from '../platform/logger'
import { wasAsleep } from '../platform/sleepWitness'

const APP_RESTART_GRACE_MS = 5 * 60_000

export interface SessionServiceOptions {
  settingsRepo: SettingsRepository
  onTick?: (payload: SessionTimerPayload) => void
  /** Called with a break that was still running when the app closed. */
  onBreakEnded?: (startMs: number, endMs: number) => void
  tickIntervalMs?: number
}

/** How often the start of time with no task in progress is stored again, with the time now. */
const IDLE_HEARTBEAT_MS = 60_000

/** A longer gap between ticks means the computer slept, even without a suspend event. */
const SLEEP_GAP_MS = 15_000

/**
 * Keeps the session's clock running and stored in the main process. The main window owns the
 * session: only it starts, pauses and changes one. This class adds what the window cannot know,
 * such as time spent asleep.
 */
export class SessionService {
  private settingsRepo: SettingsRepository
  private onTick?: (payload: SessionTimerPayload) => void
  private onBreakEnded?: (startMs: number, endMs: number) => void
  private tickIntervalMs: number
  private tickerTimer: NodeJS.Timeout | null = null
  private idleTimer: NodeJS.Timeout | null = null
  /** Set at a clean quit, once the time without a task was logged: nothing stores it again. */
  private idleLogged = false
  private lastTickAt = 0
  private revision = 0
  private stoppedRevision = -1

  private active = false
  private paused = false
  private breakMode = false
  private isAfk = false
  private overtime = false
  private totalSeconds = 0
  private secondsRemaining = 0
  private sessionStartEpoch = 0
  private afkBreakStartEpoch = 0
  private pauseStartEpoch = 0
  private pauseClosedMs = 0
  private accumulatedPausedMs = 0
  private roundingCarrySeconds = 0
  private goalId?: string
  private goalTitle?: string
  private sessionNote?: string
  private startedAt?: string
  private suspendedAt: number | null = null
  private emptyInProgressStartEpoch = 0

  constructor(options: SessionServiceOptions) {
    this.settingsRepo = options.settingsRepo
    this.onTick = options.onTick
    this.onBreakEnded = options.onBreakEnded
    this.tickIntervalMs = options.tickIntervalMs ?? 1000

    this.hydrateFromStorage()
  }

  private hydrateFromStorage(): void {
    try {
      // Still stored only when the app did not quit cleanly: the time without a task ended, at the
      // latest, when the app was last running
      const idle = this.settingsRepo.getIdleSince()
      if (idle) {
        this.onBreakEnded?.(idle.startMs, idle.savedAt)
        this.settingsRepo.setIdleSince(null)
      }

      const persisted = this.settingsRepo.getActiveSession()
      if (persisted?.isActive && persisted.isAfk) {
        // The away break ended, at the latest, when the app was last running
        const start = persisted.afkBreakStartEpoch ?? 0
        if (start > 0) this.onBreakEnded?.(start, persisted.savedAt ?? start)
        this.settingsRepo.setActiveSession(null)
      } else if (persisted && persisted.isActive) {
        this.active = true
        this.paused = Boolean(persisted.isPaused)
        this.totalSeconds = persisted.totalSeconds || 0
        this.goalId = persisted.goalId
        this.goalTitle = persisted.goalTitle
        this.sessionNote = persisted.sessionNote
        this.startedAt = persisted.startedAt
        this.accumulatedPausedMs = persisted.accumulatedPausedMs || 0
        this.roundingCarrySeconds = persisted.roundingCarrySeconds || 0
        this.pauseStartEpoch = persisted.pauseStartEpoch || 0
        this.pauseClosedMs = persisted.pauseClosedMs || 0

        if (persisted.startedAt) {
          this.sessionStartEpoch = new Date(persisted.startedAt).getTime()
        } else {
          this.sessionStartEpoch =
            Date.now() - ((persisted.totalSeconds || 0) - (persisted.secondsRemaining || 0)) * 1000
        }

        // Time while the app was closed is not focus time
        const closedMs = persisted.savedAt ? Math.max(0, Date.now() - persisted.savedAt) : 0
        if (this.paused) {
          this.pauseClosedMs += closedMs
        } else if (closedMs >= APP_RESTART_GRACE_MS) {
          this.paused = true
          this.pauseStartEpoch = persisted.savedAt!
          this.pauseClosedMs = closedMs
        } else {
          this.accumulatedPausedMs += closedMs
        }

        this.computeTick()
        if (this.active && !this.paused) {
          this.startTicker()
        }
      }
    } catch (err) {
      logger.error('session:service', 'Failed to hydrate active session from storage:', err)
    }
  }

  /** The current session, with any sleep that has not been reported yet already left out. */
  public getState(): SessionTimerPayload {
    this.catchUpOnSleep()
    return this.snapshot()
  }

  private snapshot(): SessionTimerPayload {
    return {
      isActive: this.active,
      isPaused: this.paused,
      isBreak: this.breakMode,
      isAfk: this.isAfk || undefined,
      isOvertime: this.overtime,
      totalSeconds: this.totalSeconds,
      secondsRemaining: this.secondsRemaining,
      goalId: this.goalId,
      goalTitle: this.goalTitle,
      startedAt: this.startedAt,
      sessionNote: this.sessionNote,
      revision: this.revision,
      accumulatedPausedMs: this.accumulatedPausedMs,
      roundingCarrySeconds: this.roundingCarrySeconds || undefined,
      pauseStartEpoch: this.pauseStartEpoch || undefined,
      pauseClosedMs: this.pauseClosedMs || undefined,
      emptyInProgressStartEpoch: this.emptyInProgressStartEpoch || undefined,
      afkBreakStartEpoch: this.afkBreakStartEpoch || undefined
    }
  }

  /** Takes over the session as the main window, its owner, reports it. */
  public updateTimer(payload: SessionTimerPayload): void {
    // A report sent right after a wake must not decide the session before the sleep is counted
    this.catchUpOnSleep()
    const revision = payload.revision ?? 0
    if (payload.isActive && revision <= this.stoppedRevision) return
    this.revision = revision
    if (!payload.isActive) {
      this.clear()
      this.setIdleSince(payload.emptyInProgressStartEpoch || 0)
      return
    }

    this.setIdleSince(0)
    const isSameSession = this.active && this.startedAt === payload.startedAt

    this.active = true
    this.paused = Boolean(payload.isPaused)
    this.breakMode = Boolean(payload.isBreak)
    this.isAfk = Boolean(payload.isAfk)
    this.afkBreakStartEpoch = payload.afkBreakStartEpoch || 0
    this.totalSeconds = payload.totalSeconds
    this.goalId = payload.goalId
    this.goalTitle = payload.goalTitle
    this.sessionNote = payload.sessionNote
    this.startedAt = payload.startedAt
    // Never shrinks within a session: the sender may not know about a sleep yet
    this.accumulatedPausedMs = Math.max(
      payload.accumulatedPausedMs || 0,
      isSameSession ? this.accumulatedPausedMs : 0
    )
    this.roundingCarrySeconds = payload.roundingCarrySeconds || 0
    const pauseStartEpoch = payload.pauseStartEpoch || 0
    // The window does not report it, so it is kept for as long as the same pause goes on
    if (pauseStartEpoch !== this.pauseStartEpoch) this.pauseClosedMs = 0
    this.pauseStartEpoch = pauseStartEpoch

    if (payload.startedAt) {
      this.sessionStartEpoch = new Date(payload.startedAt).getTime()
    } else if (!this.sessionStartEpoch) {
      this.sessionStartEpoch = Date.now() - (payload.totalSeconds - payload.secondsRemaining) * 1000
    }

    this.computeTick()
    if (this.paused && !this.isAfk) {
      // A window that has not heard of a sleep yet counts it as work, and may even have run the
      // timer out over it. The pause total here already leaves every sleep out, so within one
      // session a paused report never has less time left than it shows
      this.secondsRemaining = isSameSession
        ? Math.max(payload.secondsRemaining, this.secondsRemaining)
        : payload.secondsRemaining
      this.overtime = this.secondsRemaining < 0
    }

    if (this.active && !this.paused) {
      this.startTicker()
    } else {
      this.stopTicker()
    }

    this.persist()
  }

  /** Ends the session from here; reports the window sent before hearing of it are dropped. */
  public stop(): void {
    this.stoppedRevision = this.revision
    this.setIdleSince(0)
    this.clear()
  }

  /**
   * The time with no task in progress has been logged, at a clean quit. A report the window sends
   * while closing does not store it again, or the next start would log it twice.
   */
  public endIdle(): void {
    this.setIdleSince(0)
    this.idleLogged = true
  }

  /**
   * All data was deleted: time without a task from before then must not be logged into the new
   * data, so a running stretch restarts now. Returns whether there was one.
   */
  public restartIdle(): boolean {
    if (!this.emptyInProgressStartEpoch) return false
    this.setIdleSince(Date.now())
    return true
  }

  private setIdleSince(startMs: number): void {
    if (this.idleLogged) return
    const changed = startMs !== this.emptyInProgressStartEpoch
    this.emptyInProgressStartEpoch = startMs
    if (!startMs) {
      if (this.idleTimer) clearInterval(this.idleTimer)
      this.idleTimer = null
      if (changed) this.settingsRepo.setIdleSince(null)
      return
    }
    if (changed || !this.idleTimer) this.settingsRepo.setIdleSince(startMs)
    if (!this.idleTimer) {
      this.idleTimer = setInterval(
        () => this.settingsRepo.setIdleSince(this.emptyInProgressStartEpoch),
        IDLE_HEARTBEAT_MS
      )
      this.idleTimer.unref?.()
    }
  }

  private clear(): void {
    this.active = false
    this.paused = false
    this.breakMode = false
    this.isAfk = false
    this.afkBreakStartEpoch = 0
    this.overtime = false
    this.totalSeconds = 0
    this.secondsRemaining = 0
    this.sessionStartEpoch = 0
    this.pauseStartEpoch = 0
    this.pauseClosedMs = 0
    this.accumulatedPausedMs = 0
    this.roundingCarrySeconds = 0
    this.goalId = undefined
    this.goalTitle = undefined
    this.sessionNote = undefined
    this.startedAt = undefined
    this.suspendedAt = null

    this.stopTicker()
    try {
      this.settingsRepo.setActiveSession(null)
    } catch (err) {
      logger.error('session:service', 'Error clearing active session in storage:', err)
    }
  }

  private computeTick(): void {
    if (!this.active) {
      this.secondsRemaining = 0
      this.overtime = false
      return
    }

    if (this.isAfk) {
      const now = Date.now()
      const afkStart = this.afkBreakStartEpoch || this.sessionStartEpoch || now
      const elapsedSec = Math.max(0, Math.floor((now - afkStart) / 1000))
      this.secondsRemaining = elapsedSec
      this.totalSeconds = 0
      this.overtime = false
      this.paused = false
      return
    }

    const now = Date.now()
    const currentPausedMs =
      this.accumulatedPausedMs +
      (this.paused && this.pauseStartEpoch > 0 ? now - this.pauseStartEpoch : 0)

    let elapsedSec = Math.max(
      0,
      Math.floor((now - this.sessionStartEpoch - currentPausedMs) / 1000)
    )
    const maxAllowedElapsed = this.totalSeconds + MAX_FOCUS_OVERTIME_SECONDS
    if (elapsedSec > maxAllowedElapsed) {
      elapsedSec = maxAllowedElapsed
    }
    this.secondsRemaining = this.totalSeconds - elapsedSec
    this.overtime = this.secondsRemaining <= 0
  }

  public handleSuspend(): void {
    if (!this.active) return
    this.suspendedAt = Date.now()
    this.stopTicker()
  }

  public handleResume(): void {
    if (!this.active) return
    const now = Date.now()
    if (this.suspendedAt) {
      // From the moment it was paused, the pause itself already covers the sleep
      const end = this.paused && this.pauseStartEpoch > 0 ? this.pauseStartEpoch : now
      this.accumulatedPausedMs += Math.max(0, end - this.suspendedAt)
      this.suspendedAt = null
    }
    this.computeTick()
    if (!this.paused) {
      this.startTicker()
    }
    this.persist()
    const state = this.snapshot()
    this.onTick?.(state)
  }

  /**
   * After a wake, the window can ask for the session before the resume event or the next tick
   * here has run. Whichever comes first accounts for the sleep.
   */
  private catchUpOnSleep(): void {
    if (!this.active) return
    const now = Date.now()
    if (this.suspendedAt !== null) {
      // Something is running again, so the computer is awake even if no resume event came
      if (now - this.suspendedAt > SLEEP_GAP_MS) this.handleResume()
      return
    }
    if (!this.tickerTimer) return
    const gap = now - this.lastTickAt
    if (gap <= SLEEP_GAP_MS) return
    // A main thread busy with synchronous work stops the ticks too; that time was worked
    if (!wasAsleep(this.lastTickAt, now)) {
      logger.info('session:service', `Main process was busy for ${Math.round(gap / 1000)}s`)
      this.lastTickAt = now
      return
    }
    this.lastTickAt = now
    this.accumulatedPausedMs += gap
    this.computeTick()
    this.persist()
  }

  private startTicker(): void {
    if (this.tickerTimer) return
    this.lastTickAt = Date.now()
    this.tickerTimer = setInterval(() => {
      this.catchUpOnSleep()
      this.lastTickAt = Date.now()
      this.computeTick()
      // Throttled by the repository: keeps a hard kill from counting the last minute as closed
      this.persist()
      const state = this.snapshot()
      this.onTick?.(state)
    }, this.tickIntervalMs)
  }

  private stopTicker(): void {
    if (this.tickerTimer) {
      clearInterval(this.tickerTimer)
      this.tickerTimer = null
    }
  }

  private persist(): void {
    try {
      this.settingsRepo.setActiveSession(this.active ? this.snapshot() : null)
    } catch (err) {
      logger.error('session:service', 'Error persisting active session:', err)
    }
  }

  public destroy(): void {
    this.stopTicker()
    if (this.idleTimer) clearInterval(this.idleTimer)
    this.idleTimer = null
  }
}
