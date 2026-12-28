export type ReminderStatus = {
  intervalMinutes: number
  currentBlockStartedAt: string
  nextPromptTime: string
  isPendingPrompt: boolean
  snoozeCount?: number
  /** Time away since the block started, already recorded as breaks. */
  awayMs?: number
}

export type BreakNudgePayload = {
  urgency: number
  breakMinutes: number
  intervalMinutes: number
  title: string
  body: string
  timestamp: number
}

export type SessionQuickActionType =
  'start-afk-break' | 'restart-session' | 'pause' | 'resume' | 'snooze' | 'work-noted'

/** Default snooze duration when postponing a check-in prompt. */
export const DEFAULT_SNOOZE_MINUTES = 5

/** The longest focus session that can be set, here or synced from another device. */
export const MAX_SESSION_MINUTES = 480

/** How long a session keeps counting after its timer ran out. */
export const MAX_FOCUS_OVERTIME_SECONDS = 120 * 60

/** More work than any session can hold: a running session claiming this much is broken. */
export const MAX_SESSION_WORK_MS =
  (MAX_SESSION_MINUTES * 60 + MAX_FOCUS_OVERTIME_SECONDS) * 1000 + 60_000

export type SessionTimerPayload = {
  isActive: boolean
  isPaused: boolean
  isBreak: boolean
  isAfk?: boolean
  isOvertime: boolean
  goalId?: string
  goalTitle?: string
  secondsRemaining: number
  totalSeconds: number
  startedAt?: string
  accumulatedPausedMs?: number
  pauseStartEpoch?: number
  /** How much of the current pause the app was closed for; only the main process sets it. */
  pauseClosedMs?: number
  sessionNote?: string
  emptyInProgressStartEpoch?: number
  afkBreakStartEpoch?: number
  /**
   * Seconds the session's logged minutes are behind (positive) or ahead of (negative) the time
   * worked, from rounding each stretch it logged. The next stretch makes up for it.
   */
  roundingCarrySeconds?: number
  /** The main window's count of its changes to the session. */
  revision?: number
  /** When the stored copy was written; tells how long the app was closed. */
  savedAt?: number
}
