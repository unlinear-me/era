import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  type AddHorizonGoalPayload,
  type Horizon,
  type HorizonGoal,
  type HorizonGoalRollup,
  type HorizonGoalStatus,
  type HorizonGoalWithRollup
} from '@shared/types/horizonGoal'
import { type Task } from '@shared/types/task'
import { canBeParentHorizon, comparePeriodKeys, isValidPeriodKey } from '@shared/horizonPeriod'
import { mapGoalRow } from './goalRow'
import { mapHorizonGoalRow, type RawHorizonGoalRow } from './horizonGoalRow'
import { ENTRY_MINUTES_SQL } from '../services/AnalyticsService'
import { logger } from '../platform/logger'

export interface HorizonGoalsDirtyCallbacks {
  markDirtyHorizonGoals: () => void
  markDirtyGoalDate?: (date: string) => void
  markDirtyPurged: () => void
}

export class HorizonGoalsRepository {
  private db: Database.Database
  private callbacks?: HorizonGoalsDirtyCallbacks
  private stmts: {
    getByScope: Database.Statement
    getByScopeIncludingDeleted: Database.Statement
    getAllActive: Database.Statement
    getAllIncludingDeleted: Database.Statement
    getById: Database.Statement
    getByIdIncludingDeleted: Database.Statement
    getDeleted: Database.Statement
    getCarriedTarget: Database.Statement
    getMaxSort: Database.Statement
    insert: Database.Statement
    upsert: Database.Statement
    update: Database.Statement
    relinkParent: Database.Statement
    relinkCarried: Database.Statement
    softDelete: Database.Statement
    markCarried: Database.Statement
    restore: Database.Statement
    hardDelete: Database.Statement
    getDeletedOlderThan: Database.Statement
    hardDeleteOlderThan: Database.Statement
    addPurgedRecord: Database.Statement
    getLinkedTasks: Database.Statement
    getTaskById: Database.Statement
    setTaskHorizonLink: Database.Statement
    getRollupForRoot: Database.Statement
  }

