import type React from 'react'
import { type Task, type GoalType } from '@shared/types/task'
import { Button } from '../ui/button'
import { Icon } from '../ui/icon'
import { cn } from '@/lib/utils'
import { EmptyState } from '../DashboardLayout'
import { AddTaskCard } from '../AddTaskCard'
import { GoalsGroupTransferBanner } from './GoalsDragDropManager'
import type { ExistingGroup } from './hooks/useGoalsOrganize'
import { type COLUMNS, type ColumnId, type DragState } from './types'

export interface KanbanColumnProps {
  col: (typeof COLUMNS)[number]
  colShortcut: string
  goalsCount: number
  isHovering: boolean
  isValidTarget: boolean
  registerRef: (el: HTMLElement | null) => void
  onCollapse: (colId: ColumnId) => void
  drag: DragState | null
  hoverColumn: ColumnId | null
  hasSelection: boolean
  showAddForm: boolean
  setShowAddForm: React.Dispatch<React.SetStateAction<boolean>>
  openAddForm: () => void
  shortcutLabel: string
  existingGroups: ExistingGroup[]
  triggerAdd?: number
  onAddDailyGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
  children: React.ReactNode
}

export function KanbanColumn({
  col,
  colShortcut,
  goalsCount,
  isHovering,
  isValidTarget,
  registerRef,
  onCollapse,
  drag,
  hoverColumn,
  hasSelection,
  showAddForm,
  setShowAddForm,
  openAddForm,
  shortcutLabel,
  existingGroups,
  triggerAdd,
  onAddDailyGoal,
  children
}: KanbanColumnProps): React.JSX.Element {
  return (
    <div className="flex-1 min-w-0 flex flex-col transition-all duration-300 ease-in-out">
      <div className="flex min-h-7 items-center justify-between px-1 pb-2">
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-foreground">
            {col.label}
          </span>
          <span className="select-none text-[13px] tabular-nums text-muted-foreground">
            {goalsCount}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {col.id === 'planned' && (
            <Button
              type="button"
              size="sm"
              onClick={openAddForm}
              className="h-7 gap-1.5 px-2.5 text-[13px] [&_svg]:size-3.5"
              title={shortcutLabel ? `New task (${shortcutLabel})` : 'New task'}
            >
              <Icon name="plus" strokeWidth={2.2} />
              New task
            </Button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onCollapse(col.id)
            }}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title={`Collapse ${col.label} (${colShortcut})`}
            aria-label={`Collapse ${col.label}`}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {col.id === 'done' ? <path d="m9 18 6-6-6-6" /> : <path d="m15 18-6-6 6-6" />}
            </svg>
          </button>
        </div>
      </div>

      <section
        ref={registerRef}
        data-column-surface="true"
        data-column={col.id}
        role="region"
        aria-label={`${col.label} column — ${goalsCount} ${goalsCount === 1 ? 'task' : 'tasks'}`}
        className={cn(
          'rounded-xl border border-transparent bg-surface',
          'flex-1 min-h-0 overflow-hidden flex flex-col p-2 transition-colors duration-200',
          isHovering && `bg-secondary ring-2 ${col.hoverRing}`,
          isValidTarget && !isHovering && 'border-dashed border-border'
        )}
      >
        <div
          className={cn(
            'flex-1 overflow-y-auto space-y-3 custom-scrollbar pr-0.5',
            hasSelection ? 'pb-20' : 'pb-2'
          )}
        >
          <GoalsGroupTransferBanner drag={drag} col={col} hoverColumn={hoverColumn} />

          {col.id === 'planned' && showAddForm && (
            <div className="mb-2 animate-in fade-in slide-in-from-top-1 duration-150">
              <AddTaskCard
                isExpanded={true}
                existingGroups={existingGroups}
                onToggleExpand={(expanded) => {
                  if (!expanded) setShowAddForm(false)
                }}
                onCancel={() => setShowAddForm(false)}
                triggerFocus={triggerAdd}
                onAdd={async ({
                  title,
                  note,
                  deadline,
                  groupTag,
                  groupColor,
                  goalType,
                  badVersion,
                  worstVersion
                }) => {
                  await onAddDailyGoal(
                    title,
                    deadline,
                    note,
                    groupTag,
                    groupColor,
                    'planned',
                    goalType,
                    { badVersion, worstVersion }
                  )
                  setShowAddForm(false)
                }}
              />
            </div>
          )}

          {goalsCount === 0 && !(col.id === 'planned' && showAddForm) ? (
            <div className="flex flex-col items-center">
              <EmptyState
                title={
                  col.id === 'planned'
                    ? 'No planned tasks'
                    : col.id === 'in_progress'
                      ? 'Nothing in progress'
                      : 'No completed tasks yet'
                }
                description={
                  col.id === 'planned'
                    ? 'Queue up upcoming tasks to tackle later.'
                    : col.id === 'in_progress'
                      ? 'Active tasks for today will appear here.'
                      : 'Tasks you finish today show up here.'
                }
                onClick={col.id === 'planned' ? openAddForm : undefined}
                className={cn(
                  'min-h-25 py-4',
                  col.id === 'planned' &&
                    'cursor-pointer hover:bg-surface/30 rounded-xl transition-colors'
                )}
              />
            </div>
          ) : (
            children
          )}
        </div>
      </section>
    </div>
  )
}
