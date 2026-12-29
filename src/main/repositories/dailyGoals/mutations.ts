import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { type Task, type GoalType, type TaskTier, isTaskTier } from '@shared/types/task'
import { parseLocalDate } from '@shared/date'
import { lifecycleTime, shouldIncomingOverwrite, type SyncApplyResult } from '../../sync/syncUtils'
import { mapGoalRow } from '../goalRow'
import { type SettingsRepository } from '../SettingsRepository'
import {
  assertValidDate,
  computeEffectiveDate,
  computeReopenedAt,
  goalParams,
  nextBoardSortOrder,
  type DailyGoalsDirtyCallbacks,
  type DailyGoalsStatements
} from './statements'

export interface MutationsContext {
  db: Database.Database
  stmts: DailyGoalsStatements
  settingsRepo: SettingsRepository
  callbacks?: DailyGoalsDirtyCallbacks
  getPurgedAmong?: (ids: Iterable<string>) => Set<string>
}

export function setGoals(
  ctx: MutationsContext,
  date: string,
  goals: Task[],
  isSyncApply = false
): SyncApplyResult {
  assertValidDate(date)
  const existing = (ctx.stmts.getGoals.all(date) as { id: string }[]).map((r) => r.id)
  const purgedIds =
    isSyncApply && ctx.getPurgedAmong
      ? ctx.getPurgedAmong([...existing, ...goals.map((g) => g.id)])
      : new Set<string>()
  const existingIds = new Set(existing)
  const filteredGoals = goals.filter((g) => !purgedIds.has(g.id))
  const incomingIds = new Set(filteredGoals.map((g) => g.id))
  const superseded = new Set<string>()
  const vacatedDates = new Set<string>()

  const tx = ctx.db.transaction(() => {
    const now = new Date().toISOString()
    for (const goal of filteredGoals) {
      if (isSyncApply) {
        const row = ctx.stmts.getGoalByIdIncludingDeleted.get(goal.id) as
          (Task & { sortOrder: number | null }) | undefined
        if (row && row.date !== date) {
          // The goal was moved: this date's file may hold the copy from before the move
          if (!shouldIncomingOverwrite(goal, mapGoalRow(row), lifecycleTime)) {
            superseded.add(goal.id)
            continue
          }
          vacatedDates.add(row.date)
        }
      }
      ctx.stmts.upsertDailyGoal.run(goalParams(goal))
    }
    for (const id of existingIds) {
      if (purgedIds.has(id)) {
        ctx.stmts.deleteGoalById.run(id)
      } else if (!isSyncApply && !incomingIds.has(id)) {
        // A sync writes the merge of both sides, so a missing task was written since it read
        ctx.stmts.deleteGoal.run(now, now, id)
      }
    }
  })
  tx()
  ctx.callbacks?.invalidateMinutesCache?.()
  if (!isSyncApply) {
    ctx.callbacks?.markDirtyGoalDate(date)
  }
  return { superseded, vacatedDates }
}

/** Restores carry-over links that were skipped because the original was applied later. */
export function relinkCarriedGoals(stmts: DailyGoalsStatements, goals: Task[]): void {
  for (const goal of goals) {
    if (goal.carriedFromGoalId) {
      stmts.relinkCarriedGoal.run({ id: goal.id, parentId: goal.carriedFromGoalId })
    }
  }
}

