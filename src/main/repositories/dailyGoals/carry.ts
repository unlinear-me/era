import { randomUUID } from 'crypto'
import { type Task } from '@shared/types/task'
import { mapGoalRow } from '../goalRow'
import { getGoals } from './queries'
import { updateGoal, type MutationsContext } from './mutations'
import { assertValidDate, goalParams, nextBoardSortOrder } from './statements'

type GoalRow = Task & { sortOrder: number | null }

export function carryGoal(
  ctx: MutationsContext,
  fromDate: string,
  toDate: string,
  goalId: string
): Task {
  assertValidDate(fromDate, 'fromDate')
  assertValidDate(toDate, 'toDate')
  const carried = carryGoals(ctx, fromDate, toDate, [goalId])
  if (!carried[0]) {
    throw new Error(`Goal with ID "${goalId}" not found`)
  }
  return carried[0]
}

export function carryGoals(
  ctx: MutationsContext,
  fromDate: string,
  toDate: string,
  goalIds?: string[]
): Task[] {
  assertValidDate(fromDate, 'fromDate')
  assertValidDate(toDate, 'toDate')

  if (goalIds !== undefined && goalIds.length === 0) {
    return []
  }

  const goalsToCarry: Task[] = []
  const resultGoals: Task[] = []

  if (goalIds && goalIds.length > 0) {
    for (const id of goalIds) {
      // Idempotency check: if target already carried to toDate
      const existingTarget = ctx.stmts.getCarriedGoalTarget.get(id, toDate) as GoalRow | undefined
      if (existingTarget) {
        resultGoals.push(mapGoalRow(existingTarget))
        continue
      }

      const source = ctx.stmts.getGoalById.get(id) as GoalRow | undefined
      if (source && source.date === fromDate && source.status !== 'done') {
        goalsToCarry.push(mapGoalRow(source))
      }
    }
  } else {
    const allSourceGoals = getGoals(ctx.db, ctx.stmts, fromDate).filter((g) => g.status !== 'done')
    goalsToCarry.push(...allSourceGoals)
  }

  if (goalsToCarry.length === 0) {
    return resultGoals
  }

  let currentMaxSort = nextBoardSortOrder(ctx.stmts) - 1000

  const newlyCarried: Task[] = []
  const tx = ctx.db.transaction(() => {
    const now = new Date().toISOString()
    for (const orig of goalsToCarry) {
      currentMaxSort += 1000
      const newGoal: Task = {
        id: randomUUID(),
        date: toDate,
        title: orig.title,
        // A task being worked on stays in progress, so its running session goes on with it
        status: orig.status === 'in_progress' ? 'in_progress' : 'planned',
        deadline: orig.deadline,
        createdAt: now,
        carriedFromDate: fromDate,
        carriedFromGoalId: orig.id,
        note: orig.note,
        groupTag: orig.groupTag,
        groupColor: orig.groupColor,
        sortOrder: currentMaxSort,
        updatedAt: now,
        recallTopicId: orig.recallTopicId,
        recallTaskKind: orig.recallTaskKind,
        horizonGoalId: orig.horizonGoalId,
        badVersion: orig.badVersion,
        worstVersion: orig.worstVersion,
        goalType:
          orig.groupTag?.trim().toLowerCase() === 'learning' || orig.goalType === 'learning'
            ? 'learning'
            : 'work'
      }
      ctx.stmts.insertDailyGoal.run(goalParams(newGoal))
      ctx.stmts.markCarriedDailyGoal.run(toDate, now, now, orig.id)
      newlyCarried.push(newGoal)
    }
  })
  tx()

  ctx.callbacks?.invalidateMinutesCache?.()
  ctx.callbacks?.markDirtyGoalDate(fromDate)
  ctx.callbacks?.markDirtyGoalDate(toDate)
  return [...resultGoals, ...newlyCarried]
}

/**
 * Reopens a task to go on with it on `toDate`. A task from another day stays done on that day,
 * which keeps its completion in that day's review and the heatmap; a copy carried from it goes
 * on in progress, under `title` when the user refined it. Returns the task now in progress.
 */
export function reopenGoal(
  ctx: MutationsContext,
  goalId: string,
  toDate: string,
  title?: string
): Task {
  assertValidDate(toDate, 'toDate')
  const row = ctx.stmts.getGoalById.get(goalId) as GoalRow | undefined
  if (!row) throw new Error(`Goal with ID "${goalId}" not found`)
  const source = mapGoalRow(row)
  const now = new Date().toISOString()
  const newTitle = title?.trim() || undefined

  if (source.date === toDate) {
    return updateGoal(ctx, toDate, {
      ...source,
      title: newTitle ?? source.title,
      status: 'in_progress',
      completedAt: undefined,
      effectiveDate: undefined,
      updatedAt: now
    })
  }

  const existing = ctx.stmts.getCarriedGoalTarget.get(goalId, toDate) as GoalRow | undefined
  if (existing) {
    const copy = mapGoalRow(existing)
    if (copy.status === 'in_progress' && (!newTitle || newTitle === copy.title)) return copy
    return updateGoal(ctx, toDate, {
      ...copy,
      title: newTitle ?? copy.title,
      status: 'in_progress',
      completedAt: undefined,
      effectiveDate: undefined,
      updatedAt: now
    })
  }

  const copy: Task = {
    id: randomUUID(),
    date: toDate,
    title: newTitle ?? source.title,
    status: 'in_progress',
    deadline: source.deadline,
    createdAt: now,
    carriedFromDate: source.date,
    carriedFromGoalId: source.id,
    note: source.note,
    groupTag: source.groupTag,
    groupColor: source.groupColor,
    sortOrder: nextBoardSortOrder(ctx.stmts),
    updatedAt: now,
    recallTopicId: source.recallTopicId,
    recallTaskKind: source.recallTaskKind,
    horizonGoalId: source.horizonGoalId,
    badVersion: source.badVersion,
    worstVersion: source.worstVersion,
    goalType: source.goalType
  }
  ctx.stmts.insertDailyGoal.run(goalParams(copy))
  ctx.callbacks?.invalidateMinutesCache?.()
  ctx.callbacks?.markDirtyGoalDate(toDate)
  return copy
}
