import React from 'react'
import { type Task, type TaskTier, getTaskTierTitle, hasTaskFallbacks } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { AddTaskCard } from '../AddTaskCard'
import { TaskTierToggle } from './TaskTierToggle'
import { cn, formatDeadlineBadge, formatOverdueBadge, isDeadlineOverdue } from '../../lib/utils'
import { getGroupTheme, getPreferredGroupColor, getLearningStageTheme } from '../../lib/groupTheme'
import { postponedLabel } from '../../lib/dayTruth'
import type { ColumnId } from './types'
import { useGoalsContext } from './GoalsContext'

const DAY_MS = 24 * 60 * 60 * 1000

/** When a deadline turns overdue, as `isDeadlineOverdue` decides it. */
function getOverdueAtMs(deadline: string): number {
  if (deadline.includes('T') && deadline.length > 10) return new Date(deadline).getTime()
  const [year, month, day] = deadline.split('-').map(Number)
  return new Date(year, month - 1, day + 1).getTime()
}
export interface GoalCardProps {
  goal: Task
  col: ColumnId
}

const GoalCardInner: React.FC<GoalCardProps> = ({ goal, col }) => {
  const ctx = useGoalsContext()
  if (!ctx) {
    throw new Error('GoalCard must be rendered within a GoalsContextProvider')
  }

  const isEditing = ctx.editingId === goal.id
  const isSelected = ctx.selectedGoalIds.has(goal.id)
  const isFocused = ctx.activeGoalId === goal.id
  const isSelectionMode = ctx.selectedGoalIds.size > 0

  const groupByTag = ctx.groupByTag
  const existingGroups = ctx.existingGroups

  const onPointerDown = ctx.onPointerDownCard
  const onSetActiveGoalId = ctx.setActiveGoalId
  const onToggleSelect = ctx.toggleSelectGoal
  const onSelectOnly = ctx.selectSingle
  const onStartEdit = ctx.startEdit
  const onSaveEdit = ctx.handleSaveEdit
  const onCancelEdit = ctx.cancelEdit
  const onContextMenu = (g: Task, x: number, y: number): void =>
    ctx.setContextMenu({ goal: g, x, y })

  const shouldIgnoreCardClick = ctx.shouldIgnoreCardClick

  const drag = ctx.drag
  const isDragging = Boolean(
    drag?.active &&
    ((drag.type === 'card' && drag.payload.id === goal.id) ||
      (drag.type === 'multi' && (drag.payload.sourceGoalIds?.includes(goal.id) ?? false)))
  )

  const hoverTarget = ctx.hoverTarget
  const dragActive = Boolean(drag?.active)
  const dragPayloadId = drag?.payload.id
  const dragSourceGoalIds = drag?.payload.sourceGoalIds

  const dropPosition =
    hoverTarget?.type === 'card' &&
    hoverTarget.targetGoalId === goal.id &&
    dragActive &&
    dragPayloadId !== goal.id &&
    !dragSourceGoalIds?.includes(goal.id)
      ? hoverTarget.position
      : null
  const isHoverTargetCard = Boolean(dropPosition)
  const todayDateStr = localDateStr(new Date())
  // If user carries an overdue task forward to today, the red status clears immediately
  const isCarriedToToday = Boolean(
    goal.carriedFromDate &&
    goal.date === todayDateStr &&
    goal.deadline &&
    goal.deadline.slice(0, 10) <= goal.carriedFromDate
  )
  const isOverdue = !isCarriedToToday && isDeadlineOverdue(goal.deadline, goal.status === 'done')
  const postponed = postponedLabel(goal, todayDateStr)
  const isOverduePlanned = isOverdue && (col === 'planned' || goal.status === 'planned')
  const recallKind = goal.recallTaskKind
  const theme = recallKind
    ? getLearningStageTheme(recallKind === 'fix' ? 1 : recallKind === 'recall' ? 2 : 3)
    : goal.groupTag
      ? getGroupTheme(goal.groupColor || getPreferredGroupColor(goal.groupTag))
      : null

  // Re-render once the deadline passes: at its time, or at midnight after a date-only deadline
  const [deadlineTick, setDeadlineTick] = React.useState(0)
  React.useEffect(() => {
    if (!goal.deadline || goal.status === 'done') return
    const overdueAtMs = getOverdueAtMs(goal.deadline)
    const diff = overdueAtMs - Date.now()
    if (isNaN(diff) || diff <= 0) return
    // Waits at most a day at a time, so a far deadline neither overflows setTimeout nor is missed
    const timer = setTimeout(() => setDeadlineTick((t) => t + 1), Math.min(diff + 50, DAY_MS))
    return () => clearTimeout(timer)
  }, [goal.deadline, goal.status, deadlineTick])

  if (isEditing) {
    return (
      <div key={goal.id} className="animate-in fade-in duration-150">
        <AddTaskCard
          key={goal.id}
          mode="edit"
          isExpanded={true}
          existingGroups={existingGroups}
          initialData={{
            title: goal.title,
            note: goal.note,
            deadline: goal.deadline,
            groupTag: goal.groupTag,
            groupColor: goal.groupColor,
            goalType:
              goal.groupTag?.trim().toLowerCase() === 'learning' || goal.goalType === 'learning'
                ? 'learning'
                : 'work',
            badVersion: goal.badVersion,
            worstVersion: goal.worstVersion,
            activeTier: goal.activeTier
          }}
          submitLabel="Save"
          onAdd={(data) => onSaveEdit(goal, data)}
          onCancel={onCancelEdit}
        />
      </div>
    )
  }

  return (
    <div
      key={goal.id}
      data-task-card="true"
      data-goal-card="true"
      data-goal-id={goal.id}
      data-column={col}
      data-group-tag={goal.groupTag || ''}
      data-group-color={goal.groupColor || ''}
      tabIndex={0}
      role="article"
      aria-label={`Task: ${goal.title}`}
      onFocus={() => {
        onSetActiveGoalId(goal.id)
      }}
      onPointerDown={(e) => {
        onSetActiveGoalId(goal.id)
        onPointerDown(e, goal, col)
      }}
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => {
        onSetActiveGoalId(goal.id)
        if (shouldIgnoreCardClick?.()) {
          e.preventDefault()
          e.stopPropagation()
          return
        }
        // After select is showing (after hold, Shift+Click, etc.), user can click anywhere on the task card to toggle!
        if (isSelectionMode) {
          e.stopPropagation()
          onToggleSelect(goal.id, e.shiftKey, true)
          return
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onStartEdit(goal)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!isSelected && isSelectionMode) {
          if (onSelectOnly) {
            onSelectOnly(goal.id)
          } else {
            onToggleSelect(goal.id, false, false)
          }
        }
        const menuWidth = 260
        const menuHeight = 460
        const margin = 8
        const viewportWidth = window.innerWidth || 1024
        const viewportHeight = window.innerHeight || 768
        const x = Math.max(margin, Math.min(e.clientX, viewportWidth - menuWidth - margin))
        const y = Math.max(margin, Math.min(e.clientY, viewportHeight - menuHeight - margin))
        onContextMenu(goal, x, y)
      }}
      title={
        isSelectionMode
          ? isSelected
            ? 'Click anywhere to deselect · Drag to move'
            : 'Click anywhere to select · Shift+Click for range · Drag to move'
          : 'Click to highlight · 1/2/3 to move column · Alt+↑/↓ to reorder · e to edit · Del to delete'
      }
      className={cn(
        'group relative rounded-lg border px-3 py-2.5 select-none touch-none transition-[border-color,box-shadow,background-color,opacity] duration-150 shadow-apple-subtle dark:shadow-none',
        isSelectionMode ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
        isSelected
          ? 'border-ring bg-accent/5 ring-1 ring-ring'
          : isSelectionMode
            ? 'border-border bg-card hover:border-primary/60'
            : 'border-transparent bg-card hover:border-input dark:bg-secondary',
        isFocused && !isSelected && 'border-ring ring-1 ring-ring',
        isFocused && isSelected && 'border-ring bg-accent/10 ring-2 ring-ring',
        isDragging && 'opacity-25 pointer-events-none',
        isHoverTargetCard && 'ring-1 ring-sky-500/70 border-sky-500/70'
      )}
    >
      {/* Drop Insertion Bar (Before) */}
      {isHoverTargetCard && dropPosition === 'before' && (
        <div className="absolute -top-1.5 left-1 right-1 h-1 rounded-full bg-sky-500 z-30 pointer-events-none flex items-center justify-between animate-in fade-in duration-75">
          <div className="h-2.5 w-2.5 rounded-full bg-sky-500 -ml-0.5 shadow-sm" />
          <div className="h-2.5 w-2.5 rounded-full bg-sky-500 -mr-0.5 shadow-sm" />
        </div>
      )}

      {/* Drop Insertion Bar (After) */}
      {isHoverTargetCard && dropPosition === 'after' && (
        <div className="absolute -bottom-1.5 left-1 right-1 h-1 rounded-full bg-sky-500 z-30 pointer-events-none flex items-center justify-between animate-in fade-in duration-75">
          <div className="h-2.5 w-2.5 rounded-full bg-sky-500 -ml-0.5 shadow-sm" />
          <div className="h-2.5 w-2.5 rounded-full bg-sky-500 -mr-0.5 shadow-sm" />
        </div>
      )}
      <div className="flex items-start gap-2.5">
        {/* Multi-select Checkbox & Grip Handle */}
        <div className="relative mt-px flex h-4.5 w-4 shrink-0 items-center justify-center">
          {/* Multi-select Checkbox: visible when selected, active, or on card hover */}
          <button
            type="button"
            role="checkbox"
            aria-checked={isSelected}
            aria-label={
              isSelected ? `Deselect task "${goal.title}"` : `Select task "${goal.title}"`
            }
            onClick={(e) => {
              e.stopPropagation()
              onToggleSelect(goal.id, e.shiftKey, true)
            }}
            onPointerDown={(e) => e.stopPropagation()}
            // Focusing the card shows its keys, which would move the checkbox away from the click
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              'absolute inset-0 m-auto h-4 w-4 rounded-[5px] border flex items-center justify-center transition-opacity',
              isSelected
                ? 'bg-primary border-primary text-primary-foreground opacity-100'
                : isSelectionMode
                  ? 'border-muted-foreground/50 bg-card opacity-60 hover:opacity-100 hover:border-primary/80 hover:bg-primary/10'
                  : 'border-muted-foreground/50 bg-card opacity-0 group-hover:opacity-100 hover:border-primary/80 hover:bg-primary/10 focus-visible:opacity-100'
            )}
            title={isSelected ? 'Deselect task' : 'Select task (Shift+click for range)'}
          >
            {isSelected && (
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </button>

          <div
            className={cn(
              'pointer-events-none text-muted-foreground/60 transition-opacity group-hover:opacity-0',
              (isSelected || isSelectionMode) && 'opacity-0'
            )}
            aria-hidden="true"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
              <circle cx="3" cy="2.5" r="1" />
              <circle cx="7" cy="2.5" r="1" />
              <circle cx="3" cy="5" r="1" />
              <circle cx="7" cy="5" r="1" />
              <circle cx="3" cy="7.5" r="1" />
              <circle cx="7" cy="7.5" r="1" />
            </svg>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1.5">
            <div
              className={cn(
                'text-[14px] font-medium leading-snug break-words flex-1',
                goal.status === 'done' ? 'text-muted-foreground line-through' : 'text-foreground',
                'line-clamp-2 group-hover:line-clamp-none transition-all'
              )}
            >
              {getTaskTierTitle(goal)}
            </div>
          </div>

          {hasTaskFallbacks(goal) && (
            <div className="mt-1.5">
              <TaskTierToggle
                task={goal}
                onChangeTier={(tier: TaskTier) =>
                  void ctx.onUpdateGoal({ ...goal, activeTier: tier })
                }
              />
            </div>
          )}

          {goal.note && (
            <div
              onPointerDown={(e) => {
                onSetActiveGoalId(goal.id)
                e.stopPropagation()
              }}
              className="mt-1 text-[13px] text-muted-foreground line-clamp-2 group-hover:line-clamp-none break-words whitespace-pre-wrap leading-relaxed transition-all select-text cursor-text"
            >
              {goal.note}
            </div>
          )}

          {/* Tags & Metadata Badges */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] empty:hidden">
            {/* Recall / Fix / Lesson / Mission badge */}
            {recallKind && theme && (
              <span
                className="inline-flex items-center gap-1.5 font-medium text-muted-foreground"
                title={
                  recallKind === 'fix'
                    ? 'Fix with MAD'
                    : recallKind === 'lesson'
                      ? 'Next lesson from MAD'
                      : recallKind === 'mission'
                        ? 'Real-world mission'
                        : 'Recall practice'
                }
              >
                <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', theme.dotClass)} />
                <span>
                  {recallKind === 'fix'
                    ? 'Fix'
                    : recallKind === 'lesson'
                      ? 'Lesson'
                      : recallKind === 'mission'
                        ? 'Mission'
                        : 'Recall'}
                </span>
              </span>
            )}

            {/* Initial learning task badge before first recall */}
            {!recallKind &&
              (goal.goalType === 'learning' || goal.groupTag?.toLowerCase() === 'learning') && (
                <span
                  className="inline-flex items-center gap-1.5 text-muted-foreground"
                  title="Learning task: Complete this session to schedule recall practice"
                >
                  <span>Scheduled for recall</span>
                </span>
              )}

            {/* Group Tag badge (only shown in flat list view, hidden when grouped since group header already shows tag name) */}
            {!groupByTag && !recallKind && goal.groupTag && theme && (
              <span
                className={cn('inline-flex items-center gap-1.5', 'text-muted-foreground')}
                title={`Group: ${goal.groupTag}`}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', theme.dotClass)} />
                <span className="truncate max-w-[120px]">{goal.groupTag}</span>
              </span>
            )}

            {postponed && <span className="font-medium text-apple-amber">{postponed}</span>}

            {(goal.deadline || isOverduePlanned) && (
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-medium',
                    isOverdue ? 'text-apple-red font-semibold' : 'text-muted-foreground'
                  )}
                >
                  <svg
                    width="10"
                    height="10"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
                    <line x1="16" x2="16" y1="2" y2="6" />
                    <line x1="8" x2="8" y1="2" y2="6" />
                    <line x1="3" x2="21" y1="10" y2="10" />
                  </svg>
                  {isOverdue
                    ? formatOverdueBadge(goal.deadline || goal.date)
                    : formatDeadlineBadge(goal.deadline || goal.date)}
                </span>
                {isOverduePlanned && ctx.onCarryToToday && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      ctx.onCarryToToday?.(goal)
                    }}
                    className="cursor-pointer rounded text-[12px] font-medium text-foreground underline decoration-border underline-offset-3 transition-colors hover:decoration-foreground"
                    title="Carry overdue task to today"
                  >
                    Carry to today
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Keys that act on the focused card. Not while selecting: cards must stay in place */}
      {isFocused && !isSelectionMode && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 pl-6.5 text-[12px] text-muted-foreground">
          {[
            ['1 2 3', 'move'],
            ['E', 'edit'],
            ['Space', 'select'],
            ['Del', 'delete']
          ].map(([keys, action]) => (
            <span key={keys}>
              <kbd className="font-medium text-foreground">{keys}</kbd> {action}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export const GoalCard = React.memo(GoalCardInner)
