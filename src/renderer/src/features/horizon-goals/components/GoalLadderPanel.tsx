import type React from 'react'
import { HORIZON_LABELS, type Horizon, type HorizonGoal } from '@shared/types/horizonGoal'
import { cn } from '@/lib/utils'
import { HORIZON_DISPLAY_ORDER } from '../types'

export interface GoalLadderPanelProps {
  activeHorizon: Horizon
  allGoals: HorizonGoal[]
  onSelectHorizon: (horizon: Horizon) => void
  onOpenToday?: () => void
}

/**
 * Full 10-step decomposition ladder (Dreamer antidote):
 * Life -> 30 Years -> 10 Years -> 1 Year -> 6 Months -> 3 Months -> 1 Month -> 1 Week -> Today -> Next Hour.
 * Keeps long-term goals grounded in the smallest next concrete action.
 */
export function GoalLadderPanel({
  activeHorizon,
  allGoals,
  onSelectHorizon,
  onOpenToday
}: GoalLadderPanelProps): React.JSX.Element {
  const counts = new Map<Horizon, number>()
  for (const g of allGoals) {
    if (!g.deletedAt && g.status !== 'done') {
      counts.set(g.horizon, (counts.get(g.horizon) ?? 0) + 1)
    }
  }

  return (
    <section
      aria-label="Goal decomposition ladder"
      className="rounded-xl border border-border/60 bg-surface/40 px-4 py-3"
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">
          Goal ladder — work for victory, not the daydream
        </span>
        <span className="text-[11.5px] text-muted-foreground">
          Divide huge goals down to today and the next hour.
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1 text-[11.5px]">
        {HORIZON_DISPLAY_ORDER.map((h) => {
          const isActive = h === activeHorizon
          const count = counts.get(h) ?? 0
          return (
            <div key={h} className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectHorizon(h)}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'cursor-pointer rounded-md px-2 py-1 font-medium transition-colors',
                  isActive
                    ? 'bg-foreground text-background'
                    : count > 0
                      ? 'bg-secondary text-foreground hover:bg-secondary/80'
                      : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                )}
              >
                {HORIZON_LABELS[h]}
                {count > 0 && (
                  <span
                    className={cn(
                      'ml-1 tabular-nums',
                      isActive ? 'opacity-80' : 'text-muted-foreground'
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
              <span className="text-muted-foreground/50" aria-hidden="true">
                →
              </span>
            </div>
          )
        })}
        <button
          type="button"
          onClick={onOpenToday}
          disabled={!onOpenToday}
          className={cn(
            'rounded-md border border-border/70 bg-card px-2 py-1 font-medium text-foreground transition-colors',
            onOpenToday ? 'cursor-pointer hover:bg-secondary' : 'cursor-default opacity-80'
          )}
        >
          Today
        </button>
        <span className="text-muted-foreground/50" aria-hidden="true">
          →
        </span>
        <button
          type="button"
          onClick={onOpenToday}
          disabled={!onOpenToday}
          className={cn(
            'rounded-md border border-apple-green/35 bg-apple-green/10 px-2 py-1 font-medium text-apple-green transition-colors',
            onOpenToday ? 'cursor-pointer hover:bg-apple-green/15' : 'cursor-default'
          )}
        >
          1 Hour
        </button>
      </div>
    </section>
  )
}
