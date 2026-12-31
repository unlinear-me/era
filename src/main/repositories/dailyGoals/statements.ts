import type Database from 'better-sqlite3'
import { type Task } from '@shared/types/task'
import { assertValidDate, localDateStr } from '@shared/date'

export { assertValidDate }

export interface DailyGoalsDirtyCallbacks {
  markDirtyGoalDate: (date: string) => void
  markDirtyLearning?: () => void
  invalidateMinutesCache?: () => void
}

export interface DailyGoalsStatements {
  getGoals: Database.Statement
  getGoalsIncludingDeleted: Database.Statement
  getDayReviewGoals: Database.Statement
  getGoalById: Database.Statement
  getGoalByIdIncludingDeleted: Database.Statement
  getBoardGoals: Database.Statement
  insertDailyGoal: Database.Statement
  upsertDailyGoal: Database.Statement
  relinkCarriedGoal: Database.Statement
  updateDailyGoal: Database.Statement
  markCarriedDailyGoal: Database.Statement
  deleteGoal: Database.Statement
  deleteGoalById: Database.Statement
  getGoalsByIdsIncludingDeleted: Database.Statement
  getMaxGoalSortOrder: Database.Statement
  updateGroupColorAcrossGoals: Database.Statement
  getDatesForGroupRename: Database.Statement
  renameGroupAcrossGoals: Database.Statement
  ungroupOpenGoals: Database.Statement
  getAllGoalDates: Database.Statement
  getAllGoalDatesIncludingDeleted: Database.Statement
  getGoalDatesInRange: Database.Statement
  getCarriedGoalTarget: Database.Statement
  getPostponedCounts: Database.Statement
}

