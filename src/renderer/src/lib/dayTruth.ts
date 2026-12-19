import type { DayReviewData, LogEntry } from '@shared/types/log'
import type { Task } from '@shared/types/task'
import { OFF_TIME_MS } from '@shared/breaks'
import { focusMinutesOf } from '@shared/logMinutes'
import { buildTimelineSegments, getLogTime } from './timelineUtils'
import { formatMinutes } from './utils'

/** Below this many days with focus time, averages are too thin to judge by. */
export const MIN_DAYS_FOR_PATTERN = 3

const DEFAULT_STREAK_MINUTES = 25
const STALE_TASK_DAYS = 3

/** A day counts toward the streak at half the daily target, or 25 minutes without one. */
export function streakMinutes(dailyTargetMinutes: number): number {
  return dailyTargetMinutes > 0 ? Math.ceil(dailyTargetMinutes / 2) : DEFAULT_STREAK_MINUTES
}

/** Minutes between the first and last entry that neither focus nor a break covers. */
export function unrecordedMinutes(logs: LogEntry[]): number {
  const spans = logs.map(getLogTime).sort((a, b) => a.start - b.start)
  let gapMs = 0
  let end = spans[0]?.end ?? 0
  for (const span of spans) {
    const gap = span.start - end
    if (gap > 0 && gap < OFF_TIME_MS) gapMs += gap
    end = Math.max(end, span.end)
  }
  return Math.round(gapMs / 60_000)
}

/** Spreads focus minutes over the clock hours they happened in, leaving breaks out. */
export function focusByHour(logs: LogEntry[]): number[] {
  const hours: number[] = new Array(24).fill(0)
  for (const log of buildTimelineSegments(logs)) {
    if (log.activityType === 'break' || !log.startedAt) continue
    const { start, end } = getLogTime(log)
    const minutes = focusMinutesOf(log)
    const span = end - start
    if (minutes <= 0 || span <= 0) continue
    let cursor = start
    while (cursor < end) {
      const next = new Date(cursor)
      next.setHours(next.getHours() + 1, 0, 0, 0)
      const until = Math.min(end, Math.max(next.getTime(), cursor + 1))
      hours[new Date(cursor).getHours()] += (minutes * (until - cursor)) / span
      cursor = until
    }
  }
  return hours
}

/** How long an open task has been put off, or null when there is nothing to say. */
export function postponedLabel(goal: Task, today: string): string | null {
  if (goal.status === 'done') return null
  const count = goal.postponedCount ?? 0
  if (count > 0) return count === 1 ? 'Postponed once' : `Postponed ${count} times`
  if (goal.status !== 'planned' || goal.deadline) return null
  const days = Math.round((Date.parse(today) - Date.parse(goal.date)) / 86_400_000)
  return days >= STALE_TASK_DAYS ? `Not started for ${days} days` : null
}

/** Plain statements of fact about one day. Never praises, never insults. */
export function dayVerdict(
  review: DayReviewData,
  dailyTargetMinutes: number,
  isToday: boolean
): string[] {
  const focus = review.totalProductiveMinutes
  const focused = `${formatMinutes(focus)} focused${isToday ? ' so far' : ''}`
  const lines: string[] = []

  if (dailyTargetMinutes <= 0) {
    lines.push(`${focused}.`)
  } else {
    const target = formatMinutes(dailyTargetMinutes)
    const diff = focus - dailyTargetMinutes
    if (diff > 0) lines.push(`${focused}, ${formatMinutes(diff)} over the ${target} target.`)
    else if (diff === 0) lines.push(`${focused}. ${target} target reached.`)
    else if (isToday) lines.push(`${focused}. ${formatMinutes(-diff)} left to reach ${target}.`)
    else lines.push(`${focused}. Missed the ${target} target by ${formatMinutes(-diff)}.`)
  }

  const goals = review.goals.filter((g) => !g.deletedAt || g.carriedToDate)
  if (goals.length > 0) {
    const done = goals.filter((g) => g.status === 'done').length
    const carried = goals.filter((g) => g.status !== 'done' && g.carriedToDate).length
    lines.push(
      `${done} of ${goals.length} ${goals.length === 1 ? 'task' : 'tasks'} done` +
        (carried > 0 ? `, ${carried} pushed to a later day.` : '.')
    )
  }

  const unrecorded = unrecordedMinutes(review.logs)
  if (unrecorded >= 5) lines.push(`${formatMinutes(unrecorded)} between sessions has no record.`)
  return lines
}
