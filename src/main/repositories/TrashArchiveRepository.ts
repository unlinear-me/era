import type Database from 'better-sqlite3'
import { mapGoalRow } from './goalRow'
import { type Task } from '@shared/types/task'
import type { PurgedRecord } from './types'
import { type LogsRepository } from './LogsRepository'
import { logger } from '../platform/logger'
import { skipStagesOfPurgedGoals } from './LearningRepository'

interface TrashDirtyCallbacks {
  markDirtyGoalDate: (date: string) => void
  markDirtyPurged: () => void
  markDirtyLearning?: () => void
  invalidateMinutesCache?: () => void
}

type GoalRow = Task & { sortOrder: number | null }

/** The search text matched as typed: `%` and `_` are not wildcards. Pairs with ESCAPE '!'. */
const escapeLike = (text: string): string => text.replace(/[!%_]/g, '!$&')

export class TrashArchiveRepository {
  private db: Database.Database
  private logsRepo: LogsRepository
  private callbacks?: TrashDirtyCallbacks

  public stmts: {
    getGoalByIdIncludingDeleted: Database.Statement
    getDeletedGoals: Database.Statement
    getDeletedGoalsCount: Database.Statement
    searchDeletedGoals: Database.Statement
    searchDeletedGoalsCount: Database.Statement
    getAllDeletedGoalsForPurge: Database.Statement
    restoreDailyGoal: Database.Statement
    hardDeleteDailyGoal: Database.Statement
    emptyTrashDailyGoals: Database.Statement
    deleteGoalById: Database.Statement
    getDeletedDailyGoalsOlderThan: Database.Statement
    hardDeleteDailyGoalsOlderThan: Database.Statement
    addPurgedRecord: Database.Statement
    getPurgedAmong: Database.Statement
    getPurgedRecords: Database.Statement
  }

  constructor(db: Database.Database, logsRepo: LogsRepository, callbacks?: TrashDirtyCallbacks) {
    this.db = db
    this.logsRepo = logsRepo
    this.callbacks = callbacks

    this.stmts = {
      getGoalByIdIncludingDeleted: this.db.prepare(`
        SELECT * FROM daily_goals WHERE id = ?
      `),
      getDeletedGoals: this.db.prepare(`
        SELECT * FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
        ORDER BY deletedAt DESC
        LIMIT ? OFFSET ?
      `),
      getDeletedGoalsCount: this.db.prepare(`
        SELECT COUNT(*) as count FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
      `),
      searchDeletedGoals: this.db.prepare(`
        SELECT * FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
          AND (
            title LIKE ? ESCAPE '!' OR
            date LIKE ? ESCAPE '!' OR
            COALESCE(groupTag, '') LIKE ? ESCAPE '!' OR
            COALESCE(note, '') LIKE ? ESCAPE '!'
          )
        ORDER BY deletedAt DESC
        LIMIT ? OFFSET ?
      `),
      searchDeletedGoalsCount: this.db.prepare(`
        SELECT COUNT(*) as count FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
          AND (
            title LIKE ? ESCAPE '!' OR
            date LIKE ? ESCAPE '!' OR
            COALESCE(groupTag, '') LIKE ? ESCAPE '!' OR
            COALESCE(note, '') LIKE ? ESCAPE '!'
          )
      `),
      getAllDeletedGoalsForPurge: this.db.prepare(`
        SELECT id, title, date FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
      `),
      // Only what is in the trash: a carried original lives on as its copy
      restoreDailyGoal: this.db.prepare(`
        UPDATE daily_goals
        SET deletedAt = NULL, updatedAt = ?, restoredAt = ?
        WHERE id = ? AND deletedAt IS NOT NULL AND (carriedToDate IS NULL OR carriedToDate = '')
      `),
      hardDeleteDailyGoal: this.db.prepare(`
        DELETE FROM daily_goals WHERE id = ?
      `),
      emptyTrashDailyGoals: this.db.prepare(`
        DELETE FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
      `),
      deleteGoalById: this.db.prepare(`
        DELETE FROM daily_goals WHERE id = ?
      `),
      getDeletedDailyGoalsOlderThan: this.db.prepare(`
        SELECT id, title, date FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
          AND deletedAt < ?
      `),
      hardDeleteDailyGoalsOlderThan: this.db.prepare(`
        DELETE FROM daily_goals
        WHERE deletedAt IS NOT NULL
          AND (carriedToDate IS NULL OR carriedToDate = '')
          AND deletedAt < ?
      `),
      addPurgedRecord: this.db.prepare(`
        INSERT OR REPLACE INTO purged_records (id, entity, purgedAt)
        VALUES (?, ?, ?)
      `),
      getPurgedAmong: this.db.prepare(`
        SELECT id FROM purged_records WHERE id IN (SELECT value FROM json_each(?))
      `),
      getPurgedRecords: this.db.prepare(`
        SELECT id, entity, purgedAt FROM purged_records
      `)
    }
  }

