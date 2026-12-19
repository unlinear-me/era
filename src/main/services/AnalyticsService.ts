import type Database from 'better-sqlite3'
import {
  type LogEntry,
  type DayReviewData,
  type GoalBreakdown,
  type HeatmapBreakdown
} from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { type GoalsRepository } from '../repositories/GoalsRepository'
import { type LogsRepository } from '../repositories/LogsRepository'
import { type SettingsRepository } from '../repositories/SettingsRepository'
import { logger } from '../platform/logger'
import { focusMinutesOf } from '@shared/logMinutes'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function assertValidDate(date: string, label = 'date'): void {
  if (!DATE_RE.test(date)) {
    throw new Error(`Invalid ${label}: "${date}" — expected YYYY-MM-DD`)
  }
}

/** The focus minutes an entry counts, as `focusMinutesOf()` reads them. Keep the two in line. */
export const ENTRY_MINUTES_SQL = `(CASE
  WHEN l.activityType = 'break' THEN 0
  WHEN l.productiveMinutes IS NOT NULL THEN MAX(0, l.productiveMinutes)
  WHEN l.activityType = 'productive' THEN MAX(0, COALESCE(l.durationMinutes, 0))
  ELSE 0
END)`

export class AnalyticsService {
  private db: Database.Database
  private goalsRepo: GoalsRepository
  private logsRepo: LogsRepository
  private settingsRepo: SettingsRepository
  private cachedGoalMinutesMap: Record<string, number> | null = null

  public stmts: {
    getGoalCumulativeMinutesAll: Database.Statement
    getGoalCumulativeMinutesScoped: Database.Statement
    getHeatmapGoalsAgg: Database.Statement
    getHeatmapGoalsSinceAgg: Database.Statement
  }

  constructor(
    db: Database.Database,
    goalsRepo: GoalsRepository,
    logsRepo: LogsRepository,
    settingsRepo: SettingsRepository
  ) {
    this.db = db
    this.goalsRepo = goalsRepo
    this.logsRepo = logsRepo
    this.settingsRepo = settingsRepo

    this.stmts = {
      getGoalCumulativeMinutesAll: db.prepare(`
        WITH RECURSIVE goal_tree(root_id, current_id, depth) AS (
          SELECT id AS root_id, id AS current_id, 0 AS depth
          FROM daily_goals
          WHERE deletedAt IS NULL
          UNION
          SELECT DISTINCT goalId AS root_id, goalId AS current_id, 0 AS depth
          FROM logs
          WHERE goalId IS NOT NULL AND TRIM(goalId) != ''
          UNION ALL
          SELECT gt.root_id, g.carriedFromGoalId AS current_id, gt.depth + 1
          FROM daily_goals g
          JOIN goal_tree gt ON g.id = gt.current_id
          WHERE g.carriedFromGoalId IS NOT NULL AND TRIM(g.carriedFromGoalId) != ''
            AND gt.depth < 50
        ),
        unique_tree AS (
          SELECT DISTINCT root_id, current_id FROM goal_tree
        )
        SELECT 
          gt.root_id AS goalId,
          ROUND(COALESCE(SUM(
            1.0 * ${ENTRY_MINUTES_SQL} / CASE
              WHEN l.goalIds IS NOT NULL AND json_valid(l.goalIds) AND json_array_length(l.goalIds) > 1
                THEN json_array_length(l.goalIds)
              ELSE 1
            END
          ), 0)) AS totalMinutes
        FROM unique_tree gt
        JOIN log_goals lg ON lg.goalId = gt.current_id
        JOIN logs l ON l.id = lg.logId
        GROUP BY gt.root_id
      `),
      getGoalCumulativeMinutesScoped: db.prepare(`
        WITH RECURSIVE goal_tree(root_id, current_id, depth) AS (
          SELECT value AS root_id, value AS current_id, 0 AS depth
          FROM json_each(?)
          UNION ALL
          SELECT gt.root_id, g.carriedFromGoalId AS current_id, gt.depth + 1
          FROM daily_goals g
          JOIN goal_tree gt ON g.id = gt.current_id
          WHERE g.carriedFromGoalId IS NOT NULL AND TRIM(g.carriedFromGoalId) != ''
            AND gt.depth < 50
        ),
        unique_tree AS (
          SELECT DISTINCT root_id, current_id FROM goal_tree
        )
        SELECT 
          gt.root_id AS goalId,
          ROUND(COALESCE(SUM(
            1.0 * ${ENTRY_MINUTES_SQL} / CASE
              WHEN l.goalIds IS NOT NULL AND json_valid(l.goalIds) AND json_array_length(l.goalIds) > 1
                THEN json_array_length(l.goalIds)
              ELSE 1
            END
          ), 0)) AS totalMinutes
        FROM unique_tree gt
        JOIN log_goals lg ON lg.goalId = gt.current_id
        JOIN logs l ON l.id = lg.logId
        GROUP BY gt.root_id
      `),
      getHeatmapGoalsAgg: db.prepare(`
        SELECT COALESCE(effectiveDate, date) AS effectiveDate, COUNT(id) as count
        FROM daily_goals
        WHERE deletedAt IS NULL AND status = 'done'
        GROUP BY COALESCE(effectiveDate, date)
      `),
      getHeatmapGoalsSinceAgg: db.prepare(`
        SELECT COALESCE(effectiveDate, date) AS effectiveDate, COUNT(id) as count
        FROM daily_goals
        WHERE deletedAt IS NULL AND status = 'done'
          AND (effectiveDate >= ? OR (effectiveDate IS NULL AND date >= ?))
        GROUP BY COALESCE(effectiveDate, date)
      `)
    }
  }

