import type React from 'react'
import { memo, useMemo } from 'react'
import { parseLocalDate } from '@shared/date'
import { cn, formatMinutes } from '../lib/utils'
import { type WeeklyInsightsData } from '../hooks/useWeeklyInsights'
import { EmptyState, SectionHeader } from './DashboardLayout'

interface WeeklyInsightsPanelProps {
  insights: WeeklyInsightsData
}

interface Column {
  key: string
  minutes: number
  axisLabel: string
  tooltip: string
  valueLabel?: string
}

const FIRST_HOUR = 0
const LAST_HOUR = 23

const formatHour = (h: number): string => {
  if (h % 24 === 0) return '12a'
  if (h === 12) return '12p'
  return h < 12 ? `${h}a` : `${h - 12}p`
}

function ColumnChart({
  label,
  columns,
  maxMinutes,
  targetMinutes = 0,
  gapClass
}: {
  label: string
  columns: Column[]
  maxMinutes: number
  targetMinutes?: number
  gapClass: string
}): React.JSX.Element {
  const max = Math.max(maxMinutes, 1)

  return (
    <div role="img" aria-label={`${label}. ${columns.map((c) => c.tooltip).join('; ')}`}>
      <div className="relative h-36 pt-6">
        <div className={cn('relative flex h-full items-end border-b border-border', gapClass)}>
          {targetMinutes > 0 && (
            <div
              className="pointer-events-none absolute inset-x-0 border-t border-dashed border-muted-foreground/60"
              style={{ bottom: `${(targetMinutes / max) * 100}%` }}
            />
          )}
          {columns.map((c) => (
            <div
              key={c.key}
              className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
            >
              {c.minutes > 0 && (
                <div
                  className="relative w-full max-w-9 rounded-t-[4px] bg-apple-green transition-opacity group-hover:opacity-75"
                  style={{ height: `${(c.minutes / max) * 100}%`, minHeight: 3 }}
                >
                  {c.valueLabel && (
                    <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded bg-card px-0.5 text-[12px] tabular-nums text-muted-foreground group-hover:invisible">
                      {c.valueLabel}
                    </span>
                  )}
                </div>
              )}
              <div className="pointer-events-none absolute -top-6 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-[12px] text-foreground shadow-apple-popover group-hover:block">
                {c.tooltip}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className={cn('mt-1.5 flex', gapClass)}>
        {columns.map((c) => (
          <div
            key={c.key}
            className="min-w-0 flex-1 text-center text-[12px] tabular-nums text-muted-foreground"
          >
            <span className="whitespace-nowrap">{c.axisLabel}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ChartTitle({ title, note }: { title: string; note?: string }): React.JSX.Element {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <h3 className="text-[13px] font-medium text-foreground">{title}</h3>
      {note && <span className="text-[12px] text-muted-foreground">{note}</span>}
    </div>
  )
}

function InsightStat({
  label,
  value,
  detail
}: {
  label: string
  value: string
  detail?: string
}): React.JSX.Element {
  return (
    <div className="min-w-0">
      <div className="truncate text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-[20px] font-medium tracking-[-0.025em] tabular-nums text-foreground">
        {value}
      </div>
      {detail && <div className="truncate text-[12px] text-muted-foreground">{detail}</div>}
    </div>
  )
}

export const WeeklyInsightsPanel = memo(function WeeklyInsightsPanel({
  insights
}: WeeklyInsightsPanelProps): React.JSX.Element | null {
  const {
    loading,
    totalFocusMinutes,
    avgDailyFocusMinutes,
    activeDays,
    bestDay,
    bestHours,
    peakHourLabel,
    dailyTargetMinutes,
    targetHitDays,
    targetHitRate,
    dailyBreakdown,
    longestSession
  } = insights

  const bestDayLabel = useMemo(() => {
    if (!bestDay) return ''
    const d = parseLocalDate(bestDay.date)
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  }, [bestDay])

  const dayColumns = useMemo<Column[]>(
    () =>
      dailyBreakdown.map((d) => {
        const weekday = parseLocalDate(d.date).toLocaleDateString(undefined, { weekday: 'short' })
        return {
          key: d.date,
          minutes: d.minutes,
          axisLabel: weekday,
          valueLabel: formatMinutes(d.minutes),
          tooltip: `${weekday}: ${formatMinutes(d.minutes)}, ${d.goalsDone}/${d.goalsTotal} tasks`
        }
      }),
    [dailyBreakdown]
  )

  const hourColumns = useMemo<Column[]>(() => {
    const byHour = new Map(bestHours.map((b) => [b.hour, b.minutes]))
    return Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => {
      const hour = FIRST_HOUR + i
      const minutes = byHour.get(hour) || 0
      return {
        key: String(hour),
        minutes,
        axisLabel: hour % 3 === 0 ? formatHour(hour) : '',
        tooltip: `${formatHour(hour)}–${formatHour(hour + 1)}: ${formatMinutes(minutes)}`
      }
    })
  }, [bestHours])

  if (loading) {
    return <p className="text-[13px] text-muted-foreground">Loading weekly insights…</p>
  }

  if (totalFocusMinutes === 0 && activeDays === 0) {
    return (
      <section aria-label="Last 7 days">
        <SectionHeader title="Last 7 days" />
        <EmptyState
          title="No focus time this week yet"
          description="Complete a focus session to see your daily totals and best hours."
          className="mt-3"
        />
      </section>
    )
  }

  const maxOf = (columns: Column[]): number => columns.reduce((m, c) => Math.max(m, c.minutes), 0)

  return (
    <section aria-label="Last 7 days">
      <SectionHeader
        title="Last 7 days"
        action={
          <span className="text-[13px] text-muted-foreground">{activeDays} of 7 days active</span>
        }
      />

      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <InsightStat label="Total focus" value={formatMinutes(totalFocusMinutes)} />
        <InsightStat label="Daily average" value={formatMinutes(avgDailyFocusMinutes)} />
        <InsightStat
          label="Best day"
          value={bestDay ? formatMinutes(bestDay.minutes) : 'None'}
          detail={bestDayLabel}
        />
        {dailyTargetMinutes > 0 ? (
          <InsightStat
            label="Target reached"
            value={`${targetHitDays} of 7 days`}
            detail={`${targetHitRate}% of days`}
          />
        ) : (
          <InsightStat label="Longest session" value={formatMinutes(longestSession)} />
        )}
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <div>
          <ChartTitle
            title="Focus per day"
            note={
              dailyTargetMinutes > 0
                ? `Dashed line: ${formatMinutes(dailyTargetMinutes)} target`
                : undefined
            }
          />
          <ColumnChart
            label="Focus per day"
            columns={dayColumns}
            maxMinutes={Math.max(maxOf(dayColumns), dailyTargetMinutes)}
            targetMinutes={dailyTargetMinutes}
            gapClass="gap-2"
          />
        </div>
        <div>
          <ChartTitle
            title="Focus by hour"
            note={peakHourLabel ? `Peak: ${peakHourLabel}` : 'Too few days to call a peak'}
          />
          <ColumnChart
            label="Focus by hour"
            columns={hourColumns}
            maxMinutes={maxOf(hourColumns)}
            gapClass="gap-0.5"
          />
        </div>
      </div>
    </section>
  )
})
