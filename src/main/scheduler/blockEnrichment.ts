import { localDateStr } from '@shared/date'
import { type LogEntry } from '@shared/types/log'

export const DAY_ROLLOVER_MS = 8 * 60 * 60 * 1000
const PROMPT_DWELL_CAP_MS = 2 * 60 * 1000

export function isDifferentDay(t1: number, t2: number): boolean {
  return localDateStr(new Date(t1)) !== localDateStr(new Date(t2))
}

export function isStaleDayRollover(startedAt: number, now: number): boolean {
  return isDifferentDay(startedAt, now) && now - startedAt > DAY_ROLLOVER_MS
}

export interface EnrichBlockContext {
  currentBlockStartedAt: number
  promptTriggeredAt: number
  frequencyMinutes: number
  resetBlockTo: (startedAt: number) => void
}

/**
 * Fills in missing timestamps and duration fields on a log entry using the
 * scheduler's active work block, capping prompt dwell time and overnight sleeps.
 */
export function enrichLogWithCurrentBlock(entry: LogEntry, ctx: EnrichBlockContext): LogEntry {
  const now = Date.now()
  // Cap dwell time: if the prompt was triggered and left open on screen,
  // don't inflate the completed interval by more than 2 minutes of response grace.
  const endedAt =
    ctx.promptTriggeredAt && now > ctx.promptTriggeredAt
      ? Math.min(now, ctx.promptTriggeredAt + PROMPT_DWELL_CAP_MS)
      : now

  let blockStartedAt = ctx.currentBlockStartedAt
  // Safety guard: if block started long ago (e.g. computer sleeping overnight for > 8h without power events),
  // cap the block start rather than wiping duration to 0 across midnight work sessions
  if (isStaleDayRollover(blockStartedAt, endedAt)) {
    blockStartedAt = endedAt - ctx.frequencyMinutes * 60 * 1000
    ctx.resetBlockTo(blockStartedAt)
  }

  const elapsedMs = Math.max(0, endedAt - blockStartedAt)
  const fallbackDuration = Math.max(1, Math.round(elapsedMs / 60000))
  const durationMinutes =
    typeof entry.durationMinutes === 'number' ? entry.durationMinutes : fallbackDuration
  const activityType = entry.activityType || 'productive'
  const productiveMinutes =
    activityType === 'break'
      ? 0
      : typeof entry.productiveMinutes === 'number'
        ? entry.productiveMinutes
        : durationMinutes

  return {
    ...entry,
    timestamp: entry.timestamp || new Date(endedAt).toISOString(),
    startedAt: entry.startedAt || new Date(blockStartedAt).toISOString(),
    endedAt: entry.endedAt || new Date(endedAt).toISOString(),
    durationMinutes,
    productiveMinutes
  }
}