export function createDailyGoalsStatements(db: Database.Database): DailyGoalsStatements {
  return {
    getGoals: db.prepare(`
      SELECT * FROM daily_goals
      WHERE date = ? AND deletedAt IS NULL
      ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
    `),
    getGoalsIncludingDeleted: db.prepare(`
      SELECT * FROM daily_goals
      WHERE date = ?
      ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
    `),
    getDayReviewGoals: db.prepare(`
      SELECT * FROM daily_goals
      WHERE (
        (date = @date AND (deletedAt IS NULL OR carriedToDate IS NOT NULL))
        OR (deletedAt IS NULL AND (effectiveDate = @date OR (effectiveDate IS NULL AND date = @date)))
      )
      ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
    `),
    getGoalById: db.prepare(`
      SELECT * FROM daily_goals
      WHERE id = ? AND deletedAt IS NULL
    `),
    getGoalByIdIncludingDeleted: db.prepare(`
      SELECT * FROM daily_goals WHERE id = ?
    `),
    getBoardGoals: db.prepare(`
      SELECT * FROM daily_goals
      WHERE deletedAt IS NULL
        AND (
          (
            status = 'planned'
            AND (
              (@includeScheduled = 1 AND date <= @today)
              OR (deadline IS NOT NULL AND deadline != '' AND substr(deadline, 1, 10) <= @today)
              OR ((deadline IS NULL OR deadline = '') AND date <= @today)
            )
            AND (carriedToDate IS NULL OR carriedToDate = '')
          )
          OR (
            status = 'in_progress'
            AND (carriedToDate IS NULL OR carriedToDate = '')
          )
          OR (
            status = 'done'
            AND (effectiveDate = @today OR (effectiveDate IS NULL AND date = @today))
          )
        )
      ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
    `),
    insertDailyGoal: db.prepare(`
      INSERT INTO daily_goals (
        id, date, effectiveDate, title, status, deadline,
        createdAt,
        completedAt, carriedFromDate, carriedToDate, carriedFromGoalId,
        note, groupTag, groupColor, sortOrder, restoredAt, reopenedAt, updatedAt, deletedAt,
        recallTopicId, recallTaskKind, horizonGoalId, badVersion, worstVersion, activeTier, goalType
      )
      VALUES (
        @id, @date, @effectiveDate, @title, @status, @deadline,
        @createdAt,
        @completedAt, @carriedFromDate, @carriedToDate, @carriedFromGoalId,
        @note, @groupTag, @groupColor, @sortOrder, @restoredAt, @reopenedAt, @updatedAt, @deletedAt,
        @recallTopicId, @recallTaskKind, @horizonGoalId, @badVersion, @worstVersion, @activeTier, @goalType
      )
    `),
    // References to rows this database does not have are stored as NULL instead of
    // failing the whole sync or import on a foreign key constraint.
    upsertDailyGoal: db.prepare(`
      INSERT INTO daily_goals (
        id, date, effectiveDate, title, status, deadline,
        createdAt,
        completedAt, carriedFromDate, carriedToDate, carriedFromGoalId,
        note, groupTag, groupColor, sortOrder, restoredAt, reopenedAt, updatedAt, deletedAt,
        recallTopicId, recallTaskKind, horizonGoalId, badVersion, worstVersion, activeTier, goalType
      )
      VALUES (
        @id, @date, @effectiveDate, @title, @status, @deadline,
        @createdAt,
        @completedAt, @carriedFromDate, @carriedToDate, (SELECT id FROM daily_goals WHERE id = @carriedFromGoalId),
        @note, @groupTag, @groupColor, @sortOrder, @restoredAt, @reopenedAt, @updatedAt, @deletedAt,
        @recallTopicId, @recallTaskKind, (SELECT id FROM horizon_goals WHERE id = @horizonGoalId), @badVersion, @worstVersion, @activeTier, @goalType
      )
      ON CONFLICT(id) DO UPDATE SET
        date = excluded.date,
        effectiveDate = excluded.effectiveDate,
        title = excluded.title,
        status = excluded.status,
        deadline = excluded.deadline,
        completedAt = excluded.completedAt,
        carriedFromDate = excluded.carriedFromDate,
        carriedToDate = excluded.carriedToDate,
        carriedFromGoalId = excluded.carriedFromGoalId,
        note = excluded.note,
        groupTag = excluded.groupTag,
        groupColor = excluded.groupColor,
        sortOrder = excluded.sortOrder,
        restoredAt = excluded.restoredAt,
        reopenedAt = excluded.reopenedAt,
        updatedAt = excluded.updatedAt,
        deletedAt = excluded.deletedAt,
        recallTopicId = excluded.recallTopicId,
        recallTaskKind = excluded.recallTaskKind,
        horizonGoalId = excluded.horizonGoalId,
        badVersion = excluded.badVersion,
        worstVersion = excluded.worstVersion,
        activeTier = excluded.activeTier,
        goalType = excluded.goalType
    `),
    relinkCarriedGoal: db.prepare(`
      UPDATE daily_goals SET carriedFromGoalId = @parentId
      WHERE id = @id AND carriedFromGoalId IS NULL
        AND EXISTS (SELECT 1 FROM daily_goals WHERE id = @parentId)
    `),
    updateDailyGoal: db.prepare(`
      UPDATE daily_goals SET
        date = @date,
        effectiveDate = @effectiveDate,
        title = @title,
        status = @status,
        deadline = @deadline,
        completedAt = @completedAt,
        carriedFromDate = @carriedFromDate,
        carriedToDate = @carriedToDate,
        carriedFromGoalId = @carriedFromGoalId,
        note = @note,
        groupTag = @groupTag,
        groupColor = @groupColor,
        sortOrder = @sortOrder,
        restoredAt = @restoredAt,
        reopenedAt = @reopenedAt,
        updatedAt = @updatedAt,
        deletedAt = @deletedAt,
        recallTopicId = @recallTopicId,
        recallTaskKind = @recallTaskKind,
        horizonGoalId = @horizonGoalId,
        badVersion = @badVersion,
        worstVersion = @worstVersion,
        activeTier = @activeTier,
        goalType = @goalType
      WHERE id = @id
    `),
    markCarriedDailyGoal: db.prepare(`
      UPDATE daily_goals
      SET carriedToDate = ?, deletedAt = ?, updatedAt = ?
      WHERE id = ? AND deletedAt IS NULL
    `),
    deleteGoal: db.prepare(`
      UPDATE daily_goals
      SET deletedAt = ?, updatedAt = ?
      WHERE id = ? AND deletedAt IS NULL
    `),
    deleteGoalById: db.prepare(`
      DELETE FROM daily_goals WHERE id = ?
    `),
    getGoalsByIdsIncludingDeleted: db.prepare(`
      SELECT * FROM daily_goals WHERE id IN (SELECT value FROM json_each(?))
    `),
    // The board shows tasks from many dates, so a new one goes after all of them
    getMaxGoalSortOrder: db.prepare(`
      SELECT MAX(sortOrder) as maxSort FROM daily_goals WHERE deletedAt IS NULL
    `),
    // A task without a color of its own shows the group's, so it needs no write
    updateGroupColorAcrossGoals: db.prepare(`
      UPDATE daily_goals
      SET groupColor = ?, updatedAt = ?
      WHERE groupTag = ? AND deletedAt IS NULL AND recallTaskKind IS NULL
        AND groupColor IS NOT NULL AND groupColor != ?
      RETURNING date
    `),
    getDatesForGroupRename: db.prepare(`
      SELECT DISTINCT date FROM daily_goals
      WHERE groupTag = ? AND deletedAt IS NULL
    `),
    // Open tasks join or leave learning mode with the name, as moving them would; history keeps it.
    // A task showing the old group's color takes the group's new one, other colors stay.
    renameGroupAcrossGoals: db.prepare(`
      UPDATE daily_goals
      SET groupTag = @newTag, updatedAt = @now,
        groupColor = CASE
          WHEN @color IS NOT NULL THEN @color
          WHEN @mergedColor IS NOT NULL AND groupColor IS @oldColor THEN @mergedColor
          ELSE groupColor
        END,
        goalType = CASE
          WHEN status = 'done' THEN goalType
          WHEN lower(@newTag) = 'learning' THEN 'learning'
          WHEN @oldTag = 'learning' AND recallTaskKind IS NULL THEN 'work'
          ELSE goalType
        END
      WHERE groupTag = @oldTag AND deletedAt IS NULL
    `),
    ungroupOpenGoals: db.prepare(`
      UPDATE daily_goals
      SET groupTag = NULL, groupColor = NULL, updatedAt = ?,
        goalType = CASE WHEN ? = 'learning' AND recallTaskKind IS NULL THEN 'work' ELSE goalType END
      WHERE groupTag = ? AND status != 'done' AND deletedAt IS NULL
      RETURNING date
    `),
    getAllGoalDates: db.prepare(`
      SELECT DISTINCT date FROM daily_goals
      WHERE deletedAt IS NULL
      ORDER BY date ASC
    `),
    getAllGoalDatesIncludingDeleted: db.prepare(`
      SELECT DISTINCT date FROM daily_goals
      ORDER BY date ASC
    `),
    getGoalDatesInRange: db.prepare(`
      SELECT DISTINCT date FROM daily_goals
      WHERE date >= ? AND date <= ?
      ORDER BY date ASC
    `),
    getCarriedGoalTarget: db.prepare(`
      SELECT * FROM daily_goals
      WHERE carriedFromGoalId = ? AND date = ? AND deletedAt IS NULL
    `),
    getPostponedCounts: db.prepare(`
      WITH RECURSIVE chain(rootId, parentId, depth) AS (
        SELECT id, carriedFromGoalId, 0 FROM daily_goals
        WHERE id IN (SELECT value FROM json_each(?))
        UNION ALL
        SELECT c.rootId, g.carriedFromGoalId, c.depth + 1
        FROM chain c JOIN daily_goals g ON g.id = c.parentId
        WHERE c.depth < 365
      )
      SELECT rootId AS id, MAX(depth) AS count FROM chain GROUP BY rootId
    `)
  }
}

