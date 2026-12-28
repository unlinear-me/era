import type { Task } from '@shared/types/task'
import { getPreferredGroupColor } from '@/lib/groupTheme'
import { assignGroup } from '@/lib/taskEdit'
import { evaluateAmbiguity, needsAmbiguityCheck } from '@/lib/ambiguityClassifier'
import type { ColumnId, DragState, GroupHoverTarget, HoverTarget } from '../types'
import { COLUMNS } from '../types'
import { calculateFractionalSortOrders, rebalanceGoals } from '../fractionalIndex'

export interface DropContext {
  drag: DragState
  hoverTarget: HoverTarget | null
  hoverGroupTarget: GroupHoverTarget | null
  /** Column under the pointer at release time. */
  detectDropColumn: () => ColumnId | null
  /** Without group sections, a drop only changes the column and order. */
  groupByTag: boolean
  getGoals: () => Task[]
  getFullGoalsForColumn: (col: ColumnId, excludeIds?: string[]) => Task[]
  applyLocalUpdates: (goals: Task[]) => void
  updateMultipleGoals: (goals: Task[]) => Promise<void>
  moveWholeGroup: (goals: Task[], newStatus: Task['status']) => Promise<void>
  onRebalanceStart: () => void
  setManualSort: () => void
  clearSelection: () => void
  announce: (message: string) => void
  interceptAmbiguity?: (
    dragged: Task,
    feedback: string | undefined,
    onProceed: (refinedTitle: string) => Promise<void>,
    onCancel: () => void
  ) => void
}

const statusOf = (col: ColumnId): Task['status'] | undefined =>
  COLUMNS.find((c) => c.id === col)?.status

const titleOf = (col: ColumnId): string => COLUMNS.find((c) => c.id === col)?.label || col

const completedAtFor = (goal: Task, status: Task['status'], now: string): string | undefined =>
  status === 'done' ? goal.completedAt || now : undefined

/** Whether a goal belongs to the given group (or is untagged when `tag` is undefined). */
function isInGroup(goal: Task, tag: string | undefined): boolean {
  const goalTag = goal.groupTag?.trim()
  return tag !== undefined
    ? goalTag?.toLowerCase() === tag.toLowerCase()
    : !goalTag || goalTag.toLowerCase() === 'untagged'
}

function findLastIndexInGroup(goals: Task[], tag: string | undefined): number {
  for (let i = goals.length - 1; i >= 0; i--) {
    if (isInGroup(goals[i], tag)) return i
  }
  return -1
}

/** Persists moved goals at `insertIndex`, rebalancing the column when no order gap is left. */
async function insertGoals(
  ctx: DropContext,
  columnGoals: Task[],
  insertIndex: number,
  moved: Task[],
  manualSort = true
): Promise<void> {
  const orders = calculateFractionalSortOrders(columnGoals, insertIndex, moved.length)
  if (manualSort) ctx.setManualSort()

  let updates: Task[]
  if (orders !== null) {
    updates = moved.map((g, i) => ({ ...g, sortOrder: orders[i] }))
  } else {
    ctx.onRebalanceStart()
    updates = rebalanceGoals(columnGoals, insertIndex, moved).changedGoals
  }
  ctx.applyLocalUpdates(updates)
  await ctx.updateMultipleGoals(updates)
  ctx.clearSelection()
}

async function dropCard(ctx: DropContext): Promise<void> {
  const { drag, hoverTarget: target } = ctx
  const dragged = ctx.getGoals().find((g) => g.id === drag.payload.id)
  if (!dragged) return

  const col = target?.col ?? (ctx.detectDropColumn() || drag.sourceCol)
  let status = statusOf(col) || dragged.status
  let group: Pick<Task, 'groupTag' | 'groupColor'> | null = null
  let insertIndex: number | null = null
  let manualSort = true
  const columnGoals = ctx.getFullGoalsForColumn(col, [dragged.id])

  if (target?.type === 'card') {
    const targetGoal = ctx.getGoals().find((g) => g.id === target.targetGoalId)
    if (!targetGoal) return
    status = statusOf(col) || targetGoal.status
    const groupTag = target.groupTag?.trim() || undefined
    group = {
      groupTag,
      groupColor: groupTag
        ? target.groupColor || targetGoal.groupColor || getPreferredGroupColor(groupTag)
        : undefined
    }
    const targetIndex = columnGoals.findIndex((g) => g.id === targetGoal.id)
    if (targetIndex >= 0) {
      insertIndex = target.position === 'before' ? targetIndex : targetIndex + 1
    }
  } else if (target?.type === 'group') {
    const groupTag = target.isUntagged ? undefined : target.groupTag.trim()
    group = {
      groupTag,
      groupColor: groupTag ? target.groupColor || getPreferredGroupColor(groupTag) : undefined
    }
    const lastIndex = findLastIndexInGroup(columnGoals, groupTag || undefined)
    if (lastIndex >= 0) insertIndex = lastIndex + 1
  } else {
    manualSort = drag.sourceCol === col
  }

  const moved: Task = {
    ...(group && ctx.groupByTag ? assignGroup(dragged, group.groupTag, group.groupColor) : dragged),
    status,
    completedAt: completedAtFor(dragged, status, new Date().toISOString())
  }

  if (
    status === 'in_progress' &&
    dragged.status !== 'in_progress' &&
    needsAmbiguityCheck(dragged) &&
    ctx.interceptAmbiguity
  ) {
    const evalResult = evaluateAmbiguity(dragged.title)
    if (evalResult.isVague) {
      ctx.interceptAmbiguity(
        dragged,
        evalResult.feedback,
        async (refinedTitle) => {
          const refinedMoved: Task = {
            ...moved,
            title: refinedTitle
          }
          await insertGoals(
            ctx,
            columnGoals,
            insertIndex ?? columnGoals.length,
            [refinedMoved],
            manualSort
          )
          ctx.announce(`Moved "${refinedTitle}" to ${titleOf(col)}`)
        },
        () => {
          ctx.announce(`Kept "${dragged.title}" in Planned`)
        }
      )
      return
    }
  }

  await insertGoals(ctx, columnGoals, insertIndex ?? columnGoals.length, [moved], manualSort)
  ctx.announce(`Moved "${dragged.title}" to ${titleOf(col)}`)
}