  public invalidateGoalMinutesCache(): void {
    this.cachedGoalMinutesMap = null
  }

  public async getGoalLoggedMinutesMap(targetGoalIds?: string[]): Promise<Record<string, number>> {
    if (this.cachedGoalMinutesMap) {
      if (targetGoalIds && targetGoalIds.length > 0) {
        const scoped: Record<string, number> = {}
        for (const id of targetGoalIds) {
          scoped[id] = this.cachedGoalMinutesMap[id] || 0
        }
        return scoped
      }
      return { ...this.cachedGoalMinutesMap }
    }

    if (targetGoalIds && targetGoalIds.length > 0) {
      const rows = this.stmts.getGoalCumulativeMinutesScoped.all(JSON.stringify(targetGoalIds)) as {
        goalId: string
        totalMinutes: number
      }[]

      const scoped: Record<string, number> = {}
      for (const id of targetGoalIds) {
        scoped[id] = 0
      }
      for (const row of rows) {
        scoped[row.goalId] = Math.max(0, Math.round(row.totalMinutes))
      }
      return scoped
    }

    const rows = this.stmts.getGoalCumulativeMinutesAll.all() as {
      goalId: string
      totalMinutes: number
    }[]

    const resultMap: Record<string, number> = {}
    for (const row of rows) {
      resultMap[row.goalId] = Math.max(0, Math.round(row.totalMinutes))
    }

    this.cachedGoalMinutesMap = resultMap
    return { ...resultMap }
  }

  /** As ENTRY_MINUTES_SQL counts it, so a task's total and its day's total agree. */
  public productiveMinutes(log: LogEntry): number {
    return Math.round(focusMinutesOf(log))
  }

