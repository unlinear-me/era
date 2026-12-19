import { useMemo } from 'react'
import { type DayReviewData } from '@shared/types/log'
import { focusSessionStats, formatMinutes } from '../lib/utils'

export interface UseReviewMetricsParams {
  selectedDayDate: string
  todayDateStr: string
  selectedDayReview: DayReviewData | null
  todayReview: DayReviewData | null
  productiveToday: number
}

export interface ReviewMetricsResult {
  reviewSessionCount: number
  reviewProductiveMins: number
  reviewFocusHint: string
  reviewSessionsHint: string
}

export function useReviewMetrics({
  selectedDayDate,
  todayDateStr,
  selectedDayReview,
  todayReview,
  productiveToday
}: UseReviewMetricsParams): ReviewMetricsResult {
  const activeReview =
    selectedDayDate === todayDateStr ? selectedDayReview || todayReview : selectedDayReview

  const reviewLogs = useMemo(() => activeReview?.logs || [], [activeReview])
  const reviewProductiveMins =
    activeReview?.totalProductiveMinutes ?? (selectedDayDate === todayDateStr ? productiveToday : 0)

  const reviewBreakMins = useMemo(() => {
    return reviewLogs
      .filter((log) => log.activityType === 'break')
      .reduce((acc, log) => acc + (log.durationMinutes || 0), 0)
  }, [reviewLogs])

  // Entries without time in them are not sessions, so they count toward neither number
  const sessionStats = useMemo(() => focusSessionStats(reviewLogs), [reviewLogs])

  const reviewFocusHint = useMemo(() => {
    if (reviewBreakMins > 0) {
      return `${formatMinutes(reviewBreakMins)} break time`
    }
    if (reviewProductiveMins > 0) {
      return 'No breaks recorded'
    }
    return 'No focus time logged'
  }, [reviewProductiveMins, reviewBreakMins])

  const reviewSessionsHint = useMemo(() => {
    if (sessionStats.count > 1) {
      return `Avg ~${sessionStats.avg}m · Longest: ${sessionStats.longest}m`
    }
    if (sessionStats.count === 1) {
      return `Duration: ${sessionStats.longest}m`
    }
    return 'No sessions logged'
  }, [sessionStats])

  return {
    reviewSessionCount: sessionStats.count,
    reviewProductiveMins,
    reviewFocusHint,
    reviewSessionsHint
  }
}
