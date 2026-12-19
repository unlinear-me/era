import type { SessionTimerPayload } from '@shared/types/session'

/** Whether the session's timer ran out and the session is waiting for its check-in. */
export function isFinishedSession(session: SessionTimerPayload | null | undefined): boolean {
  return Boolean(
    session?.isActive && session.isPaused && !session.isBreak && session.secondsRemaining <= 0
  )
}