export function computeReopenedAt(
  goal: Task,
  existing: Task | undefined,
  now: string
): string | undefined {
  const status = goal.status ?? existing?.status
  if (existing?.status !== 'done' || status === 'done') {
    return existing?.reopenedAt ?? goal.reopenedAt ?? undefined
  }
  // Must outlive the completion even if another device's clock is ahead
  const times = [existing.completedAt, existing.updatedAt]
    .map((iso) => Date.parse(iso ?? '') + 1)
    .filter((t) => !Number.isNaN(t))
  return new Date(Math.max(Date.parse(now), ...times)).toISOString()
}

/** A sort order after every task the board can show, whatever its date. */
export function nextBoardSortOrder(stmts: DailyGoalsStatements): number {
  const row = stmts.getMaxGoalSortOrder.get() as { maxSort: number | null } | undefined
  const max = typeof row?.maxSort === 'number' && Number.isFinite(row.maxSort) ? row.maxSort : 0
  return max + 1000
}

export function computeEffectiveDate(goal: Task): string {
  if (goal.status === 'done' && goal.completedAt) {
    const completed = new Date(goal.completedAt)
    if (!Number.isNaN(completed.getTime())) return localDateStr(completed)
  }
  return goal.date
}

export function goalParams(goal: Task): Record<string, unknown> {
  const effectiveDate = computeEffectiveDate(goal)
  return {
    id: goal.id,
    date: goal.date,
    effectiveDate,
    title: goal.title,
    status: goal.status,
    deadline: goal.deadline ?? null,
    createdAt: goal.createdAt,
    completedAt: goal.completedAt ?? null,
    carriedFromDate: goal.carriedFromDate ?? null,
    carriedToDate: goal.carriedToDate ?? null,
    carriedFromGoalId: goal.carriedFromGoalId ?? null,
    note: goal.note ?? null,
    groupTag: goal.groupTag ?? null,
    groupColor: goal.groupColor ?? null,
    sortOrder: goal.sortOrder ?? null,
    updatedAt: goal.updatedAt ?? new Date().toISOString(),
    deletedAt: goal.deletedAt && goal.deletedAt.trim() !== '' ? goal.deletedAt : null,
    restoredAt: goal.restoredAt ?? null,
    reopenedAt: goal.reopenedAt ?? null,
    recallTopicId: goal.recallTopicId ?? null,
    recallTaskKind: goal.recallTaskKind ?? null,
    horizonGoalId: goal.horizonGoalId ?? null,
    badVersion: goal.badVersion ?? null,
    worstVersion: goal.worstVersion ?? null,
    activeTier: goal.activeTier ?? null,
    goalType:
      goal.groupTag?.trim().toLowerCase() === 'learning' || goal.goalType === 'learning'
        ? 'learning'
        : 'work'
  }
}
