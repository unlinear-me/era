import { memo } from 'react'
import { formatMinutes } from '../lib/utils'

export interface TodayMetricsRowProps {
  productiveToday: number
  todayDoneGoalsCount: number
  todayGoalsCount: number
  sessionCount: number
  currentStreak: number
  streakHint: string
  dailyFocusTargetMinutes: number
}

function Stat({
  label,
  value,
  title
}: {
  label: string
  value: string
  title?: string
}): React.JSX.Element {
  return (
    <div className="min-w-0" title={title}>
      <div className="truncate text-[16px] font-semibold tracking-[-0.015em] tabular-nums text-foreground">
        {value}
      </div>
      <div className="truncate text-[12px] text-muted-foreground">{label}</div>
    </div>
  )
}

/** Progress toward the daily target, with the day's other counts underneath. */
export const TodayMetricsRow = memo(function TodayMetricsRow({
  productiveToday,
  todayDoneGoalsCount,
  todayGoalsCount,
  sessionCount,
  currentStreak,
  streakHint,
  dailyFocusTargetMinutes
}: TodayMetricsRowProps): React.JSX.Element {
  const hasTarget = dailyFocusTargetMinutes > 0
  const pct = hasTarget ? Math.round((productiveToday / dailyFocusTargetMinutes) * 100) : 0
  const barPct = Math.min(100, pct)
  const hint = !hasTarget
    ? 'Set a daily target in Settings'
    : productiveToday >= dailyFocusTargetMinutes
      ? 'Daily target reached'
      : `${formatMinutes(dailyFocusTargetMinutes - productiveToday)} to go`

  return (
    <section aria-label="Daily target" className="shrink-0">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-[30px] font-medium leading-none tracking-[-0.035em] tabular-nums text-foreground">
            {formatMinutes(productiveToday)}
          </span>
          <span className="truncate text-[13px] text-muted-foreground">
            {hasTarget ? `of ${formatMinutes(dailyFocusTargetMinutes)} focused` : 'focused'}
          </span>
        </div>
        {hasTarget && (
          <span className="text-[13px] font-medium tabular-nums text-muted-foreground">{pct}%</span>
        )}
      </div>
      {hasTarget && (
        <div
          role="progressbar"
          aria-label="Daily focus target"
          aria-valuenow={barPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full rounded-full bg-apple-green transition-[width] duration-500 ease-out"
            style={{ width: `${barPct}%` }}
          />
        </div>
      )}
      <p className="mt-2 text-[13px] text-muted-foreground">{hint}</p>

      <div className="mt-5 grid grid-cols-3 gap-3">
        <Stat label="Tasks done" value={`${todayDoneGoalsCount} / ${todayGoalsCount}`} />
        <Stat label="Sessions" value={String(sessionCount)} />
        <Stat
          label="Streak"
          value={`${currentStreak} ${currentStreak === 1 ? 'day' : 'days'}`}
          title={streakHint}
        />
      </div>
    </section>
  )
})
