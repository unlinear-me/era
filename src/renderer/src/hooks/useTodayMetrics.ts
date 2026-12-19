import { useMemo } from 'react'
import { type Task } from '@shared/types/task'
import { type LogEntry, type DayReviewData, type HeatmapData } from '@shared/types/log'
import { formatMinutes, calculateStreakStats } from '../lib/utils'
import { streakMinutes } from '../lib/dayTruth'
import { focusMinutesOf } from '@shared/logMinutes'

export interface UseTodayMetricsParams {
  todayGoals: Task[]
  logs: LogEntry[]
  todayReview: DayReviewData | null
  persistedLoggedMinutesMap: Record<string, number>
  heatmapData: HeatmapData
  todayDateStr: string
  dailyFocusTargetMinutes: number
}

export interface TodayMetricsResult {
  activeTodayGoals: Task[]
  plannedTodayGoals: Task[]
  todayDoneGoals: Task[]
  productiveToday: number
  goalLoggedMinutesMap: Record<string, number>
  heatmapStats: { currentStreak: number; longestStreak: number }
  streakHint: string
}

export function useTodayMetrics({
  todayGoals,
  logs,
  todayReview,
  persistedLoggedMinutesMap,
  heatmapData,
  todayDateStr,
  dailyFocusTargetMinutes
}: UseTodayMetricsParams): TodayMetricsResult {
  const activeTodayGoals = useMemo(
    () => todayGoals.filter((goal) => goal.status === 'in_progress'),
    [todayGoals]
  )

  const plannedTodayGoals = useMemo(
    () => todayGoals.filter((goal) => goal.status === 'planned'),
    [todayGoals]
  )

  const todayDoneGoals = useMemo(() => todayGoals.filter((g) => g.status === 'done'), [todayGoals])

  const productiveToday = todayReview?.totalProductiveMinutes || 0

  const goalLoggedMinutesMap = useMemo(() => {
    const map: Record<string, number> = { ...persistedLoggedMinutesMap }

    // If persisted map has not loaded or today's logs contain un-persisted minutes,
    // take the maximum of persisted minutes vs local sum of today's logs to prevent double-counting.
    // A check-in for several tasks shares its time between them, as the backend's totals do
    const todayLogsMap: Record<string, number> = {}
    for (const log of logs) {
      const ids =
        log.goalIds && log.goalIds.length > 1 ? log.goalIds : log.goalId ? [log.goalId] : []
      if (ids.length === 0) continue
      const mins = focusMinutesOf(log)
      for (const id of ids) {
        todayLogsMap[id] = (todayLogsMap[id] || 0) + mins / ids.length
      }
    }

    // Shares are rounded once summed, as the backend rounds its totals
    for (const [goalId, sum] of Object.entries(todayLogsMap)) {
      const todayMins = Math.round(sum)
      todayLogsMap[goalId] = todayMins
      if (!map[goalId] || map[goalId] < todayMins) {
        map[goalId] = todayMins
      }
    }

    if (todayReview?.goalBreakdown) {
      for (const item of todayReview.goalBreakdown) {
        if (item.productiveMinutes > (map[item.goalId] || 0)) {
          map[item.goalId] = item.productiveMinutes
        }
      }
    }

    // Ensure carried tasks include their ancestor chain's minutes plus any time logged directly today
    for (const g of todayGoals) {
      if (g.carriedFromGoalId) {
        const ancestorMins = map[g.carriedFromGoalId] || 0
        const directTodayMins = todayLogsMap[g.id] || 0
        const total = ancestorMins + directTodayMins
        if (!map[g.id] || map[g.id] < total) {
          map[g.id] = total
        }
      }
    }
    return map
  }, [logs, todayReview, persistedLoggedMinutesMap, todayGoals])

  const heatmapStats = useMemo(() => {
    return calculateStreakStats(heatmapData, todayDateStr, streakMinutes(dailyFocusTargetMinutes))
  }, [heatmapData, todayDateStr, dailyFocusTargetMinutes])

  const streakHint = useMemo(() => {
    const needed = formatMinutes(streakMinutes(dailyFocusTargetMinutes))
    if (heatmapStats.currentStreak > 0) {
      if (heatmapStats.longestStreak > heatmapStats.currentStreak) {
        return `Longest in the past year: ${heatmapStats.longestStreak} days · needs ${needed} a day`
      }
      return `Longest in the past year · needs ${needed} a day`
    }
    return `Needs ${needed} of focus a day`
  }, [heatmapStats, dailyFocusTargetMinutes])

  return {
    activeTodayGoals,
    plannedTodayGoals,
    todayDoneGoals,
    productiveToday,
    goalLoggedMinutesMap,
    heatmapStats,
    streakHint
  }
}