export function addGoal(
  ctx: MutationsContext,
  date: string,
  title: string,
  deadline?: string,
  note?: string,
  groupTag?: string,
  groupColor?: string,
  sortOrder?: number,
  status?: Task['status'],
  recallTopicId?: string,
  recallTaskKind?: Task['recallTaskKind'],
  goalType?: GoalType,
  id?: string,
  horizonGoalId?: string,
  badVersion?: string,
  worstVersion?: string,
  activeTier?: TaskTier
): Task {
  assertValidDate(date)
  const trimmedTitle = title.trim()
  if (!trimmedTitle) {
    throw new Error('Goal title is required')
  }

  const nextSort = typeof sortOrder === 'number' ? sortOrder : nextBoardSortOrder(ctx.stmts)

  let resolvedColor = groupColor
  if (groupTag && !resolvedColor) {
    const cleanTag = groupTag.trim().toLowerCase()
    resolvedColor = ctx.settingsRepo.getGroupColors()[cleanTag]
  }

  const now = new Date().toISOString()
  const goal: Task = {
    id: id ?? randomUUID(),
    date,
    title: trimmedTitle,
    status: status || 'planned',
    deadline,
    createdAt: now,
    note: note?.trim() || undefined,
    groupTag: groupTag?.trim() || undefined,
    groupColor: resolvedColor,
    sortOrder: nextSort,
    updatedAt: now,
    recallTopicId: recallTopicId?.trim() || undefined,
    recallTaskKind,
    horizonGoalId: horizonGoalId?.trim() || undefined,
    badVersion: badVersion?.trim() || undefined,
    worstVersion: worstVersion?.trim() || undefined,
    activeTier: isTaskTier(activeTier) ? activeTier : undefined,
    goalType:
      groupTag?.trim().toLowerCase() === 'learning' || goalType === 'learning' ? 'learning' : 'work'
  }
  goal.effectiveDate = computeEffectiveDate(goal)

  ctx.stmts.insertDailyGoal.run(goalParams(goal))
  ctx.callbacks?.invalidateMinutesCache?.()
  ctx.callbacks?.markDirtyGoalDate(date)
  return goal
}

/** The goal as it is stored after an edit; fields that are missing from the edit stay as they were. */
function mergeEdit(
  ctx: MutationsContext,
  goal: Task,
  fallbackDate: string | undefined,
  now: string
): { updated: Task; oldDate?: string } {
  const existing = ctx.stmts.getGoalByIdIncludingDeleted.get(goal.id) as Task | undefined
  const title = (goal.title !== undefined ? goal.title : existing?.title || '').trim()
  if (!title) throw new Error('Goal title is required')

  const date = goal.date || fallbackDate || existing?.date || ctx.settingsRepo.getTodayDate()
  assertValidDate(date, 'goal.date')

  const wasDone = existing?.status === 'done'
  // A status left out of the edit stays, and so does the completion of a done task
  const status = goal.status ?? existing?.status ?? 'planned'
  const completedAt =
    status === 'done'
      ? goal.completedAt ||
        (wasDone ? existing.completedAt : undefined) ||
        (wasDone ? parseLocalDate(date).toISOString() : now)
      : undefined
  const groupTag =
    goal.groupTag !== undefined ? goal.groupTag?.trim() || undefined : existing?.groupTag

  const updated: Task = {
    ...(existing || {}),
    ...goal,
    // An edit made from an outdated copy must not bring back a deleted or carried goal
    deletedAt: existing?.deletedAt,
    restoredAt: existing?.restoredAt,
    carriedToDate: existing?.carriedToDate,
    date,
    title,
    status,
    createdAt: goal.createdAt || existing?.createdAt || now,
    note: goal.note !== undefined ? goal.note?.trim() || undefined : existing?.note,
    deadline: goal.deadline !== undefined ? goal.deadline?.trim() || undefined : existing?.deadline,
    groupTag,
    groupColor: goal.groupColor !== undefined ? goal.groupColor || undefined : existing?.groupColor,
    sortOrder: goal.sortOrder ?? existing?.sortOrder ?? undefined,
    completedAt,
    reopenedAt: computeReopenedAt(goal, existing, now),
    updatedAt: now,
    // Like the other fields, a link sent empty is removed and one left out stays
    recallTopicId:
      goal.recallTopicId !== undefined
        ? goal.recallTopicId?.trim() || undefined
        : existing?.recallTopicId,
    recallTaskKind:
      goal.recallTaskKind !== undefined
        ? goal.recallTaskKind || undefined
        : existing?.recallTaskKind,
    horizonGoalId:
      goal.horizonGoalId !== undefined
        ? goal.horizonGoalId?.trim() || undefined
        : existing?.horizonGoalId,
    badVersion:
      goal.badVersion !== undefined ? goal.badVersion?.trim() || undefined : existing?.badVersion,
    worstVersion:
      goal.worstVersion !== undefined
        ? goal.worstVersion?.trim() || undefined
        : existing?.worstVersion,
    activeTier:
      goal.activeTier !== undefined
        ? isTaskTier(goal.activeTier)
          ? goal.activeTier
          : undefined
        : existing?.activeTier,
    goalType:
      groupTag?.toLowerCase() === 'learning' || (goal.goalType ?? existing?.goalType) === 'learning'
        ? 'learning'
        : 'work'
  }
  updated.effectiveDate = computeEffectiveDate(updated)
  return { updated, oldDate: existing?.date }
}

