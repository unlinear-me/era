import { useState } from 'react'
import type React from 'react'
import { HORIZON_LABELS, type Horizon, type HorizonGoalWithRollup } from '@shared/types/horizonGoal'
import { type Task } from '@shared/types/task'
import { cn, formatMinutes } from '@/lib/utils'
import { Icon } from '@/components/ui/icon'

export interface HorizonGoalCardProps {
  goal: HorizonGoalWithRollup
  parentBreadcrumb: { id: string; title: string; horizon: Horizon; periodKey: string } | null
  onToggleComplete: () => void
  onEdit: () => void
  onDelete: () => void
  onBreakDown?: () => void
  onLabelConditioning?: () => void
  onNavigateParent: (horizon: Horizon, periodKey: string) => void
}

export function HorizonGoalCard({
  goal,
  parentBreadcrumb,
  onToggleComplete,
  onEdit,
  onDelete,
  onBreakDown,
  onLabelConditioning,
  onNavigateParent
}: HorizonGoalCardProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [linkedTasks, setLinkedTasks] = useState<Task[] | null>(null)
  const isDone = goal.status === 'done'
  const { rollup } = goal

  const handleToggleExpand = async (): Promise<void> => {
    const next = !expanded
    setExpanded(next)
    if (next && linkedTasks === null) {
      try {
        const tasks = await window.api.horizonGoals.getLinkedTasks(goal.id)
        setLinkedTasks(tasks)
      } catch (err) {
        console.warn('Failed to load linked tasks:', err)
        setLinkedTasks([])
      }
    }
  }

  return (
    <div
      className={cn(
        'group rounded-xl border border-border/60 bg-surface/50 p-4 transition-colors hover:border-border',
        isDone && 'opacity-75'
      )}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={isDone ? `Reopen ${goal.title}` : `Complete ${goal.title}`}
          className={cn(
            'mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors',
            isDone
              ? 'border-apple-green bg-apple-green text-white'
              : goal.status === 'in_progress'
                ? 'border-apple-green text-transparent hover:bg-apple-green/15'
                : 'border-muted-foreground/50 text-transparent hover:border-foreground'
          )}
        >
          <Icon name="check" size={12} strokeWidth={2.6} />
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={cn(
                'text-[14px] font-semibold tracking-[-0.01em] text-foreground',
                isDone && 'line-through text-muted-foreground'
              )}
            >
              {goal.title}
            </h3>

            <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              {onBreakDown && !isDone && (
                <button
                  type="button"
                  onClick={onBreakDown}
                  aria-label={`Break down ${goal.title}`}
                  title="Break down to the next smaller step"
                  className="cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  Break down
                </button>
              )}
              {onLabelConditioning && (
                <button
                  type="button"
                  onClick={onLabelConditioning}
                  aria-label={`Label conditioning for ${goal.title}`}
                  title="Label conditioning or hesitation around this goal"
                  className="cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Icon name="tag" size={13} />
                </button>
              )}
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit ${goal.title}`}
                className="cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <Icon name="edit" size={13} />
              </button>
              <button
                type="button"
                onClick={onDelete}
                aria-label={`Delete ${goal.title}`}
                className="cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-apple-red/10 hover:text-apple-red"
              >
                <Icon name="trash" size={13} />
              </button>
            </div>
          </div>

          {goal.note && (
            <p className="text-[13px] leading-relaxed text-muted-foreground">{goal.note}</p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[12px] text-muted-foreground">
            {goal.status === 'in_progress' && (
              <span className="rounded-md bg-apple-green/15 px-1.5 py-0.5 font-medium text-apple-green">
                In progress
              </span>
            )}

            {parentBreadcrumb && (
              <button
                type="button"
                onClick={() =>
                  onNavigateParent(parentBreadcrumb.horizon, parentBreadcrumb.periodKey)
                }
                className="cursor-pointer rounded-md bg-secondary/80 px-2 py-0.5 text-foreground/80 transition-colors hover:bg-secondary hover:text-foreground"
              >
                ↑ {HORIZON_LABELS[parentBreadcrumb.horizon]}: {parentBreadcrumb.title}
              </button>
            )}

            {rollup.directChildrenTotal > 0 && (
              <span className="tabular-nums">
                {rollup.directChildrenDone}/{rollup.directChildrenTotal} sub-goals
              </span>
            )}

            {rollup.linkedTasksTotal > 0 && (
              <button
                type="button"
                onClick={() => void handleToggleExpand()}
                className="cursor-pointer tabular-nums hover:text-foreground"
              >
                {rollup.linkedTasksDone}/{rollup.linkedTasksTotal} tasks {expanded ? '▾' : '▸'}
              </button>
            )}

            {rollup.loggedMinutes > 0 && (
              <span className="font-medium text-foreground tabular-nums">
                {formatMinutes(rollup.loggedMinutes)} logged
              </span>
            )}
          </div>

          {expanded && (
            <div className="mt-2 space-y-1 rounded-lg border border-border/50 bg-background/60 p-2.5">
              {linkedTasks === null ? (
                <div className="text-[12px] text-muted-foreground">Loading linked tasks…</div>
              ) : linkedTasks.length === 0 ? (
                <div className="text-[12px] text-muted-foreground">No directly linked tasks.</div>
              ) : (
                linkedTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span
                      className={cn(
                        'truncate',
                        task.status === 'done'
                          ? 'line-through text-muted-foreground'
                          : 'text-foreground'
                      )}
                    >
                      {task.title}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{task.date}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
