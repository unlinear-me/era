import { useEffect, useMemo, useState } from 'react'
import type React from 'react'
import { currentPeriodKey, formatPeriodLabel } from '@shared/horizonPeriod'
import type { Horizon, HorizonGoal } from '@shared/types/horizonGoal'
import { cn } from '@/lib/utils'
import { groupGoalsForLinkPicker } from '../lib/horizonTree'

export interface HorizonLinkPickerProps {
  selectedId?: string
  onSelect: (horizonGoalId: string | null) => void
  onClose?: () => void
}

export function HorizonLinkPicker({
  selectedId,
  onSelect,
  onClose
}: HorizonLinkPickerProps): React.JSX.Element {
  const [goals, setGoals] = useState<HorizonGoal[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    window.api.horizonGoals
      .getAll()
      .then((all) => setGoals(all))
      .catch((err) => console.warn('HorizonLinkPicker: failed to load goals:', err))
      .finally(() => setLoading(false))
  }, [])

  const currentKeys = useMemo<Record<Horizon, string>>(
    () => ({
      week: currentPeriodKey('week'),
      month: currentPeriodKey('month'),
      quarter: currentPeriodKey('quarter'),
      half_year: currentPeriodKey('half_year'),
      year: currentPeriodKey('year'),
      decade: currentPeriodKey('decade'),
      thirty_years: currentPeriodKey('thirty_years'),
      life: 'life'
    }),
    []
  )

  const groups = useMemo(() => groupGoalsForLinkPicker(goals, currentKeys), [goals, currentKeys])

  const choose = (id: string | null): void => {
    onSelect(id)
    onClose?.()
  }

  return (
    <div
      className="max-h-64 space-y-1.5 overflow-y-auto custom-scrollbar rounded-lg border border-border/80 bg-surface p-1.5 shadow-lg"
      onClick={(e) => e.stopPropagation()}
    >
      {selectedId && (
        <button
          type="button"
          onClick={() => choose(null)}
          className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <span>Clear horizon link</span>
        </button>
      )}

      {loading ? (
        <div className="px-2 py-2 text-[12px] text-muted-foreground">Loading goals…</div>
      ) : groups.length === 0 ? (
        <div className="px-2 py-2 text-[12px] text-muted-foreground">
          No horizon goals yet. Add one in the Horizons tab.
        </div>
      ) : (
        groups.map((group) => (
          <div key={group.horizon} className="space-y-0.5">
            <div className="px-2 pt-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {group.label}
            </div>
            {group.goals.map((g) => {
              const isSelected = g.id === selectedId
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => choose(g.id)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors',
                    isSelected
                      ? 'bg-secondary font-semibold text-foreground'
                      : 'text-foreground/85 hover:bg-secondary'
                  )}
                >
                  <span className="min-w-0 truncate">{g.title}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                    {formatPeriodLabel(g.horizon, g.periodKey)}
                  </span>
                </button>
              )
            })}
          </div>
        ))
      )}
    </div>
  )
}
