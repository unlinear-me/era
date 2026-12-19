import { useEffect, useMemo, useState } from 'react'
import type React from 'react'
import { PageHeader, PageShell, EmptyState } from '@/components/DashboardLayout'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { useHorizonGoals } from '../hooks/useHorizonGoals'
import { getParentBreadcrumb } from '../lib/horizonTree'
import { HORIZON_EMPTY_COPY, type HorizonNavigationTarget } from '../types'
import { HorizonSwitcher } from './HorizonSwitcher'
import { PeriodNavigator } from './PeriodNavigator'
import { RolloverBanner } from './RolloverBanner'
import { HorizonGoalForm } from './HorizonGoalForm'
import { HorizonGoalCard } from './HorizonGoalCard'
import { HorizonTrashDrawer } from './HorizonTrashDrawer'

export interface HorizonsTabProps {
  navigationTarget?: HorizonNavigationTarget | null
  onNavigationHandled?: () => void
}

export function HorizonsTab({
  navigationTarget,
  onNavigationHandled
}: HorizonsTabProps): React.JSX.Element {
  const state = useHorizonGoals()
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)

  useEffect(() => {
    if (!navigationTarget) return
    state.navigateTo(navigationTarget.horizon, navigationTarget.periodKey)
    onNavigationHandled?.()
  }, [navigationTarget, state, onNavigationHandled])

  const goalsById = useMemo(() => new Map(state.allGoals.map((g) => [g.id, g])), [state.allGoals])
  const emptyCopy = HORIZON_EMPTY_COPY[state.horizon]

  return (
    <PageShell className="flex max-w-4xl flex-col gap-5 overflow-y-auto custom-scrollbar">
      <PageHeader
        title="Horizons"
        action={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setTrashOpen(true)}
              className="gap-1.5"
            >
              <Icon name="trash" size={14} />
              Trash{state.deletedGoals.length > 0 ? ` (${state.deletedGoals.length})` : ''}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setShowAddForm(true)
                setEditingId(null)
              }}
              className="gap-1.5"
            >
              <Icon name="plus" size={14} strokeWidth={2.2} />
              New goal
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <HorizonSwitcher
          active={state.horizon}
          onChange={(next) => {
            state.selectHorizon(next)
            setShowAddForm(false)
            setEditingId(null)
          }}
        />
        <PeriodNavigator
          horizon={state.horizon}
          periodKey={state.periodKey}
          onShift={state.shiftPeriod}
          onJumpCurrent={state.jumpToCurrent}
        />
      </div>

      <RolloverBanner
        horizon={state.horizon}
        periodKey={state.periodKey}
        items={state.previousIncomplete}
        onCarry={state.carryGoal}
        onCarryAll={state.carryAllPrevious}
      />

      {showAddForm && (
        <HorizonGoalForm
          horizon={state.horizon}
          periodKey={state.periodKey}
          allGoals={state.allGoals}
          submitLabel="Add goal"
          onSubmit={async (values) => {
            await state.addGoal(values)
            setShowAddForm(false)
          }}
          onCancel={() => setShowAddForm(false)}
        />
      )}

      {state.loading ? (
        <div className="py-12 text-center text-[13px] text-muted-foreground">Loading goals…</div>
      ) : state.goals.length === 0 && !showAddForm ? (
        <EmptyState
          title={emptyCopy.title}
          description={emptyCopy.description}
          onClick={() => setShowAddForm(true)}
          className="cursor-pointer rounded-xl border border-dashed border-border/70 py-10 transition-colors hover:bg-surface/40"
        />
      ) : (
        <div className="space-y-2.5 pb-6">
          {state.goals.map((goal) =>
            editingId === goal.id ? (
              <HorizonGoalForm
                key={goal.id}
                horizon={goal.horizon}
                periodKey={goal.periodKey}
                allGoals={state.allGoals.filter((g) => g.id !== goal.id)}
                initialGoal={goal}
                submitLabel="Save"
                onSubmit={async (values) => {
                  await state.updateGoal({ ...goal, ...values })
                  setEditingId(null)
                }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <HorizonGoalCard
                key={goal.id}
                goal={goal}
                parentBreadcrumb={getParentBreadcrumb(goal, goalsById)}
                onToggleComplete={() => void state.toggleComplete(goal)}
                onEdit={() => {
                  setEditingId(goal.id)
                  setShowAddForm(false)
                }}
                onDelete={() => void state.softDeleteGoal(goal.id)}
                onNavigateParent={(h, pk) => state.navigateTo(h, pk)}
              />
            )
          )}
        </div>
      )}

      <HorizonTrashDrawer
        isOpen={trashOpen}
        items={state.deletedGoals}
        onClose={() => setTrashOpen(false)}
        onRestore={state.restoreGoal}
        onHardDelete={state.hardDeleteGoal}
      />
    </PageShell>
  )
}
