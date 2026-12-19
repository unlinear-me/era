import { MIN_BREAK_MS, splitBreak } from '@shared/breaks'
import { type LogEntry } from '@shared/types/log'
import { isPromptVisible, hidePromptWindow } from '../windows/prompt'
import { logger } from '../platform/logger'

export interface ResumeInput {
  now: number
  suspendedAt: number | null
  lastTickTime: number
  isBreakRecordedBySession: boolean
  isDeepFocusActive: boolean
  isAwaitingSessionEnd: boolean
  onLogBreak?: (entry: LogEntry, date: string) => Promise<void> | void
}

export interface ResumeEffects {
  awayDurationMs: number
  kind: 'away-breaks' | 'long-away' | 'short-away' | 'none'
  promptTriggeredReset: boolean
  pendingPrompt?: boolean
  sessionEndPromptDue?: boolean
  blockStartedAt?: number
  resetBreakNudges: boolean
  ensureBreakNudgeStarted: boolean
  reschedulePrompt: boolean
}

/**
 * Computes away duration on resume/unlock, splits & logs any untracked break time,
 * and returns the block/prompt/nudge state transitions for the scheduler to apply.
 */
export function processResumeTransition(input: ResumeInput): ResumeEffects {
  const { now, suspendedAt, lastTickTime, isBreakRecordedBySession, isDeepFocusActive } = input

  let awayDurationMs = suspendedAt ? Math.max(0, now - suspendedAt) : 0
  // Fallback: check time elapsed since last timer tick if suspendedAt was not captured
  if (!suspendedAt && lastTickTime) {
    const elapsedSinceTick = now - lastTickTime
    if (elapsedSinceTick > 2 * 60 * 1000) {
      awayDurationMs = elapsedSinceTick
    }
  }

  // A running session leaves the time asleep out of its own clock and records it when it ends
  const isBreakRecordedHere = !isBreakRecordedBySession && !isDeepFocusActive
  const awayBreaks = isBreakRecordedHere ? splitBreak(now - awayDurationMs, now) : []
  for (const { date, entry } of awayBreaks) {
    void input.onLogBreak?.(entry, date)
  }

  if (awayBreaks.length > 0) {
    // The work before the break is still asked about; its check-in leaves the recorded break out
    let promptTriggeredReset = false
    let pendingPrompt: boolean | undefined
    if (isPromptVisible()) {
      // Shown again after the grace period, so the time away is not taken for a slow answer
      hidePromptWindow()
      promptTriggeredReset = true
      pendingPrompt = true
    }
    return {
      awayDurationMs,
      kind: 'away-breaks',
      promptTriggeredReset,
      pendingPrompt,
      resetBreakNudges: false,
      ensureBreakNudgeStarted: false,
      reschedulePrompt: false
    }
  }

  if (awayDurationMs > MIN_BREAK_MS) {
    logger.info('scheduler', `Away for ${Math.round(awayDurationMs / 60000)} min`)
    let sessionEndPromptDue: boolean | undefined
    if (isPromptVisible()) {
      hidePromptWindow()
      // The session that ran out is still waiting for its answer
      if (input.isAwaitingSessionEnd) sessionEndPromptDue = true
    }
    // A break the session already records began before the sleep, which belongs to it too,
    // so its long-break reminders keep counting from where they were
    return {
      awayDurationMs,
      kind: 'long-away',
      promptTriggeredReset: true,
      pendingPrompt: false,
      sessionEndPromptDue,
      blockStartedAt: now,
      resetBreakNudges: !isBreakRecordedBySession,
      ensureBreakNudgeStarted: isBreakRecordedBySession,
      reschedulePrompt: true
    }
  }

  return {
    awayDurationMs,
    kind: awayDurationMs > 0 ? 'short-away' : 'none',
    promptTriggeredReset: false,
    resetBreakNudges: false,
    ensureBreakNudgeStarted: false,
    reschedulePrompt: false
  }
}
