const KEEP_LATEST = 3
const KEEP_DAYS = 7
const KEEP_WEEKS = 4
const KEEP_MONTHS = 12

import { localDateStr } from '@shared/date'

// Days, weeks and months are the user's own, in local time
const day = (time: number): string => localDateStr(new Date(time))
const month = (time: number): string => day(time).slice(0, 7)

/** Local weeks since the epoch, starting on Monday (1970-01-01 was a Thursday). */
const week = (time: number): string => {
  const d = new Date(time)
  const localDays = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
  return String(Math.floor((localDays + 3) / 7))
}

/**
 * Picks the backups to delete. Keeps the latest few, plus the newest of each of the most recent
 * days, weeks and months that have a backup. Counting periods that have backups (rather than
 * calendar time) means a device that was off for months does not lose its history.
 */
export function selectExpiredBackups<T extends { time: number }>(backups: T[]): T[] {
  const sorted = [...backups].sort((a, b) => b.time - a.time)
  const keep = new Set<T>(sorted.slice(0, KEEP_LATEST))

  const keepNewestPer = (period: (time: number) => string, count: number): void => {
    const seen = new Set<string>()
    for (const backup of sorted) {
      const key = period(backup.time)
      if (seen.has(key)) continue
      if (seen.size >= count) break
      seen.add(key)
      keep.add(backup)
    }
  }
  keepNewestPer(day, KEEP_DAYS)
  keepNewestPer(week, KEEP_WEEKS)
  keepNewestPer(month, KEEP_MONTHS)

  return sorted.filter((b) => !keep.has(b))
}