async function dropSelection(ctx: DropContext, goalsToMove: Task[]): Promise<void> {
  const { drag, hoverTarget: target } = ctx
  const col = target?.col || ctx.detectDropColumn() || drag.sourceCol
  const status = statusOf(col) || 'planned'

  let group: Pick<Task, 'groupTag' | 'groupColor'> | null = null
  if (target?.type === 'card' || target?.type === 'group') {
    const isUntagged = target.type === 'group' && Boolean(target.isUntagged)
    const groupTag = isUntagged ? undefined : target.groupTag?.trim()
    group = {
      groupTag,
      groupColor: groupTag ? target.groupColor || getPreferredGroupColor(groupTag) : undefined
    }
  }

  const columnGoals = ctx.getFullGoalsForColumn(col, drag.payload.sourceGoalIds)
  let insertIndex = columnGoals.length
  if (target?.type === 'card') {
    const targetIndex = columnGoals.findIndex((g) => g.id === target.targetGoalId)
    if (targetIndex >= 0) {
      insertIndex = target.position === 'before' ? targetIndex : targetIndex + 1
    }
  }

  const now = new Date().toISOString()
  if (status === 'in_progress' && ctx.interceptAmbiguity) {
    const firstVague = goalsToMove.find(
      (g) =>
        g.status !== 'in_progress' && needsAmbiguityCheck(g) && evaluateAmbiguity(g.title).isVague
    )
    if (firstVague) {
      const evalResult = evaluateAmbiguity(firstVague.title)
      ctx.interceptAmbiguity(
        firstVague,
        evalResult.feedback,
        async (refinedTitle) => {
          const refinedGoals = goalsToMove.map((g) =>
            g.id === firstVague.id ? { ...g, title: refinedTitle } : g
          )
          const refinedMoved = refinedGoals.map((g) => ({
            ...(group && ctx.groupByTag ? assignGroup(g, group.groupTag, group.groupColor) : g),
            status,
            completedAt: completedAtFor(g, status, now)
          }))
          await insertGoals(ctx, columnGoals, insertIndex, refinedMoved)
          ctx.announce(
            `Moved ${refinedMoved.length === 1 ? `"${refinedMoved[0].title}"` : `${refinedMoved.length} tasks`} to ${titleOf(col)}`
          )
        },
        () => {
          ctx.announce('Kept tasks in Planned')
        }
      )
      return
    }
  }

  const moved = goalsToMove.map((g) => ({
    ...(group && ctx.groupByTag ? assignGroup(g, group.groupTag, group.groupColor) : g),
    status,
    completedAt: completedAtFor(g, status, now)
  }))
  await insertGoals(ctx, columnGoals, insertIndex, moved)
  ctx.announce(
    `Moved ${moved.length === 1 ? `"${moved[0].title}"` : `${moved.length} tasks`} to ${titleOf(col)}`
  )
}

async function dropGroup(ctx: DropContext, goalsToMove: Task[]): Promise<void> {
  const { drag, hoverGroupTarget: target } = ctx
  const groupTitle = drag.payload.isUntagged
    ? 'Untagged'
    : drag.payload.title || drag.payload.groupTag || 'group'

  if (target?.type === 'group') {
    const status = statusOf(target.col) || 'planned'
    const now = new Date().toISOString()
    const moved = goalsToMove.map((g) => ({
      ...g,
      status,
      completedAt: completedAtFor(g, status, now)
    }))

    const columnGoals = ctx.getFullGoalsForColumn(target.col, drag.payload.sourceGoalIds)
    const targetTag = target.isUntagged ? undefined : target.targetGroupTag
    let insertIndex = columnGoals.length
    if (target.position === 'before') {
      const firstIndex = columnGoals.findIndex((g) => isInGroup(g, targetTag))
      if (firstIndex >= 0) insertIndex = firstIndex
    } else {
      const lastIndex = findLastIndexInGroup(columnGoals, targetTag)
      if (lastIndex >= 0) insertIndex = lastIndex + 1
    }

    await insertGoals(ctx, columnGoals, insertIndex, moved)
    ctx.announce(`Moved "${groupTitle}" group to ${titleOf(target.col)}`)
    return
  }

  const col = target?.type === 'column' ? target.col : ctx.detectDropColumn()
  if (!col || col === drag.sourceCol) return
  const status = statusOf(col)
  if (!status) return
  ctx.setManualSort()
  ctx.applyLocalUpdates(goalsToMove.map((g) => ({ ...g, status })))
  await ctx.moveWholeGroup(goalsToMove, status)
  ctx.clearSelection()
  ctx.announce(`Moved "${groupTitle}" group to ${titleOf(col)}`)
}

/** Applies a finished drag to the goals it moved. */
export async function commitDrop(ctx: DropContext): Promise<void> {
  const { type, payload } = ctx.drag
  if (type === 'card') {
    if (payload.id) await dropCard(ctx)
    return
  }
  if (!payload.sourceGoalIds) return
  const goalsToMove = ctx.getGoals().filter((g) => payload.sourceGoalIds?.includes(g.id))
  if (goalsToMove.length === 0) return
  if (type === 'multi') await dropSelection(ctx, goalsToMove)
  else await dropGroup(ctx, goalsToMove)
}
