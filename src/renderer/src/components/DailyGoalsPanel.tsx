import type React from 'react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Task, type GoalType, type TaskTier, getTaskTierTitle } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { AddTaskCard } from './AddTaskCard'
import { TaskTierToggle } from './goals/TaskTierToggle'
import { Icon } from './ui/icon'
import { applyTaskEdit, isLearningTask } from '../lib/taskEdit'
import { useToast } from '../lib/useToast'
import { postponedLabel } from '../lib/dayTruth'
import {
  cn,
  formatDeadlineBadge,
  formatMinutes,
  formatOverdueBadge,
  isDeadlineOverdue,
  isMacPlatform
} from '../lib/utils'
import { getGroupTheme, getLearningStageTheme, getPreferredGroupColor } from '../lib/groupTheme'

interface DailyGoalsPanelProps {
  goals: Task[]
  plannedGoals?: Task[]
  completedGoals?: Task[]
  onUpdateGoal: (goal: Task) => Promise<void>
  onDeleteGoal?: (goal: Task) => Promise<void>
  onAddGoal?: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
  goalLoggedMinutesMap?: Record<string, number>
  onOpenPlanner?: () => void
  /** Opens the editor for a task; a new object re-opens the same one. */
  editRequest?: { id: string } | null
  /** Above zero opens the new task form. */
  triggerAdd?: number
  onResetTriggerAdd?: () => void
}

const EMPTY_GOALS: Task[] = []
const EMPTY_MINUTES: Record<string, number> = {}

interface TaskRowProps {
  goal: Task
  loggedMinutes?: number
  onToggleDone: (goal: Task) => void
  onChangeTier?: (goal: Task, tier: TaskTier) => void
  onDelete?: (goal: Task) => void
  onEdit: (goal: Task) => void
}

function TaskRow({
  goal,
  loggedMinutes = 0,
  onToggleDone,
  onChangeTier,
  onDelete,
  onEdit
}: TaskRowProps): React.JSX.Element {
  const isDone = goal.status === 'done'
  const displayTitle = getTaskTierTitle(goal)
  const theme = goal.recallTaskKind
    ? getLearningStageTheme(
        goal.recallTaskKind === 'fix' ? 1 : goal.recallTaskKind === 'recall' ? 2 : 3
      )
    : goal.groupTag
      ? getGroupTheme(goal.groupColor || getPreferredGroupColor(goal.groupTag))
      : null
  const isOverdue = !isDone && isDeadlineOverdue(goal.deadline, false)
  const postponed = postponedLabel(goal, localDateStr(new Date()))

  return (
    <li className="group flex min-h-10 items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-surface focus-within:bg-surface">
      <button
        type="button"
        onClick={() => onToggleDone(goal)}
        className={cn(
          'flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors',
          isDone
            ? 'border-apple-green bg-apple-green text-white dark:text-background'
            : 'border-muted-foreground/50 text-transparent hover:border-apple-green hover:text-apple-green'
        )}
        aria-label={isDone ? `Reopen task "${goal.title}"` : `Mark task "${goal.title}" complete`}
        title={isDone ? 'Reopen task' : 'Mark complete'}
      >
        <Icon name="check" size={12} strokeWidth={3} />
      </button>

      <button
        type="button"
        onClick={() => onEdit(goal)}
        className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-4 gap-y-0.5 rounded text-left md:flex-nowrap"
        aria-label={`Edit task "${goal.title}"`}
      >
        <span
          className={cn(
            'min-w-0 truncate text-[14px]',
            isDone ? 'text-muted-foreground line-through' : 'text-foreground',
            goal.status === 'in_progress' && 'font-medium'
          )}
          title={displayTitle}
        >
          {displayTitle}
        </span>
        {!isDone && (goal.deadline || theme || postponed) && (
          <span className="flex shrink-0 items-center gap-3 text-[13px] text-muted-foreground">
            {theme && (
              <span
                className="inline-flex min-w-0 items-center gap-1.5"
                title={
                  goal.recallTaskKind
                    ? goal.recallTaskKind === 'fix'
                      ? 'Fix with MAD'
                      : goal.recallTaskKind === 'recall'
                        ? 'Active recall check'
                        : goal.recallTaskKind === 'lesson'
                          ? 'Next lesson'
                          : 'Practice mission'
                    : undefined
                }
              >
                <span className={cn('h-2 w-2 shrink-0 rounded-full', theme.dotClass)} />
                <span className="max-w-40 truncate">
                  {goal.recallTaskKind
                    ? goal.recallTaskKind === 'fix'
                      ? 'Fix with MAD'
                      : goal.recallTaskKind === 'recall'
                        ? 'Recall'
                        : goal.recallTaskKind === 'lesson'
                          ? 'Lesson'
                          : 'Mission'
                    : goal.groupTag}
                </span>
              </span>
            )}
            {goal.deadline && (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1',
                  isOverdue && 'font-medium text-apple-red'
                )}
              >
                <Icon name="calendar" size={13} />
                {isOverdue ? formatOverdueBadge(goal.deadline) : formatDeadlineBadge(goal.deadline)}
              </span>
            )}
            {postponed && <span className="shrink-0 text-apple-amber">{postponed}</span>}
          </span>
        )}
      </button>

      <TaskTierToggle
        task={goal}
        onChangeTier={onChangeTier ? (tier) => onChangeTier(goal, tier) : undefined}
      />

      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(goal)}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-secondary hover:text-apple-red focus-visible:opacity-100 group-hover:opacity-100"
          aria-label={`Delete task "${goal.title}"`}
          title="Delete task"
        >
          <Icon name="close" size={14} />
        </button>
      )}
      {loggedMinutes > 0 && (
        <span
          className="shrink-0 text-[13px] tabular-nums text-muted-foreground"
          title="Time logged"
        >
          {formatMinutes(loggedMinutes)}
        </span>
      )}
    </li>
  )
}

