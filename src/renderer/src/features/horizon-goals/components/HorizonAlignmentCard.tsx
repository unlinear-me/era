import { useEffect, useState } from 'react'
import type React from 'react'
import { currentPeriodKey, formatPeriodLabel } from '@shared/horizonPeriod'
import type { HorizonGoalWithRollup } from '@shared/types/horizonGoal'
import { formatMinutes } from '@/lib/utils'

export function HorizonAlignmentCard(): React.JSX.Element | null {
  const [weekGoals, setWeekGoals] = useState<HorizonGoalWithRollup[]>([])
  const [monthGoals, setMonthGoals] = useState<HorizonGoalWithRollup[]>([])

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const [week, month] = await Promise.all([
          window.api.horizonGoals.get('week', currentPeriodKey('week')),
          window.api.horizonGoals.get('month', currentPeriodKey('month'))
        ])
        setWeekGoals(week)
        setMonthGoals(month)
      } catch (err) {
        console.warn('HorizonAlignmentCard: failed to load goals:', err)
      }
    }
    void load()
    const unsub = window.api.events.onDataUpdated(() => {
      void load()
    })
    return () => {
      unsub?.()
    }
  }, [])

  if (weekGoals.length === 0 && monthGoals.length === 0) return null

  const renderSection = (
    label: string,
    goals: HorizonGoalWithRollup[]
  ): React.JSX.Element | null => {
    if (goals.length === 0) return null
    return (
      <div className="space-y-2">
        <div className="text-[12px] font-medium text-muted-foreground">{label}</div>
        <div className="space-y-1.5">
          {goals.map((g) => (
            <div
              key={g.id}
              className="flex items-center justify-between gap-3 rounded-lg bg-surface/60 px-3 py-2 text-[13px]"
            >
              <span className="min-w-0 truncate text-foreground">{g.title}</span>
              <div className="flex shrink-0 items-center gap-3 text-[12px] text-muted-foreground tabular-nums">
                {g.rollup.linkedTasksTotal > 0 && (
                  <span>
                    {g.rollup.linkedTasksDone}/{g.rollup.linkedTasksTotal} tasks
                  </span>
                )}
                <span className="font-medium text-foreground">
                  {formatMinutes(g.rollup.loggedMinutes)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <section aria-label="Horizon alignment" className="space-y-3">
      <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-foreground">
        Horizon alignment
      </h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {renderSection(
          `This week · ${formatPeriodLabel('week', currentPeriodKey('week'))}`,
          weekGoals
        )}
        {renderSection(
          `This month · ${formatPeriodLabel('month', currentPeriodKey('month'))}`,
          monthGoals
        )}
      </div>
    </section>
  )
}
