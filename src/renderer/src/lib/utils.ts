import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { DAY_MS, shiftDate, localDateStr } from '@shared/date'
import { type HeatmapBreakdown, type LogEntry } from '@shared/types/log'
import { focusMinutesOf } from '@shared/logMinutes'
import { formatSecondsForTaskbar } from '@shared/taskbar'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function formatMinutes(value?: number): string {
  const minutes = Math.round(value || 0)
  if (minutes <= 0) return '0m'
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

export function formatDurationMs(ms: number): string {
  if (!ms || ms <= 0) return '0m'
  const totalMin = Math.round(ms / 60000)
  if (totalMin < 1) return '<1m'
  return formatMinutes(totalMin)
}

export function formatTime(iso?: string, fallback = '--'): string {
  if (!iso) return fallback
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export const formatSeconds = formatSecondsForTaskbar

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)
}

export function formatTime12h(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':')
  const h = parseInt(hStr, 10)
  const m = parseInt(mStr, 10)
  if (isNaN(h) || isNaN(m)) return timeStr
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  const mm = String(m).padStart(2, '0')
  return `${h12}:${mm} ${period}`
}

export function formatDeadlineBadge(deadline?: string | null): string {
  if (!deadline) return ''
  const hasTime = deadline.includes('T') && deadline.length > 10
  const [datePart, timePart] = deadline.includes('T') ? deadline.split('T') : [deadline, null]
  const [y, m, d] = datePart.split('-').map(Number)
  if (!y || !m || !d) return deadline

  const dateObj = new Date(y, m - 1, d)
  const nowYear = new Date().getFullYear()
  const dayOffset = Math.round((dateObj.getTime() - new Date().setHours(0, 0, 0, 0)) / DAY_MS)
  const relative: Record<number, string> = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' }
  const dateFormatted =
    relative[dayOffset] ??
    dateObj.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: dateObj.getFullYear() !== nowYear ? 'numeric' : undefined
    })

  if (hasTime && timePart) {
    const cleanTime = timePart.slice(0, 5)
    const formattedTime = formatTime12h(cleanTime)
    return `${dateFormatted}, ${formattedTime}`
  }
  return dateFormatted
}

/** Reads as a phrase, for example "Overdue since yesterday" or "Overdue since Nov 23". */
export function formatOverdueBadge(deadline?: string | null): string {
  const since = formatDeadlineBadge(deadline).replace(/^(Yesterday|Today)/, (day) =>
    day.toLowerCase()
  )
  return `Overdue since ${since}`
}

/** Planned for a later day: listed in the Planner, but not part of today. */
export function isScheduledLater(
  goal: { status: string; deadline?: string },
  today: string
): boolean {
  return goal.status === 'planned' && Boolean(goal.deadline) && goal.deadline!.slice(0, 10) > today
}

export function isDeadlineOverdue(deadline?: string | null, isDone?: boolean): boolean {
  if (!deadline || isDone) return false
  if (deadline.includes('T') && deadline.length > 10) {
    const d = new Date(deadline)
    return !isNaN(d.getTime()) && d < new Date()
  }
  return deadline < localDateStr(new Date())
}

interface StreakStats {
  activeDays: number
  currentStreak: number
  longestStreak: number
}

export function calculateStreakStats(
  heatmapData: Record<string, HeatmapBreakdown | { focusMinutes?: number }>,
  todayDateStr: string,
  minMinutes: number
): StreakStats {
  const qualifyingMinutes = (val: { focusMinutes?: number } | undefined): number => {
    const minutes = Number(val?.focusMinutes) || 0
    return minutes >= minMinutes ? minutes : 0
  }

  const dates = Object.keys(heatmapData).filter((d) => qualifyingMinutes(heatmapData[d]) > 0)
  const activeDays = dates.length

  let currentStreak = 0
  let longestStreak = 0

  if (dates.length > 0) {
    const todayKey = todayDateStr
    const yestKey = shiftDate(todayKey, -1)

    let startAnchorKey: string | null = null
    if (qualifyingMinutes(heatmapData[todayKey]) > 0) {
      startAnchorKey = todayKey
    } else if (qualifyingMinutes(heatmapData[yestKey]) > 0) {
      startAnchorKey = yestKey
    }

    if (startAnchorKey) {
      let cursorKey = startAnchorKey
      while (qualifyingMinutes(heatmapData[cursorKey]) > 0) {
        currentStreak++
        cursorKey = shiftDate(cursorKey, -1)
      }
    }

    const sorted = [...dates].sort()
    let tempStreak = 0
    for (let i = 0; i < sorted.length; i++) {
      if (i === 0) {
        tempStreak = 1
      } else if (shiftDate(sorted[i - 1], 1) === sorted[i]) {
        tempStreak++
      } else {
        tempStreak = 1
      }
      if (tempStreak > longestStreak) longestStreak = tempStreak
    }
  }

  return { activeDays, currentStreak, longestStreak }
}

/** Breaks are logged next to focus time but never count as focus sessions. */
export function isFocusLog(log: { activityType?: string }): boolean {
  return log.activityType !== 'break'
}

export function isBreakLog(log: { activityType?: string }): boolean {
  return log.activityType === 'break'
}

/** Focus entries with time in them: how many, their average and the longest, in minutes. */
export function focusSessionStats(logs: LogEntry[]): {
  count: number
  avg: number
  longest: number
} {
  const durations = logs
    .filter(isFocusLog)
    .map(focusMinutesOf)
    .filter((d) => d > 0)
  if (durations.length === 0) return { count: 0, avg: 0, longest: 0 }
  const total = durations.reduce((sum, d) => sum + d, 0)
  return {
    count: durations.length,
    avg: Math.round(total / durations.length),
    longest: Math.max(...durations)
  }
}