export function updateGoal(ctx: MutationsContext, date: string, goal: Task): Task {
  if (date) assertValidDate(date, 'date')
  const { updated, oldDate } = mergeEdit(ctx, goal, date, new Date().toISOString())
  // An edit of a task that is gone, such as one deleted for good elsewhere, must not look saved
  if (ctx.stmts.updateDailyGoal.run(goalParams(updated)).changes === 0) {
    throw new Error(`Goal with ID "${goal.id}" not found`)
  }
  ctx.callbacks?.invalidateMinutesCache?.()
  for (const d of new Set([updated.date, date, oldDate])) {
    if (d) ctx.callbacks?.markDirtyGoalDate(d)
  }
  return updated
}

export function updateGoals(ctx: MutationsContext, goals: Task[]): Task[] {
  if (goals.length === 0) return []
  const now = new Date().toISOString()
  const updatedGoals: Task[] = []
  const affectedDates = new Set<string>()

  const tx = ctx.db.transaction(() => {
    for (const goal of goals) {
      const { updated, oldDate } = mergeEdit(ctx, goal, undefined, now)
      // A task that is gone is left out; the others are still saved
      if (ctx.stmts.updateDailyGoal.run(goalParams(updated)).changes === 0) continue
      updatedGoals.push(updated)
      affectedDates.add(updated.date)
      if (oldDate) affectedDates.add(oldDate)
    }
  })
  tx()

  ctx.callbacks?.invalidateMinutesCache?.()
  affectedDates.forEach((d) => {
    ctx.callbacks?.markDirtyGoalDate(d)
  })
  return updatedGoals
}

export function deleteGoal(ctx: MutationsContext, goalId: string): string | null {
  const existing = ctx.stmts.getGoalByIdIncludingDeleted.get(goalId) as Task | undefined
  if (!existing) return null
  const now = new Date().toISOString()
  ctx.stmts.deleteGoal.run(now, now, goalId)
  ctx.callbacks?.invalidateMinutesCache?.()
  ctx.callbacks?.markDirtyGoalDate(existing.date)
  return existing.date
}

/** Moves tasks to the trash. `count` is how many were deleted now, not how many were asked for. */
export function deleteGoals(
  ctx: MutationsContext,
  goalIds: string[]
): { dates: string[]; count: number } {
  if (goalIds.length === 0) return { dates: [], count: 0 }
  const now = new Date().toISOString()
  const affectedDates = new Set<string>()
  let count = 0

  const tx = ctx.db.transaction(() => {
    for (const id of goalIds) {
      const existing = ctx.stmts.getGoalByIdIncludingDeleted.get(id) as Task | undefined
      if (!existing) continue
      if (ctx.stmts.deleteGoal.run(now, now, id).changes === 0) continue
      count++
      if (existing.date) affectedDates.add(existing.date)
    }
  })
  tx()

  ctx.callbacks?.invalidateMinutesCache?.()
  affectedDates.forEach((d) => {
    ctx.callbacks?.markDirtyGoalDate(d)
  })
  return { dates: Array.from(affectedDates), count }
}