  constructor(db: Database.Database, callbacks?: HorizonGoalsDirtyCallbacks) {
    this.db = db
    this.callbacks = callbacks

    this.stmts = {
      getByScope: db.prepare(`
        SELECT * FROM horizon_goals
        WHERE horizon = ? AND periodKey = ? AND deletedAt IS NULL
          AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
        ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
      `),
      getByScopeIncludingDeleted: db.prepare(`
        SELECT * FROM horizon_goals
        WHERE horizon = ? AND periodKey = ?
        ORDER BY CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
      `),
      getAllActive: db.prepare(`
        SELECT * FROM horizon_goals
        WHERE deletedAt IS NULL AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
        ORDER BY horizon, periodKey, CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC, createdAt ASC
      `),
      getAllIncludingDeleted: db.prepare(`
        SELECT * FROM horizon_goals
        ORDER BY createdAt ASC
      `),
      getById: db.prepare(`
        SELECT * FROM horizon_goals WHERE id = ? AND deletedAt IS NULL
      `),
      getByIdIncludingDeleted: db.prepare(`
        SELECT * FROM horizon_goals WHERE id = ?
      `),
      getDeleted: db.prepare(`
        SELECT * FROM horizon_goals
        WHERE deletedAt IS NOT NULL AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
        ORDER BY deletedAt DESC
      `),
      getCarriedTarget: db.prepare(`
        SELECT * FROM horizon_goals
        WHERE carriedFromGoalId = ? AND periodKey = ? AND deletedAt IS NULL
      `),
      getMaxSort: db.prepare(`
        SELECT MAX(sortOrder) as maxSort FROM horizon_goals
        WHERE horizon = ? AND periodKey = ? AND deletedAt IS NULL
      `),
      insert: db.prepare(`
        INSERT INTO horizon_goals (
          id, horizon, periodKey, title, note, status, parentGoalId,
          groupTag, groupColor, sortOrder,
          carriedFromPeriod, carriedToPeriod, carriedFromGoalId,
          createdAt, completedAt, reopenedAt, restoredAt, updatedAt, deletedAt
        ) VALUES (
          @id, @horizon, @periodKey, @title, @note, @status, @parentGoalId,
          @groupTag, @groupColor, @sortOrder,
          @carriedFromPeriod, @carriedToPeriod, @carriedFromGoalId,
          @createdAt, @completedAt, @reopenedAt, @restoredAt, @updatedAt, @deletedAt
        )
      `),
      upsert: db.prepare(`
        INSERT INTO horizon_goals (
          id, horizon, periodKey, title, note, status, parentGoalId,
          groupTag, groupColor, sortOrder,
          carriedFromPeriod, carriedToPeriod, carriedFromGoalId,
          createdAt, completedAt, reopenedAt, restoredAt, updatedAt, deletedAt
        ) VALUES (
          @id, @horizon, @periodKey, @title, @note, @status,
          (SELECT id FROM horizon_goals WHERE id = @parentGoalId),
          @groupTag, @groupColor, @sortOrder,
          @carriedFromPeriod, @carriedToPeriod,
          (SELECT id FROM horizon_goals WHERE id = @carriedFromGoalId),
          @createdAt, @completedAt, @reopenedAt, @restoredAt, @updatedAt, @deletedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          horizon = excluded.horizon,
          periodKey = excluded.periodKey,
          title = excluded.title,
          note = excluded.note,
          status = excluded.status,
          parentGoalId = excluded.parentGoalId,
          groupTag = excluded.groupTag,
          groupColor = excluded.groupColor,
          sortOrder = excluded.sortOrder,
          carriedFromPeriod = excluded.carriedFromPeriod,
          carriedToPeriod = excluded.carriedToPeriod,
          carriedFromGoalId = excluded.carriedFromGoalId,
          completedAt = excluded.completedAt,
          reopenedAt = excluded.reopenedAt,
          restoredAt = excluded.restoredAt,
          updatedAt = excluded.updatedAt,
          deletedAt = excluded.deletedAt
      `),
      update: db.prepare(`
        UPDATE horizon_goals SET
          horizon = @horizon,
          periodKey = @periodKey,
          title = @title,
          note = @note,
          status = @status,
          parentGoalId = @parentGoalId,
          groupTag = @groupTag,
          groupColor = @groupColor,
          sortOrder = @sortOrder,
          carriedFromPeriod = @carriedFromPeriod,
          carriedToPeriod = @carriedToPeriod,
          carriedFromGoalId = @carriedFromGoalId,
          completedAt = @completedAt,
          reopenedAt = @reopenedAt,
          restoredAt = @restoredAt,
          updatedAt = @updatedAt,
          deletedAt = @deletedAt
        WHERE id = @id
      `),
      relinkParent: db.prepare(`
        UPDATE horizon_goals SET parentGoalId = @parentId
        WHERE id = @id AND parentGoalId IS NULL
          AND EXISTS (SELECT 1 FROM horizon_goals WHERE id = @parentId)
      `),
      relinkCarried: db.prepare(`
        UPDATE horizon_goals SET carriedFromGoalId = @carriedFromId
        WHERE id = @id AND carriedFromGoalId IS NULL
          AND EXISTS (SELECT 1 FROM horizon_goals WHERE id = @carriedFromId)
      `),
      softDelete: db.prepare(`
        UPDATE horizon_goals SET deletedAt = ?, updatedAt = ?
        WHERE id = ? AND deletedAt IS NULL
      `),
      markCarried: db.prepare(`
        UPDATE horizon_goals SET carriedToPeriod = ?, updatedAt = ?
        WHERE id = ? AND deletedAt IS NULL
      `),
      restore: db.prepare(`
        UPDATE horizon_goals SET deletedAt = NULL, restoredAt = ?, updatedAt = ?
        WHERE id = ? AND deletedAt IS NOT NULL AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
      `),
      hardDelete: db.prepare(`DELETE FROM horizon_goals WHERE id = ?`),
      getDeletedOlderThan: db.prepare(`
        SELECT id FROM horizon_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
          AND deletedAt < ?
      `),
      hardDeleteOlderThan: db.prepare(`
        DELETE FROM horizon_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
          AND deletedAt < ?
      `),
      addPurgedRecord: db.prepare(`
        INSERT OR REPLACE INTO purged_records (id, entity, purgedAt)
        VALUES (?, 'horizon_goal', ?)
      `),
      getLinkedTasks: db.prepare(`
        SELECT * FROM daily_goals
        WHERE horizonGoalId = ? AND deletedAt IS NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
        ORDER BY date DESC, CASE WHEN sortOrder IS NULL THEN 1 ELSE 0 END, sortOrder ASC
      `),
      getTaskById: db.prepare(`SELECT * FROM daily_goals WHERE id = ? AND deletedAt IS NULL`),
      setTaskHorizonLink: db.prepare(`
        UPDATE daily_goals SET horizonGoalId = ?, updatedAt = ?
        WHERE id = ? AND deletedAt IS NULL
      `),
      getRollupForRoot: db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?
          UNION
          SELECT h.id FROM horizon_goals h
          JOIN subtree s ON h.parentGoalId = s.id
          WHERE h.deletedAt IS NULL AND (h.carriedToPeriod IS NULL OR h.carriedToPeriod = '')
        ),
        direct_children AS (
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
          FROM horizon_goals
          WHERE parentGoalId = ? AND deletedAt IS NULL
            AND (carriedToPeriod IS NULL OR carriedToPeriod = '')
        ),
        linked_tasks AS (
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
          FROM daily_goals
          WHERE horizonGoalId IN (SELECT id FROM subtree)
            AND deletedAt IS NULL
            AND (carriedToDate IS NULL OR carriedToDate = '')
        ),
        distinct_logs AS (
          SELECT DISTINCT l.id, ${ENTRY_MINUTES_SQL} AS minutes
          FROM logs l
          JOIN log_goals lg ON lg.logId = l.id
          JOIN daily_goals g ON g.id = lg.goalId
          WHERE g.horizonGoalId IN (SELECT id FROM subtree)
            AND g.deletedAt IS NULL
        )
        SELECT
          (SELECT total FROM direct_children) AS directChildrenTotal,
          (SELECT COALESCE(done, 0) FROM direct_children) AS directChildrenDone,
          (SELECT total FROM linked_tasks) AS linkedTasksTotal,
          (SELECT COALESCE(done, 0) FROM linked_tasks) AS linkedTasksDone,
          (SELECT COALESCE(SUM(minutes), 0) FROM distinct_logs) AS loggedMinutes
      `)
    }
  }

  private toParams(goal: HorizonGoal): Record<string, unknown> {
    return {
      id: goal.id,
      horizon: goal.horizon,
      periodKey: goal.periodKey,
      title: goal.title,
      note: goal.note ?? null,
      status: goal.status,
      parentGoalId: goal.parentGoalId ?? null,
      groupTag: goal.groupTag ?? null,
      groupColor: goal.groupColor ?? null,
      sortOrder: goal.sortOrder ?? null,
      carriedFromPeriod: goal.carriedFromPeriod ?? null,
      carriedToPeriod: goal.carriedToPeriod ?? null,
      carriedFromGoalId: goal.carriedFromGoalId ?? null,
      createdAt: goal.createdAt,
      completedAt: goal.completedAt ?? null,
      reopenedAt: goal.reopenedAt ?? null,
      restoredAt: goal.restoredAt ?? null,
      updatedAt: goal.updatedAt ?? new Date().toISOString(),
      deletedAt: goal.deletedAt && goal.deletedAt.trim() !== '' ? goal.deletedAt : null
    }
  }

  private assertValidParent(childHorizon: Horizon, parentGoalId?: string): void {
    if (!parentGoalId) return
    const parent = this.stmts.getById.get(parentGoalId) as RawHorizonGoalRow | undefined
    if (!parent) {
      throw new Error(`Parent horizon goal "${parentGoalId}" not found`)
    }
    if (!canBeParentHorizon(childHorizon, parent.horizon)) {
      throw new Error(
        `Invalid parent horizon: "${childHorizon}" cannot link to "${parent.horizon}"`
      )
    }
  }

  private nextSortOrder(horizon: Horizon, periodKey: string): number {
    const row = this.stmts.getMaxSort.get(horizon, periodKey) as { maxSort: number | null }
    return (typeof row?.maxSort === 'number' ? row.maxSort : 0) + 1000
  }

  public getGoals(horizon: Horizon, periodKey: string, includeDeleted = false): HorizonGoal[] {
    const rows = (
      includeDeleted
        ? this.stmts.getByScopeIncludingDeleted.all(horizon, periodKey)
        : this.stmts.getByScope.all(horizon, periodKey)
    ) as RawHorizonGoalRow[]
    return rows.map(mapHorizonGoalRow)
  }

  public getAllGoals(): HorizonGoal[] {
    return (this.stmts.getAllActive.all() as RawHorizonGoalRow[]).map(mapHorizonGoalRow)
  }

  public getAllGoalsIncludingDeleted(): HorizonGoal[] {
    return (this.stmts.getAllIncludingDeleted.all() as RawHorizonGoalRow[]).map(mapHorizonGoalRow)
  }

  public getGoalById(id: string, includeDeleted = false): HorizonGoal | null {
    const row = (
      includeDeleted ? this.stmts.getByIdIncludingDeleted.get(id) : this.stmts.getById.get(id)
    ) as RawHorizonGoalRow | undefined
    return row ? mapHorizonGoalRow(row) : null
  }

  public getRollup(goalId: string): HorizonGoalRollup {
    const row = this.stmts.getRollupForRoot.get(goalId, goalId) as {
      directChildrenTotal: number
      directChildrenDone: number
      linkedTasksTotal: number
      linkedTasksDone: number
      loggedMinutes: number
    }
    return {
      directChildrenTotal: Number(row?.directChildrenTotal ?? 0),
      directChildrenDone: Number(row?.directChildrenDone ?? 0),
      linkedTasksTotal: Number(row?.linkedTasksTotal ?? 0),
      linkedTasksDone: Number(row?.linkedTasksDone ?? 0),
      loggedMinutes: Math.round(Number(row?.loggedMinutes ?? 0))
    }
  }

  public getGoalsWithRollup(horizon: Horizon, periodKey: string): HorizonGoalWithRollup[] {
    return this.getGoals(horizon, periodKey).map((goal) => ({
      ...goal,
      rollup: this.getRollup(goal.id)
    }))
  }

  public addGoal(payload: AddHorizonGoalPayload, id?: string): HorizonGoal {
    if (!isValidPeriodKey(payload.horizon, payload.periodKey)) {
      throw new Error(`Invalid ${payload.horizon} period key: "${payload.periodKey}"`)
    }
    const title = payload.title.trim()
    if (!title) throw new Error('Horizon goal title is required')
    const parentGoalId = payload.parentGoalId?.trim() || undefined
    this.assertValidParent(payload.horizon, parentGoalId)

    const now = new Date().toISOString()
    const status: HorizonGoalStatus = payload.status ?? 'planned'
    const goal: HorizonGoal = {
      id: id ?? randomUUID(),
      horizon: payload.horizon,
      periodKey: payload.periodKey,
      title,
      note: payload.note?.trim() || undefined,
      status,
      parentGoalId,
      groupTag: payload.groupTag?.trim() || undefined,
      groupColor: payload.groupColor || undefined,
      sortOrder: payload.sortOrder ?? this.nextSortOrder(payload.horizon, payload.periodKey),
      createdAt: now,
      completedAt: status === 'done' ? now : undefined,
      updatedAt: now
    }

    this.stmts.insert.run(this.toParams(goal))
    this.callbacks?.markDirtyHorizonGoals()
    return goal
  }

  public updateGoal(goal: HorizonGoal): HorizonGoal {
    const existingRow = this.stmts.getByIdIncludingDeleted.get(goal.id) as
      RawHorizonGoalRow | undefined
    if (!existingRow) throw new Error(`Horizon goal "${goal.id}" not found`)
    const existing = mapHorizonGoalRow(existingRow)

    const horizon = goal.horizon ?? existing.horizon
    const periodKey = goal.periodKey ?? existing.periodKey
    if (!isValidPeriodKey(horizon, periodKey)) {
      throw new Error(`Invalid ${horizon} period key: "${periodKey}"`)
    }
    const title = (goal.title !== undefined ? goal.title : existing.title).trim()
    if (!title) throw new Error('Horizon goal title is required')

    const parentGoalId =
      goal.parentGoalId !== undefined
        ? goal.parentGoalId?.trim() || undefined
        : existing.parentGoalId
    this.assertValidParent(horizon, parentGoalId)

    const now = new Date().toISOString()
    const status: HorizonGoalStatus = goal.status ?? existing.status
    const wasDone = existing.status === 'done'
    const completedAt =
      status === 'done' ? goal.completedAt || existing.completedAt || now : undefined

    let reopenedAt = existing.reopenedAt
    if (wasDone && status !== 'done') {
      const candidates = [existing.completedAt, existing.updatedAt]
        .map((iso) => Date.parse(iso ?? '') + 1)
        .filter((t) => !Number.isNaN(t))
      reopenedAt = new Date(Math.max(Date.parse(now), ...candidates)).toISOString()
    }

    const updated: HorizonGoal = {
      ...existing,
      ...goal,
      horizon,
      periodKey,
      title,
      note: goal.note !== undefined ? goal.note?.trim() || undefined : existing.note,
      status,
      parentGoalId,
      groupTag:
        goal.groupTag !== undefined ? goal.groupTag?.trim() || undefined : existing.groupTag,
      groupColor:
        goal.groupColor !== undefined ? goal.groupColor || undefined : existing.groupColor,
      sortOrder: goal.sortOrder ?? existing.sortOrder,
      completedAt,
      reopenedAt,
      deletedAt: existing.deletedAt,
      restoredAt: existing.restoredAt,
      carriedToPeriod: existing.carriedToPeriod,
      updatedAt: now
    }

    this.stmts.update.run(this.toParams(updated))
    this.callbacks?.markDirtyHorizonGoals()
    return updated
  }

  public upsertGoals(goals: HorizonGoal[]): void {
    const tx = this.db.transaction((items: HorizonGoal[]) => {
      for (const goal of items) {
        this.stmts.upsert.run(this.toParams(goal))
      }
    })
    tx(goals)
  }

  public relinkReferences(goals: HorizonGoal[]): void {
    const tx = this.db.transaction((items: HorizonGoal[]) => {
      for (const goal of items) {
        if (goal.parentGoalId) {
          this.stmts.relinkParent.run({ id: goal.id, parentId: goal.parentGoalId })
        }
        if (goal.carriedFromGoalId) {
          this.stmts.relinkCarried.run({ id: goal.id, carriedFromId: goal.carriedFromGoalId })
        }
      }
    })
    tx(goals)
  }

  public carryGoal(goalId: string, toPeriodKey: string): HorizonGoal {
    const sourceRow = this.stmts.getById.get(goalId) as RawHorizonGoalRow | undefined
    if (!sourceRow) throw new Error(`Horizon goal "${goalId}" not found`)
    const source = mapHorizonGoalRow(sourceRow)

    if (source.horizon === 'life') {
      throw new Error('Life goals cannot be carried forward')
    }
    if (!isValidPeriodKey(source.horizon, toPeriodKey)) {
      throw new Error(`Invalid ${source.horizon} period key: "${toPeriodKey}"`)
    }
    if (comparePeriodKeys(source.horizon, toPeriodKey, source.periodKey) <= 0) {
      throw new Error(
        `Carry target "${toPeriodKey}" must be strictly later than "${source.periodKey}"`
      )
    }

    const existingTarget = this.stmts.getCarriedTarget.get(goalId, toPeriodKey) as
      RawHorizonGoalRow | undefined
    if (existingTarget) return mapHorizonGoalRow(existingTarget)

    const now = new Date().toISOString()
    const carried: HorizonGoal = {
      id: randomUUID(),
      horizon: source.horizon,
      periodKey: toPeriodKey,
      title: source.title,
      note: source.note,
      status: source.status === 'in_progress' ? 'in_progress' : 'planned',
      parentGoalId: source.parentGoalId,
      groupTag: source.groupTag,
      groupColor: source.groupColor,
      sortOrder: this.nextSortOrder(source.horizon, toPeriodKey),
      carriedFromPeriod: source.periodKey,
      carriedFromGoalId: source.id,
      createdAt: now,
      updatedAt: now
    }

    this.db.transaction(() => {
      this.stmts.insert.run(this.toParams(carried))
      this.stmts.markCarried.run(toPeriodKey, now, source.id)
    })()

    this.callbacks?.markDirtyHorizonGoals()
    return carried
  }

  public reopenGoal(
    goalId: string,
    nextStatus: Exclude<HorizonGoalStatus, 'done'> = 'in_progress'
  ): HorizonGoal {
    const existing = this.getGoalById(goalId)
    if (!existing) throw new Error(`Horizon goal "${goalId}" not found`)
    return this.updateGoal({ ...existing, status: nextStatus, completedAt: undefined })
  }

  public softDeleteGoal(id: string): boolean {
    const now = new Date().toISOString()
    const changed = this.stmts.softDelete.run(now, now, id).changes > 0
    if (changed) this.callbacks?.markDirtyHorizonGoals()
    return changed
  }

  public getDeletedGoals(): HorizonGoal[] {
    return (this.stmts.getDeleted.all() as RawHorizonGoalRow[]).map(mapHorizonGoalRow)
  }

  public restoreGoal(id: string): HorizonGoal | null {
    const now = new Date().toISOString()
    if (this.stmts.restore.run(now, now, id).changes === 0) return null
    this.callbacks?.markDirtyHorizonGoals()
    return this.getGoalById(id)
  }

  public hardDeleteGoal(id: string): boolean {
    const existing = this.stmts.getByIdIncludingDeleted.get(id) as RawHorizonGoalRow | undefined
    if (!existing || !existing.deletedAt) return false
    const now = new Date().toISOString()
    const deleted = this.db.transaction(() => {
      this.stmts.addPurgedRecord.run(id, now)
      return this.stmts.hardDelete.run(id).changes > 0
    })()
    if (deleted) {
      this.callbacks?.markDirtyHorizonGoals()
      this.callbacks?.markDirtyPurged()
    }
    return deleted
  }

  public purgeSoftDeletedOlderThan(days = 30): number {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    const now = new Date().toISOString()
    const oldRows = this.stmts.getDeletedOlderThan.all(cutoff) as { id: string }[]
    if (oldRows.length === 0) return 0
    const count = this.db.transaction(() => {
      for (const row of oldRows) {
        this.stmts.addPurgedRecord.run(row.id, now)
      }
      return this.stmts.hardDeleteOlderThan.run(cutoff).changes
    })()
    if (count > 0) {
      this.callbacks?.markDirtyHorizonGoals()
      this.callbacks?.markDirtyPurged()
      logger.info('db', `Purged ${count} horizon goals deleted more than ${days} days ago`)
    }
    return count
  }

  public getLinkedTasks(horizonGoalId: string): Task[] {
    const rows = this.stmts.getLinkedTasks.all(horizonGoalId) as (Task & {
      sortOrder: number | null
    })[]
    return rows.map(mapGoalRow)
  }

  public setTaskHorizonLink(taskId: string, horizonGoalId: string | null): Task {
    const taskRow = this.stmts.getTaskById.get(taskId) as
      (Task & { sortOrder: number | null }) | undefined
    if (!taskRow) throw new Error(`Goal with ID "${taskId}" not found`)

    const normalizedLink = horizonGoalId?.trim() || null
    if (normalizedLink && !this.getGoalById(normalizedLink)) {
      throw new Error(`Horizon goal "${normalizedLink}" not found`)
    }

    const now = new Date().toISOString()
    this.stmts.setTaskHorizonLink.run(normalizedLink, now, taskId)
    this.callbacks?.markDirtyGoalDate?.(taskRow.date)
    return {
      ...mapGoalRow(taskRow),
      horizonGoalId: normalizedLink ?? undefined,
      updatedAt: now
    }
  }
}
