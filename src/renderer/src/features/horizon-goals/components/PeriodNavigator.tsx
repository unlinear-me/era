import type React from 'react'
import { currentPeriodKey, formatPeriodLabel } from '@shared/horizonPeriod'
import { HORIZON_LABELS, type Horizon } from '@shared/types/horizonGoal'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'

export interface PeriodNavigatorProps {
  horizon: Horizon
  periodKey: string
  onShift: (delta: number) => void
  onJumpCurrent: () => void
}

export function PeriodNavigator({
  horizon,
  periodKey,
  onShift,
  onJumpCurrent
}: PeriodNavigatorProps): React.JSX.Element | null {
  if (horizon === 'life') return null

  const isCurrent = periodKey === currentPeriodKey(horizon)
  const label = formatPeriodLabel(horizon, periodKey)
  const horizonText = HORIZON_LABELS[horizon].toLowerCase()

  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-surface/50 p-0.5">
        <button
          type="button"
          onClick={() => onShift(-1)}
          aria-label={`Previous ${horizonText}`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Icon name="chevronLeft" size={14} />
        </button>
        <span className="min-w-36 px-2 text-center text-[13px] font-medium text-foreground tabular-nums">
          {label}
        </span>
        <button
          type="button"
          onClick={() => onShift(1)}
          aria-label={`Next ${horizonText}`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Icon name="chevronRight" size={14} />
        </button>
      </div>

      {!isCurrent && (
        <Button type="button" variant="ghost" size="sm" onClick={onJumpCurrent} className="h-8">
          Current {horizonText}
        </Button>
      )}
    </div>
  )
}