  /** Lets the learning tracks of these tasks go on before the tasks are deleted for good. */
  private skipLearningStages(goalIds: string[]): void {
    if (skipStagesOfPurgedGoals(this.db, goalIds) > 0) this.callbacks?.markDirtyLearning?.()
  }

  public async getDeletedGoals(limit = 100, offset = 0, query?: string): Promise<Task[]> {
    const trimmed = query?.trim()
    let rows: GoalRow[]
    if (trimmed) {
      const pattern = `%${escapeLike(trimmed)}%`
      rows = this.stmts.searchDeletedGoals.all(
        pattern,
        pattern,
        pattern,
        pattern,
        limit,
        offset
      ) as GoalRow[]
    } else {
      rows = this.stmts.getDeletedGoals.all(limit, offset) as GoalRow[]
    }
    return rows.map((r) => mapGoalRow(r))
  }

  public async getDeletedGoalsCount(query?: string): Promise<number> {
    const trimmed = query?.trim()
    if (trimmed) {
      const pattern = `%${escapeLike(trimmed)}%`
      const row = this.stmts.searchDeletedGoalsCount.get(pattern, pattern, pattern, pattern) as
        { count: number } | undefined
      return row?.count ?? 0
    }
    const row = this.stmts.getDeletedGoalsCount.get() as { count: number } | undefined
    return row?.count ?? 0
  }

  public async restoreGoal(goalId: string): Promise<Task | null> {
    const existing = this.stmts.getGoalByIdIncludingDeleted.get(goalId) as GoalRow | undefined
    if (!existing) return null
    const now = new Date().toISOString()
    if (this.stmts.restoreDailyGoal.run(now, now, goalId).changes === 0) return null
    this.callbacks?.invalidateMinutesCache?.()
    this.callbacks?.markDirtyGoalDate(existing.date)
    return { ...mapGoalRow(existing), deletedAt: undefined, updatedAt: now, restoredAt: now }
  }

  public async restoreGoals(goalIds: string[]): Promise<Task[]> {
    if (goalIds.length === 0) return []
    const now = new Date().toISOString()
    const restored: Task[] = []
    const affectedDates = new Set<string>()

    const tx = this.db.transaction(() => {
      for (const id of goalIds) {
        const existing = this.stmts.getGoalByIdIncludingDeleted.get(id) as GoalRow | undefined
        if (!existing) continue
        if (this.stmts.restoreDailyGoal.run(now, now, id).changes === 0) continue
        if (existing.date) {
          affectedDates.add(existing.date)
        }
        restored.push({
          ...mapGoalRow(existing),
          deletedAt: undefined,
          updatedAt: now,
          restoredAt: now
        })
      }
    })
    tx()

    this.callbacks?.invalidateMinutesCache?.()
    affectedDates.forEach((d) => {
      this.callbacks?.markDirtyGoalDate(d)
    })
    return restored
  }

  public async hardDeleteGoal(goalId: string): Promise<{ success: boolean; date?: string }> {
    const existing = this.stmts.getGoalByIdIncludingDeleted.get(goalId) as
      { title?: string; date?: string; deletedAt?: string } | undefined
    if (!existing || !existing.deletedAt) return { success: false }
    const now = new Date().toISOString()
    const result = this.db.transaction(() => {
      this.skipLearningStages([goalId])
      this.stmts.addPurgedRecord.run(goalId, 'daily_goals', now)
      if (existing.title) {
        this.logsRepo.stmts.backfillLogGoalTitle.run(existing.title, goalId)
      }
      return this.stmts.hardDeleteDailyGoal.run(goalId)
    })()
    this.callbacks?.invalidateMinutesCache?.()
    if (existing.date) {
      this.callbacks?.markDirtyGoalDate(existing.date)
    }
    this.callbacks?.markDirtyPurged()
    return { success: result.changes > 0, date: existing.date }
  }