interface TaskSectionProps {
  title: string
  count: number
  defaultOpen?: boolean
  /** Keeps the section expanded, for example while one of its tasks is edited. */
  forceOpen?: boolean
  emptyText?: string
  children: React.ReactNode
}

function TaskSection({
  title,
  count,
  defaultOpen = true,
  forceOpen = false,
  emptyText,
  children
}: TaskSectionProps): React.JSX.Element | null {
  const [isOpenByUser, setIsOpen] = useState(defaultOpen)
  const isOpen = isOpenByUser || forceOpen
  if (count === 0 && !emptyText) return null

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <Icon
          name="chevronDown"
          size={14}
          className={cn('transition-transform duration-150', !isOpen && '-rotate-90')}
        />
        {title}
        <span className="tabular-nums">{count}</span>
      </button>
      {isOpen &&
        (count === 0 ? (
          <p className="pb-2 pl-8 pr-2.5 text-[13px] text-muted-foreground">{emptyText}</p>
        ) : (
          <ul>{children}</ul>
        ))}
    </div>
  )
}

function scrollToEditor(el: HTMLLIElement | null): void {
  el?.scrollIntoView({ block: 'nearest' })
}

function DailyGoalsPanelComponent({
  goals = EMPTY_GOALS,
  plannedGoals = EMPTY_GOALS,
  completedGoals = EMPTY_GOALS,
  onUpdateGoal,
  onDeleteGoal,
  onAddGoal,
  goalLoggedMinutesMap = EMPTY_MINUTES,
  onOpenPlanner,
  editRequest,
  triggerAdd = 0,
  onResetTriggerAdd
}: DailyGoalsPanelProps): React.JSX.Element {
  const toast = useToast()
  const [editingId, setEditingId] = useState<string | null>(null)

  const [prevEditRequest, setPrevEditRequest] = useState(editRequest)
  if (editRequest !== prevEditRequest) {
    setPrevEditRequest(editRequest)
    if (editRequest) setEditingId(editRequest.id)
  }

  const existingGroups = useMemo(() => {
    const groups = new Map<string, { tag: string; color: string }>()
    for (const g of [...goals, ...plannedGoals, ...completedGoals]) {
      const tag = g.groupTag?.trim()
      if (tag && tag.toLowerCase() !== 'untagged' && !groups.has(tag.toLowerCase())) {
        groups.set(tag.toLowerCase(), {
          tag,
          color: g.groupColor || getPreferredGroupColor(tag)
        })
      }
    }
    return Array.from(groups.values())
  }, [goals, plannedGoals, completedGoals])

  const [isAdding, setIsAdding] = useState(false)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const closeAddForm = useCallback(() => {
    setIsAdding(false)
    setTimeout(() => {
      if (document.activeElement === document.body) addButtonRef.current?.focus()
    })
  }, [])

  const [prevTriggerAdd, setPrevTriggerAdd] = useState(triggerAdd)
  if (triggerAdd !== prevTriggerAdd) {
    setPrevTriggerAdd(triggerAdd)
    if (triggerAdd > 0) setIsAdding(true)
  }

  useEffect(() => {
    if (triggerAdd <= 0) return
    onResetTriggerAdd?.()
  }, [triggerAdd, onResetTriggerAdd])

  const handleToggleDone = (goal: Task): void => {
    void onUpdateGoal(
      goal.status === 'done'
        ? { ...goal, status: 'planned', completedAt: undefined }
        : { ...goal, status: 'done', completedAt: goal.completedAt || new Date().toISOString() }
    )
  }

  const handleDelete = onDeleteGoal ? (goal: Task): void => void onDeleteGoal(goal) : undefined

  const renderEditor = (goal: Task): React.JSX.Element => (
    <li key={goal.id} ref={scrollToEditor} className="px-2.5 py-1.5">
      <AddTaskCard
        mode="edit"
        isExpanded
        existingGroups={existingGroups}
        initialData={{
          title: goal.title,
          note: goal.note,
          deadline: goal.deadline,
          groupTag: goal.groupTag,
          groupColor: goal.groupColor,
          goalType: isLearningTask(goal) ? 'learning' : 'work',
          badVersion: goal.badVersion,
          worstVersion: goal.worstVersion,
          activeTier: goal.activeTier
        }}
        submitLabel="Save"
        onAdd={async (data) => {
          const next = applyTaskEdit(goal, data)
          await onUpdateGoal(next)
          setEditingId(null)
          const due = next.deadline?.split('T')[0]
          if (next.status === 'planned' && due && due > localDateStr(new Date())) {
            toast.success(`"${next.title}" moved to ${due}.`, 'Task rescheduled')
          }
        }}
        onCancel={() => setEditingId(null)}
      />
    </li>
  )

  const renderRow = (goal: Task): React.JSX.Element =>
    goal.id === editingId ? (
      renderEditor(goal)
    ) : (
      <TaskRow
        key={goal.id}
        goal={goal}
        loggedMinutes={goalLoggedMinutesMap[goal.id] || 0}
        onToggleDone={handleToggleDone}
        onChangeTier={(g, tier) => void onUpdateGoal({ ...g, activeTier: tier })}
        onDelete={handleDelete}
        onEdit={(g) => setEditingId(g.id)}
      />
    )

  return (
    <section aria-label="Tasks" className="flex min-h-80 min-w-0 flex-col lg:min-h-0 lg:pr-4">
      <div className="flex shrink-0 items-center justify-between gap-3 pr-2.5">
        <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">Tasks</h2>
        {onOpenPlanner && (
          <button
            type="button"
            onClick={onOpenPlanner}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md text-[13px] text-muted-foreground transition-colors hover:text-foreground"
          >
            Open Planner
            <Icon name="chevronRight" size={14} />
          </button>
        )}
      </div>

      {onAddGoal && (
        <div className="mt-3 shrink-0">
          {isAdding ? (
            <AddTaskCard
              isExpanded
              keepOpen
              existingGroups={existingGroups}
              onCancel={closeAddForm}
              onAdd={(data) =>
                onAddGoal(
                  data.title,
                  data.deadline,
                  data.note,
                  data.groupTag,
                  data.groupColor,
                  'planned',
                  data.goalType,
                  { badVersion: data.badVersion, worstVersion: data.worstVersion }
                )
              }
            />
          ) : (
            <button
              ref={addButtonRef}
              type="button"
              onClick={() => setIsAdding(true)}
              className="flex h-10 w-full cursor-text items-center gap-2.5 rounded-lg bg-surface px-3 text-left text-[14px] text-muted-foreground transition-colors hover:bg-secondary"
            >
              <Icon name="plus" size={16} />
              <span className="flex-1">Add a task</span>
              <kbd className="text-[12px]">{isMacPlatform() ? '⌘N' : 'Ctrl N'}</kbd>
            </button>
          )}
        </div>
      )}

      <div className="custom-scrollbar mt-3 min-h-0 flex-1 -ml-2.5 space-y-3 overflow-y-auto pb-5">
        <TaskSection
          title="In progress"
          count={goals.length}
          forceOpen={goals.some((g) => g.id === editingId)}
          emptyText="Nothing in progress."
        >
          {goals.map((g) => renderRow(g))}
        </TaskSection>
        <TaskSection
          title="Up next"
          count={plannedGoals.length}
          forceOpen={plannedGoals.some((g) => g.id === editingId)}
          emptyText="Nothing planned."
        >
          {plannedGoals.map((g) => renderRow(g))}
        </TaskSection>
        <TaskSection
          title="Done"
          count={completedGoals.length}
          defaultOpen={false}
          forceOpen={completedGoals.some((g) => g.id === editingId)}
        >
          {completedGoals.map((g) => renderRow(g))}
        </TaskSection>
      </div>
    </section>
  )
}

export const DailyGoalsPanel = memo(DailyGoalsPanelComponent)
