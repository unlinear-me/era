import type React from 'react'
import { useMemo, useState } from 'react'
import { type Task } from '@shared/types/task'
import { type DayReviewData } from '@shared/types/log'
import { localDateStr, shiftDate } from '@shared/date'
import { TimelineList } from './TimelineList'
import { EmptyState } from './DashboardLayout'
import { dayVerdict } from '../lib/dayTruth'

interface DayReviewPanelProps {
  review: DayReviewData | null
  today: string
  dailyTargetMinutes: number
  onCarryGoal?: (goal: Task) => Promise<void>
  onCarryAllGoals?: (goals: Task[]) => Promise<void>
  onReopenGoal?: (goal: Task) => Promise<void>
  /** The day's totals, shown under its title. */
  summary?: React.ReactNode
}

export function DayReviewPanel({
  review,
  today,
  dailyTargetMinutes,
  onCarryGoal,
  onCarryAllGoals,
  onReopenGoal,
  summary
}: DayReviewPanelProps): React.JSX.Element {
  const [carryingGoalId, setCarryingGoalId] = useState<string | null>(null)
  const [reopeningGoalId, setReopeningGoalId] = useState<string | null>(null)
  const [isCarryingAll, setIsCarryingAll] = useState(false)
  const logs = review?.logs
  const reviewDate = review?.date

  const effectiveToday = today || localDateStr(new Date())
  const isToday = reviewDate === effectiveToday

  const handleCarry = async (goal: Task): Promise<void> => {
    if (carryingGoalId || isCarryingAll || !onCarryGoal) return
    setCarryingGoalId(goal.id)
    try {
      await onCarryGoal(goal)
    } finally {
      setCarryingGoalId(null)
    }
  }

  const handleReopen = async (goal: Task): Promise<void> => {
    if (reopeningGoalId || !onReopenGoal) return
    setReopeningGoalId(goal.id)
    try {
      await onReopenGoal(goal)
    } finally {
      setReopeningGoalId(null)
    }
  }

  const handleCarryAll = async (goalsToCarry: Task[]): Promise<void> => {
    if (isCarryingAll || carryingGoalId || goalsToCarry.length === 0) return
    setIsCarryingAll(true)
    try {
      if (onCarryAllGoals) {
        await onCarryAllGoals(goalsToCarry)
      } else if (onCarryGoal) {
        for (const goal of goalsToCarry) {
          await onCarryGoal(goal)
        }
      }
    } finally {
      setIsCarryingAll(false)
    }
  }

  const reviewGoals = review?.goals

  const incompleteGoals = useMemo((): Task[] => {
    if (isToday || !reviewGoals) return []
    return reviewGoals.filter((g) => g.status !== 'done' && !g.deletedAt && !g.carriedToDate)
  }, [isToday, reviewGoals])

  const completedGoals = useMemo((): Task[] => {
    if (!reviewGoals) return []
    return reviewGoals.filter((g) => g.status === 'done' && !g.deletedAt)
  }, [reviewGoals])

  const activeTimeSpan = useMemo((): string | null => {
    if (!logs || logs.length === 0) return null
    const timestamps = logs
      .map((l) => {
        const start = l.startedAt
          ? new Date(l.startedAt).getTime()
          : l.durationMinutes
            ? new Date(l.timestamp).getTime() - l.durationMinutes * 60000
            : new Date(l.timestamp).getTime()
        const end = l.endedAt ? new Date(l.endedAt).getTime() : new Date(l.timestamp).getTime()
        return { start, end }
      })
      .filter((t) => !isNaN(t.start) && !isNaN(t.end))

    if (timestamps.length === 0) return null
    let minStart = Infinity
    let maxEnd = -Infinity
    for (const t of timestamps) {
      if (t.start < minStart) minStart = t.start
      if (t.end > maxEnd) maxEnd = t.end
    }

    const startDate = new Date(minStart)
    const endDate = new Date(maxEnd)
    const formatHourMin = (d: Date): string =>
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

    const startDay = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate()
    ).getTime()
    const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime()
    const dayDiff = Math.round((endDay - startDay) / 86400000)
    const suffix = dayDiff > 0 ? ` (+${dayDiff}d)` : ''

    return `${formatHourMin(startDate)} – ${formatHourMin(endDate)}${suffix}`
  }, [logs])

  const isYesterday = useMemo((): boolean => {
    if (!reviewDate) return false
    return reviewDate === shiftDate(effectiveToday, -1)
  }, [reviewDate, effectiveToday])

  const formattedDate = useMemo((): string => {
    if (!reviewDate) return ''
    try {
      const [y, m, d] = reviewDate.split('-').map(Number)
      const dateObj = new Date(y, m - 1, d)
      const currentEffectiveYear = effectiveToday
        ? parseInt(effectiveToday.split('-')[0], 10)
        : new Date().getFullYear()
      const isDiffYear = dateObj.getFullYear() !== currentEffectiveYear
      return dateObj.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: isDiffYear ? 'numeric' : undefined
      })
    } catch (err) {
      console.warn('DayReviewPanel: failed to format review date:', reviewDate, err)
      return reviewDate
    }
  }, [reviewDate, effectiveToday])

  if (!review) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground text-[13px] py-16">
        Loading day review...
      </div>
    )
  }

  const verdict =
    review.logs.length > 0 || review.goals.length > 0
      ? dayVerdict(review, dailyTargetMinutes, isToday)
      : []
  const title = isToday ? 'Today' : isYesterday ? 'Yesterday' : formattedDate
  const subtitle = isToday || isYesterday ? formattedDate : ''

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">{title}</h2>
          {subtitle && <span className="text-[14px] text-muted-foreground">{subtitle}</span>}
        </div>
        {activeTimeSpan && (
          <div className="text-[13px] tabular-nums text-muted-foreground">
            Active {activeTimeSpan}
          </div>
        )}
      </div>
      {summary && <div className="mt-4">{summary}</div>}
      {verdict.length > 0 && (
        <ul aria-label="Day in facts" className="mt-5 space-y-1 text-[14px] text-foreground">
          {verdict.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}

      <div className="mt-6 space-y-6">
        {incompleteGoals.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[13px] font-medium text-foreground">
                  Unfinished {incompleteGoals.length}
                </span>
                <p className="text-[13px] text-muted-foreground">
                  Carry forward tasks left unfinished on this day
                </p>
              </div>
              {incompleteGoals.length > 1 && (onCarryAllGoals || onCarryGoal) && (
                <button
                  type="button"
                  disabled={isCarryingAll || Boolean(carryingGoalId)}
                  onClick={() => handleCarryAll(incompleteGoals)}
                  className="shrink-0 px-2.5 py-1 text-[12px] font-semibold rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-apple-subtle active:scale-95 flex items-center gap-1.5 cursor-pointer"
                >
                  {isCarryingAll ? (
                    <>
                      <div className="h-3 w-3 animate-spin rounded-full border border-white border-t-transparent" />
                      <span>Carrying all...</span>
                    </>
                  ) : (
                    <span>Carry all ({incompleteGoals.length})</span>
                  )}
                </button>
              )}
            </div>
            <div className="-mx-2.5">
              {incompleteGoals.map((goal) => (
                <div
                  key={goal.id}
                  className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg hover:bg-surface text-[14px]"
                >
                  <span className="truncate text-foreground">{goal.title}</span>
                  {onCarryGoal && (
                    <button
                      type="button"
                      disabled={isCarryingAll || Boolean(carryingGoalId)}
                      onClick={() => handleCarry(goal)}
                      className="shrink-0 px-2.5 py-1 text-[13px] font-medium rounded-lg text-foreground hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-apple-subtle active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      {carryingGoalId === goal.id ? (
                        <>
                          <div className="h-3 w-3 animate-spin rounded-full border border-primary-foreground border-t-transparent" />
                          <span>Carrying...</span>
                        </>
                      ) : (
                        <span>Carry to today</span>
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {completedGoals.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-foreground">
                  Completed {completedGoals.length}
                </span>
              </div>
            </div>
            <div className="-mx-2.5">
              {completedGoals.map((goal) => (
                <div
                  key={goal.id}
                  className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg hover:bg-surface text-[14px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-4.5 w-4.5 rounded-full bg-apple-green flex items-center justify-center text-white dark:text-background shrink-0">
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>
                    <span className="truncate text-foreground">{goal.title}</span>
                    {goal.groupTag && (
                      <span className="shrink-0 text-[13px] text-muted-foreground">
                        {goal.groupTag}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    {goal.completedAt && (
                      <span className="text-[12px] tabular-nums text-muted-foreground">
                        {new Date(goal.completedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    )}
                    {onReopenGoal && (
                      <button
                        type="button"
                        disabled={reopeningGoalId === goal.id}
                        onClick={() => handleReopen(goal)}
                        className="px-2.5 py-1 text-[13px] font-medium rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        title="Reopen task and move to today"
                        aria-label={`Reopen task "${goal.title}" and move to today`}
                      >
                        {reopeningGoalId === goal.id ? (
                          <>
                            <div className="h-3 w-3 animate-spin rounded-full border border-foreground border-t-transparent" />
                            <span>Reopening...</span>
                          </>
                        ) : (
                          <>
                            <svg
                              width="11"
                              height="11"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                              <path d="M3 3v5h5" />
                            </svg>
                            <span>Reopen today</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {review.logs.length === 0 && completedGoals.length === 0 ? (
          <EmptyState
            icon={
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                <line x1="16" x2="16" y1="2" y2="6" />
                <line x1="8" x2="8" y1="2" y2="6" />
                <line x1="3" x2="21" y1="10" y2="10" />
              </svg>
            }
            title="No activity recorded for this day"
            description="When focus sessions or breaks are logged, they will appear here on your day timeline."
            className="py-10"
          />
        ) : (
          <div>
            <TimelineList
              logs={review.logs}
              goals={review.goals}
              emptyMessage="No sessions logged."
            />
          </div>
        )}
      </div>
    </div>
  )
}
