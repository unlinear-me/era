import { type Task } from '@shared/types/task'
import { type ColumnId } from '../../types'
import { calculateFractionalSortOrders, rebalanceGoals } from '../../fractionalIndex'
import { COLUMN_LABEL_MAP, CYCLE_STATUS_MAP } from './keymap'

export interface ReorderContext {
  direction: 'up' | 'down'
  currId: string | null
  dailyGoals: Task[]
  visibleGoals: Task[]
  getFullGoalsForColumn: (col: ColumnId) => Task[]
  onReorderGoal?: (goalsToUpdate: Task[]) => Promise<void> | void
  onAnnounce?: (message: string) => void
  scrollIntoView: (goalId: string) => void
}

export function reorderCardInColumn(ctx: ReorderContext): void {
  const { direction, currId, dailyGoals, visibleGoals, getFullGoalsForColumn } = ctx
  if (!currId) return
  const goal = dailyGoals.find((g) => g.id === currId)
  if (!goal) return

  const col = goal.status as ColumnId
  const visibleColGoals = visibleGoals.filter((g) => g.status === col)
  const visibleIdx = visibleColGoals.findIndex((g) => g.id === goal.id)

  if (direction === 'up') {
    if (visibleIdx <= 0) return
  } else {
    if (visibleIdx === -1 || visibleIdx >= visibleColGoals.length - 1) return
  }

  const neighbor = visibleColGoals[direction === 'up' ? visibleIdx - 1 : visibleIdx + 1]
  const allColGoals = getFullGoalsForColumn(col)
  const remainingAll = allColGoals.filter((g) => g.id !== goal.id)
  const targetIdxInAll = remainingAll.findIndex((g) => g.id === neighbor.id)
  const targetIdx =
    direction === 'up'
      ? targetIdxInAll >= 0
        ? targetIdxInAll
        : Math.max(0, visibleIdx - 1)
      : targetIdxInAll >= 0
        ? targetIdxInAll + 1
        : remainingAll.length

  const newOrders = calculateFractionalSortOrders(remainingAll, targetIdx, 1)
  if (newOrders && newOrders.length === 1) {
    ctx.onReorderGoal?.([{ ...goal, sortOrder: newOrders[0] }])
  } else {
    const rebalanced = rebalanceGoals(remainingAll, targetIdx, [goal])
    ctx.onReorderGoal?.(rebalanced.changedGoals)
  }
  ctx.onAnnounce?.(`Moved "${goal.title}" ${direction}`)
  ctx.scrollIntoView(goal.id)
}

export interface MoveActionContext {
  selected: Set<string>
  currId: string | null
  dailyGoals: Task[]
  moveGoal: (goal: Task, newStatus: Task['status']) => void
  handleBulkMoveStatus: (status: ColumnId) => Promise<number>
  announceBulkMove: (moving: Promise<number>, label: string) => void
  onAnnounce?: (message: string) => void
}

export function moveSelectedOrActive(targetStatus: ColumnId, ctx: MoveActionContext): void {
  const label = COLUMN_LABEL_MAP[targetStatus]
  if (ctx.selected.size > 0) {
    ctx.announceBulkMove(ctx.handleBulkMoveStatus(targetStatus), label)
    return
  }
  if (!ctx.currId) return
  const goal = ctx.dailyGoals.find((g) => g.id === ctx.currId)
  if (goal && goal.status !== targetStatus) {
    ctx.moveGoal(goal, targetStatus)
    ctx.onAnnounce?.(`Moved "${goal.title}" to ${label}`)
  }
}

export function cycleSelectedOrActive(ctx: MoveActionContext): void {
  if (ctx.selected.size > 0) {
    const firstId = Array.from(ctx.selected)[0]
    const firstGoal = ctx.dailyGoals.find((g) => g.id === firstId)
    const targetStatus = firstGoal ? CYCLE_STATUS_MAP[firstGoal.status as ColumnId] : 'in_progress'
    ctx.announceBulkMove(ctx.handleBulkMoveStatus(targetStatus), COLUMN_LABEL_MAP[targetStatus])
    return
  }
  if (!ctx.currId) return
  const goal = ctx.dailyGoals.find((g) => g.id === ctx.currId)
  if (goal) {
    const targetStatus = CYCLE_STATUS_MAP[goal.status as ColumnId] || 'in_progress'
    ctx.moveGoal(goal, targetStatus)
    ctx.onAnnounce?.(`Moved "${goal.title}" to ${COLUMN_LABEL_MAP[targetStatus]}`)
  }
}

export interface DeleteActionContext {
  selected: Set<string>
  currId: string | null
  dailyGoals: Task[]
  visibleGoals: Task[]
  setActiveGoalId: (id: string | null) => void
  setSelectedGoalIds: (ids: Set<string>) => void
  setBulkDeleteModalOpen: (open: boolean) => void
  deleteGoal: (goal: Task) => void
  onAnnounce?: (message: string) => void
}

export function deleteSelectedOrActive(ctx: DeleteActionContext): void {
  if (ctx.selected.size > 1) {
    ctx.setBulkDeleteModalOpen(true)
    return
  }
  const targetId = ctx.selected.size === 1 ? Array.from(ctx.selected)[0] : ctx.currId
  if (!targetId) return
  const goal = ctx.dailyGoals.find((g) => g.id === targetId)
  if (!goal) return
  const currIdx = ctx.visibleGoals.findIndex((g) => g.id === targetId)
  const next = ctx.visibleGoals[currIdx + 1] || ctx.visibleGoals[currIdx - 1]
  ctx.setActiveGoalId(next ? next.id : null)
  if (ctx.selected.size === 1) ctx.setSelectedGoalIds(new Set())
  ctx.deleteGoal(goal)
  ctx.onAnnounce?.(`Deleted "${goal.title}"`)
}