  /** Today is reviewed as its board unless `ownTasksOnly` asks for the day's own tasks. */
  public async getDayReview(
    date: string,
    options: { ownTasksOnly?: boolean } = {}
  ): Promise<DayReviewData> {
    if (!this.db || !this.db.open) {
      return {
        date,
        goals: [],
        logs: [],
        totalProductiveMinutes: 0,
        goalBreakdown: [],
        otherProductiveMinutes: 0,
        unclassifiedLogs: []
      }
    }
    assertValidDate(date)
    const today = this.settingsRepo.getTodayDate()
    const isBoard = date === today && !options.ownTasksOnly
    const [dayGoals, logs] = await Promise.all([
      isBoard ? this.goalsRepo.getBoardGoals(date) : this.goalsRepo.getDayReviewGoals(date),
      this.logsRepo.getLogs(date)
    ])
    const goalMap = new Map<string, GoalBreakdown>()
    const relevantGoalsMap = new Map<string, Task>()

    for (const goal of dayGoals) {
      goalMap.set(goal.id, {
        goalId: goal.id,
        title: goal.title,
        productiveMinutes: 0,
        logs: [],
        status: goal.status
      })
      relevantGoalsMap.set(goal.id, goal)
    }

    let otherProductiveMinutes = 0
    let totalProductiveMinutes = 0
    const unclassifiedLogs: LogEntry[] = []

    // A check-in for several tasks shares its time between them, as the per-task totals do
    const goalIdsOf = (log: LogEntry): string[] =>
      log.goalIds && log.goalIds.length > 1 ? log.goalIds : log.goalId ? [log.goalId] : []

    const missingGoalIds = Array.from(
      new Set(logs.flatMap(goalIdsOf).filter((id) => !goalMap.has(id)))
    )

    const resolvedMissingGoals = new Map<string, Task>()
    if (missingGoalIds.length > 0) {
      const missingGoals = await this.goalsRepo.getGoalsByIds(missingGoalIds)
      for (const goal of missingGoals) {
        resolvedMissingGoals.set(goal.id, goal)
      }
    }

    for (const log of logs) {
      const pm = this.productiveMinutes(log)
      totalProductiveMinutes += pm
      if (!log.activityType) unclassifiedLogs.push(log)

      const ids = goalIdsOf(log)
      if (ids.length === 0) {
        otherProductiveMinutes += pm
        continue
      }
      const share = pm / ids.length
      for (const id of ids) {
        const existing = goalMap.get(id)
        if (existing) {
          existing.logs.push(log)
          existing.productiveMinutes += share
          continue
        }
        const srcGoal = resolvedMissingGoals.get(id)
        // A shared entry's title names every task, so only a single-task entry can name this one
        const effectiveTitle =
          (ids.length === 1 ? log.goalTitle : undefined) || srcGoal?.title || 'Unknown task'
        // A task that no longer exists keeps its time but never counts as done
        if (srcGoal) relevantGoalsMap.set(srcGoal.id, srcGoal)

        goalMap.set(id, {
          goalId: id,
          title: effectiveTitle,
          productiveMinutes: share,
          logs: [log],
          status: srcGoal?.status ?? 'planned'
        })
      }
    }

    const goalBreakdown = Array.from(goalMap.values()).map((g) => ({
      ...g,
      productiveMinutes: Math.round(g.productiveMinutes)
    }))

    const dayGoalsList = Array.from(relevantGoalsMap.values())

    return {
      date,
      goals: dayGoalsList,
      logs,
      totalProductiveMinutes,
      goalBreakdown,
      otherProductiveMinutes,
      unclassifiedLogs
    }
  }

  public async getHeatmapBreakdown(startDate?: string): Promise<Record<string, HeatmapBreakdown>> {
    const result: Record<string, HeatmapBreakdown> = {}
    if (!this.db || !this.db.open) {
      return result
    }
    try {
      const logRows = (
        startDate
          ? this.logsRepo.stmts.getHeatmapLogsSince.all(startDate)
          : this.logsRepo.stmts.getHeatmapLogs.all()
      ) as { date: string; count: number; focusMinutes: number }[]
      for (const row of logRows) {
        if (DATE_RE.test(row.date)) {
          if (!result[row.date]) {
            result[row.date] = { sessions: 0, completedGoals: 0, total: 0, focusMinutes: 0 }
          }
          result[row.date].sessions += row.count
          result[row.date].total += row.count
          result[row.date].focusMinutes += row.focusMinutes || 0
        }
      }

      const goalRows = (
        startDate
          ? this.stmts.getHeatmapGoalsSinceAgg.all(startDate, startDate)
          : this.stmts.getHeatmapGoalsAgg.all()
      ) as {
        effectiveDate: string
        count: number
      }[]
      for (const row of goalRows) {
        if (DATE_RE.test(row.effectiveDate)) {
          if (!result[row.effectiveDate]) {
            result[row.effectiveDate] = {
              sessions: 0,
              completedGoals: 0,
              total: 0,
              focusMinutes: 0
            }
          }
          result[row.effectiveDate].completedGoals += row.count
          result[row.effectiveDate].total += row.count
        }
      }
    } catch (error) {
      logger.error('db', 'Failed to generate heatmap breakdown:', error)
    }
    return result
  }
}
