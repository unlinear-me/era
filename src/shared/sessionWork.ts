import type { LogEntry } from '@shared/types/log'
import type { ReminderStatus, SessionTimerPayload } from '@shared/types/session'

/** Work continued this long after the timer ran out still belongs to the session. */
const MAX_EXTRA_MS = 2 * 60_000

const BLOCK_SLACK_MS = 15 * 60_000
/** A snooze waits five minutes, and the next check-in may stay open for as long again. */
const SNOOZE_MS = 10 * 60_000

/**
 * Whole minutes to log for `workSec` seconds of a session, made up for what earlier stretches of
 * it lost or gained to rounding, and the seconds left over for the next one (always under ±30).
 */
export function roundWorkedMinutes(
  workSec: number,
  carrySec = 0
): { minutes: number; carrySec: number } {
  const total = Math.max(0, workSec + carrySec)
  const minutes = Math.round(total / 60)
  return { minutes, carrySec: total - minutes * 60 }
}

/** Where the time a check-in asks about starts, or null when it was left running for too long. */
export function getCheckInStart(status: ReminderStatus | null, askedMs: number): number | null {
  const startMs = Date.parse(status?.currentBlockStartedAt ?? '')
  if (!status || !(startMs > 0)) return null
  // Time away was recorded as breaks and pushed the check-in back, so the block is not stale
  const maxMs =
    status.intervalMinutes * 60_000 +
    BLOCK_SLACK_MS +
    (status.snoozeCount ?? 0) * SNOOZE_MS +
    Math.max(0, status.awayMs ?? 0)
  return askedMs - startMs > maxMs ? null : startMs
}

/**
 * Where a clock showing how long the session is paused counts from, or 0 when it is not paused.
 * Time the app was closed is left out: nobody is on a break from an app that is not running.
 */
export function getPauseClockStart(session: SessionTimerPayload): number {
  if (!session.isPaused || !session.pauseStartEpoch) return 0
  return session.pauseStartEpoch + (session.pauseClosedMs ?? 0)
}

/** What was worked in a focus session that is paused before its timer ran out, or null. */
export function getPausedSessionWork(
  session: SessionTimerPayload | null | undefined
): { startMs: number; endMs: number; workMs: number } | null {
  if (!session?.isActive || !session.isPaused || session.isBreak || session.isAfk) return null
  if (session.secondsRemaining <= 0) return null
  const endMs = session.pauseStartEpoch || Date.now()
  const startMs = Math.min(Date.parse(session.startedAt ?? '') || endMs, endMs)
  return { startMs, endMs, workMs: (session.totalSeconds - session.secondsRemaining) * 1000 }
}

/** What was worked in a focus session that is still running, up to `answeredMs`, or null. */
export function getRunningSessionWork(
  session: SessionTimerPayload | null | undefined,
  answeredMs: number,
  now: number
): { startMs: number; endMs: number; workMs: number } | null {
  if (!session?.isActive || session.isPaused || session.isBreak || session.isAfk) return null
  const startMs = Date.parse(session.startedAt ?? '')
  if (!(answeredMs > startMs)) return null
  const workedMs = (session.totalSeconds - session.secondsRemaining) * 1000
  return { startMs, endMs: answeredMs, workMs: Math.max(0, workedMs - (now - answeredMs)) }
}

/**
 * What was worked in a focus session whose timer ran out and is waiting to be logged, or null when
 * the session is in any other state. `answeredMs` is when the user stopped working.
 */
export function getFinishedSessionWork(
  session: SessionTimerPayload | null | undefined,
  answeredMs: number
): { startMs: number; endMs: number; workMs: number } | null {
  if (!session?.isActive || !session.isPaused || session.isBreak || session.isAfk) return null
  if (session.secondsRemaining > 0 || session.totalSeconds <= 0) return null
  const startMs = Date.parse(session.startedAt ?? '')
  const ranOutMs = session.pauseStartEpoch ?? 0
  if (!(ranOutMs > startMs)) return null

  const extra = answeredMs - ranOutMs
  const extraMs = extra > 0 && extra <= MAX_EXTRA_MS ? extra : 0
  return { startMs, endMs: ranOutMs + extraMs, workMs: session.totalSeconds * 1000 + extraMs }
}

/**
 * The entry already saved for the same stretch of work, or null. Every stretch a session logs
 * starts where the last one ended, so two focus entries with the same start record the same
 * work, such as when the check-in and the board both log a session that just finished.
 */
export function findSameWork(entry: LogEntry, saved: LogEntry[]): LogEntry | null {
  if (entry.activityType !== 'productive' || !entry.startedAt) return null
  const start = Date.parse(entry.startedAt)
  if (Number.isNaN(start)) return null
  return (
    saved.find(
      (l) =>
        l.id !== entry.id &&
        l.activityType === 'productive' &&
        Date.parse(l.startedAt ?? '') === start
    ) ?? null
  )
}

/** One entry for work that was logged twice, keeping what either copy says about it. */
export function mergeSameWork(saved: LogEntry, incoming: LogEntry): LogEntry {
  // A note is something the user wrote, so the copy that has one describes the work
  const described = incoming.note || !saved.note ? incoming : saved
  const later = Date.parse(incoming.endedAt ?? '') > Date.parse(saved.endedAt ?? '')
  const max = (a?: number, b?: number): number | undefined =>
    a === undefined ? b : b === undefined ? a : Math.max(a, b)
  return {
    ...saved,
    text: described.text,
    note: described.note,
    goalId: described.goalId ?? saved.goalId ?? incoming.goalId,
    goalTitle: described.goalTitle ?? saved.goalTitle ?? incoming.goalTitle,
    ...(described.goalIds
      ? { goalIds: described.goalIds, goalTitles: described.goalTitles }
      : saved.goalIds
        ? { goalIds: saved.goalIds, goalTitles: saved.goalTitles }
        : { goalIds: incoming.goalIds, goalTitles: incoming.goalTitles }),
    endedAt: later ? incoming.endedAt : saved.endedAt,
    timestamp: later ? incoming.timestamp : saved.timestamp,
    durationMinutes: max(saved.durationMinutes, incoming.durationMinutes),
    productiveMinutes: max(saved.productiveMinutes, incoming.productiveMinutes),
    id: saved.id,
    updatedAt: new Date().toISOString()
  }
}
