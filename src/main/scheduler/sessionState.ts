import { MIN_BREAK_MS } from '@shared/breaks'
import { type SessionTimerPayload } from '@shared/types/session'

export interface SessionBlockTransition {
  isOnBreak: boolean
  action: 'none' | 'extend' | 'reset'
  nextPromptTime?: number
}

/** Tracks active focus/break/pause state reported by the renderer session engine. */
export class SchedulerSessionState {
  public isDeepFocusActive = false
  public isSessionPaused = false
  /** The session is recording the current time as a break itself and logs it when it ends. */
  public isBreakRecordedBySession = false
  public sessionTimerRemaining = 0
  public deepFocusStartedAt: number | null = null

  public update(
    payload: SessionTimerPayload,
    now: number,
    currentBlockStartedAt: number,
    frequencyMinutes: number
  ): SessionBlockTransition {
    this.isSessionPaused = Boolean(payload.isPaused)
    this.isDeepFocusActive = Boolean(payload.isActive && !payload.isPaused && !payload.isBreak)
    this.sessionTimerRemaining =
      typeof payload.secondsRemaining === 'number' ? payload.secondsRemaining : 0

    const isOnBreak = Boolean(
      payload.isAfk || payload.isPaused || (!payload.isActive && payload.emptyInProgressStartEpoch)
    )
    this.isBreakRecordedBySession = isOnBreak

    if (!this.deepFocusStartedAt && payload.isActive) {
      if (payload.startedAt) {
        const sMs = new Date(payload.startedAt).getTime()
        this.deepFocusStartedAt = !isNaN(sMs) && sMs > 0 && sMs <= now ? sMs : now
      } else {
        this.deepFocusStartedAt = now
      }
      return { isOnBreak, action: 'none' }
    }

    if (this.deepFocusStartedAt && !payload.isActive) {
      const grossDuration = Math.max(0, now - this.deepFocusStartedAt)
      const startedAt = this.deepFocusStartedAt
      this.deepFocusStartedAt = null

      if (
        currentBlockStartedAt &&
        currentBlockStartedAt < startedAt &&
        grossDuration < MIN_BREAK_MS
      ) {
        // Nothing is recorded for so short a session, so the block before it simply goes on
        return {
          isOnBreak,
          action: 'extend',
          nextPromptTime: Math.max(
            now + 60 * 1000,
            currentBlockStartedAt + frequencyMinutes * 60 * 1000
          )
        }
      }
      // A check-in covers one stretch of time, which must not reach back into the session
      return { isOnBreak, action: 'reset' }
    }

    return { isOnBreak, action: 'none' }
  }

  /** A session sits paused at zero, waiting for its check-in. */
  public isAwaitingSessionEnd(): boolean {
    return (
      this.deepFocusStartedAt !== null && this.isSessionPaused && this.sessionTimerRemaining <= 0
    )
  }

  /** A session or break is running, so no check-in is coming up. */
  public isCheckInDeferred(): boolean {
    return (
      (this.isDeepFocusActive && this.sessionTimerRemaining > 0) ||
      this.isSessionPaused ||
      this.isBreakRecordedBySession
    )
  }
}
