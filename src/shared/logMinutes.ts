import type { LogEntry } from '@shared/types/log'

/**
 * The focus minutes an entry counts, the same in every view and in the main process's SQL
 * (`ENTRY_MINUTES_SQL`): a break counts none, and an entry with no activity type counts only the
 * minutes it says were productive. Not rounded.
 */
export function focusMinutesOf(
  log: Pick<LogEntry, 'activityType' | 'productiveMinutes' | 'durationMinutes'>
): number {
  if (log.activityType === 'break') return 0
  if (typeof log.productiveMinutes === 'number') return Math.max(0, log.productiveMinutes)
  if (log.activityType === 'productive') return Math.max(0, log.durationMinutes ?? 0)
  return 0
}
