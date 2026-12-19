import type React from 'react'
import { formatPeriodLabel, shiftPeriodKey } from '@shared/horizonPeriod'
import type { Horizon, HorizonGoalWithRollup } from '@shared/types/horizonGoal'
import { Button } from '@/components/ui/button'

export interface RolloverBannerProps {
  horizon: Horizon
  periodKey: string
  items: HorizonGoalWithRollup[]
  onCarry: (goalId: string) => Promise<void>
  onCarryAll: () => Promise<void>
}

export function RolloverBanner({
  horizon,
  periodKey,
  items,
  onCarry,
  onCarryAll
}: RolloverBannerProps): React.JSX.Element | null {
  if (horizon === 'life' || items.length === 0) return null

  const prevLabel = formatPeriodLabel(horizon, shiftPeriodKey(horizon, periodKey, -1))

  return (
    <div className="rounded-xl border border-border/70 bg-surface/60 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] text-foreground">
          <span className="font-medium">
            {items.length} unfinished {items.length === 1 ? 'goal' : 'goals'}
          </span>{' '}
          <span className="text-muted-foreground">from {prevLabel}</span>
        </div>
        {items.length > 1 && (
          <Button type="button" size="sm" variant="secondary" onClick={() => void onCarryAll()}>
            Carry all forward
          </Button>
        )}
      </div>

      <div className="space-y-1.5">
        {items.map((goal) => (
          <div
            key={goal.id}
            className="flex items-center justify-between gap-3 rounded-lg bg-background/60 px-3 py-2 text-[13px]"
          >
            <span className="min-w-0 truncate text-foreground">{goal.title}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void onCarry(goal.id)}
              className="h-7 shrink-0 text-[12px]"
            >
              Carry forward
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