  public async emptyTrash(): Promise<{ count: number; affectedDates: string[] }> {
    const deletedGoals = this.stmts.getAllDeletedGoalsForPurge.all() as {
      id: string
      title?: string
      date?: string
    }[]
    const affectedDates = new Set<string>()
    const now = new Date().toISOString()
    const tx = this.db.transaction((goals: { id: string; title?: string; date?: string }[]) => {
      this.skipLearningStages(goals.map((g) => g.id))
      for (const g of goals) {
        if (g.date) affectedDates.add(g.date)
        this.stmts.addPurgedRecord.run(g.id, 'daily_goals', now)
        if (g.title) {
          this.logsRepo.stmts.backfillLogGoalTitle.run(g.title, g.id)
        }
      }
      return this.stmts.emptyTrashDailyGoals.run().changes
    })
    const count = tx(deletedGoals)
    if (count > 0) {
      this.callbacks?.invalidateMinutesCache?.()
    }
    for (const d of affectedDates) {
      this.callbacks?.markDirtyGoalDate(d)
    }
    if (count > 0) {
      this.callbacks?.markDirtyPurged()
    }
    return { count, affectedDates: Array.from(affectedDates) }
  }

  /**
   * Which of these ids were purged. Looked up by key, so the cost follows the ids asked about,
   * not the purge history, which is kept for good.
   */
  public getPurgedAmong(ids: Iterable<string>): Set<string> {
    const list = [...new Set(ids)]
    if (list.length === 0) return new Set()
    const rows = this.stmts.getPurgedAmong.all(JSON.stringify(list)) as { id: string }[]
    return new Set(rows.map((r) => r.id))
  }

  public async getPurgedRecords(): Promise<PurgedRecord[]> {
    return this.stmts.getPurgedRecords.all() as PurgedRecord[]
  }

  /**
   * Records purges of tasks and horizon goals; ones from another device also delete the records
   * here. Returns how many. Logs are permanent, so a purge record for anything else is ignored.
   */
  public async setPurgedRecords(records: PurgedRecord[], fromSync = false): Promise<number> {
    const allowed = records.filter((r) => r.entity === 'daily_goals' || r.entity === 'horizon_goal')
    const deleteHorizonGoalById = this.db.prepare(`DELETE FROM horizon_goals WHERE id = ?`)
    const tx = this.db.transaction((items: PurgedRecord[]): number => {
      const taskIds = items.filter((r) => r.entity === 'daily_goals').map((r) => r.id)
      if (fromSync && taskIds.length > 0) this.skipLearningStages(taskIds)
      let deleted = 0
      for (const r of items) {
        this.stmts.addPurgedRecord.run(r.id, r.entity, r.purgedAt)
        if (fromSync) {
          deleted +=
            r.entity === 'horizon_goal'
              ? deleteHorizonGoalById.run(r.id).changes
              : this.stmts.deleteGoalById.run(r.id).changes
        }
      }
      return deleted
    })
    return tx(allowed)
  }

  /** Deletes tasks that have been in the trash for longer than `days`. Logs are never purged. */
  public async purgeSoftDeletedRecordsOlderThan(days = 30): Promise<{ dailyGoals: number }> {
    const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    const now = new Date().toISOString()

    const oldGoals = this.stmts.getDeletedDailyGoalsOlderThan.all(cutoffDate) as {
      id: string
      title?: string
      date: string
    }[]

    const tx = this.db.transaction(() => {
      this.skipLearningStages(oldGoals.map((g) => g.id))
      for (const g of oldGoals) {
        this.stmts.addPurgedRecord.run(g.id, 'daily_goals', now)
        if (g.title) {
          this.logsRepo.stmts.backfillLogGoalTitle.run(g.title, g.id)
        }
      }
      return { dailyGoals: this.stmts.hardDeleteDailyGoalsOlderThan.run(cutoffDate).changes }
    })

    const result = tx()
    if (result.dailyGoals > 0) {
      for (const g of oldGoals) {
        if (g.date) this.callbacks?.markDirtyGoalDate(g.date)
      }
    }
    if (result.dailyGoals > 0) {
      this.callbacks?.invalidateMinutesCache?.()
      this.callbacks?.markDirtyPurged()
      logger.info('db', `Purged ${result.dailyGoals} tasks deleted more than ${days} days ago`)
    }
    return result
  }
}
