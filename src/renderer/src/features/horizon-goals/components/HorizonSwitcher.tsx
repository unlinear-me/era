import type React from 'react'
import { HORIZON_LABELS, type Horizon } from '@shared/types/horizonGoal'
import { cn } from '@/lib/utils'
import { HORIZON_DISPLAY_ORDER } from '../types'

export interface HorizonSwitcherProps {
  active: Horizon
  onChange: (horizon: Horizon) => void
}

export function HorizonSwitcher({ active, onChange }: HorizonSwitcherProps): React.JSX.Element {
  return (
    <div
      role="tablist"
      aria-label="Goal horizon"
      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border/60 bg-surface/60 p-1"
    >
      {HORIZON_DISPLAY_ORDER.map((horizon) => {
        const isActive = horizon === active
        return (
          <button
            key={horizon}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(horizon)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors',
              isActive
                ? 'bg-foreground text-background shadow-xs'
                : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground'
            )}
          >
            {HORIZON_LABELS[horizon]}
          </button>
        )
      })}
    </div>
  )
}
