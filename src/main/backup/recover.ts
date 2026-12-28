import crypto from 'crypto'
import type Database from 'better-sqlite3'
import type { DataManager } from '../db/dataManager'
import { parseJsonList } from '../repositories/LogsRepository'
import type { BackupRecoveryCounts, SyncTarget } from '@shared/types/sync'
import { assertCompatibleSchemaVersion } from '../db/databaseSchema'
import type {
  LearningItem,
  LearningOffer,
  LearningQuestion,
  LearningReview
} from '@shared/types/learning'
import type { HorizonGoal } from '@shared/types/horizonGoal'
import type { LogEntry } from '@shared/types/log'
import type { Task } from '@shared/types/task'
import { OUTLIVE_DELETION_MS } from '../sync/syncUtils'

type Row = { id: string; updatedAt?: string; deletedAt?: string | null }
type LogRow = LogEntry & { date: string }

type TableName = 'learning_items' | 'learning_offers' | 'horizon_goals' | 'daily_goals'

interface RecoveryPlan {
  learning_items: LearningItem[]
  learning_questions: LearningQuestion[]
  learning_reviews: LearningReview[]
  learning_offers: LearningOffer[]
  horizon_goals: HorizonGoal[]
  daily_goals: Task[]
  logs: LogRow[]
  groupColors: { tag: string; color: string }[]
  /** Logs that are still present but lost the goal that is being recovered. */
  relinkLogs: { id: string; goalId: string }[]
}

/**
 * The id a permanently deleted record comes back with. Its old id stays on the purge list, which
 * every device uses to delete it again. Derived, so that recovering twice or on two devices does
 * not create two copies.
 */
function successorId(id: string, purgedAt: string): string {
  const hex = crypto.createHash('sha256').update(`recovered:${id}:${purgedAt}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

/** Finds records that are active in the snapshot but missing or deleted locally. */
function planRecovery(
  db: Database.Database,
  snapshot: Database.Database,
  now: number,
  includeNewer = false
): RecoveryPlan {
  assertCompatibleSchemaVersion(snapshot)
  const purged = new Map(
    (
      db.prepare('SELECT id, purgedAt FROM purged_records').all() as {
        id: string
        purgedAt: string
      }[]
    ).map((r) => [r.id, r.purgedAt])
  )
  const currentId = (id: string): string => {
    let result = id
    for (let i = 0; i < 100; i++) {
      const purgedAt = purged.get(result)
      if (purgedAt === undefined) break
      result = successorId(result, purgedAt)
    }
    return result
  }
  const ref = (id?: string | null): string | undefined => (id ? currentId(id) : undefined)

  // The task lives on as the copy on its new day
  const findLiveCopy = db.prepare(`
    WITH RECURSIVE copies(id) AS (
      SELECT id FROM daily_goals WHERE carriedFromGoalId = ?
      UNION SELECT g.id FROM daily_goals g JOIN copies c ON g.carriedFromGoalId = c.id
    )
    SELECT 1 FROM daily_goals WHERE deletedAt IS NULL AND id IN (SELECT id FROM copies)`)

  const missing = <T extends Row>(table: TableName): T[] => {
    const getLocal = db.prepare(`SELECT deletedAt, updatedAt FROM ${table} WHERE id = ?`)
    const rows = snapshot.prepare(`SELECT * FROM ${table} WHERE deletedAt IS NULL`).all() as T[]
    return rows.flatMap((row) => {
      const id = currentId(row.id)
      const local = getLocal.get(id) as
        { deletedAt: string | null; updatedAt: string | null } | undefined
      if (local && !local.deletedAt) {
        const isNewer = Date.parse(row.updatedAt ?? '') > (Date.parse(local.updatedAt ?? '') || 0)
        return includeNewer && isNewer ? [{ ...row, id, deletedAt: undefined }] : []
      }
      if (table === 'daily_goals' && local && findLiveCopy.get(id)) return []
      const deletedTime = local?.deletedAt ? new Date(local.deletedAt).getTime() : 0
      const time = Math.max(now, (deletedTime || 0) + OUTLIVE_DELETION_MS)
      return [{ ...row, id, updatedAt: new Date(time).toISOString(), deletedAt: undefined }]
    })
  }

  // Logs are never deleted, so one the snapshot has and this device lacks was lost: it comes back
  const missingLogs = (): LogRow[] => {
    const getLocal = db.prepare('SELECT updatedAt FROM logs WHERE id = ?')
    const rows = snapshot.prepare('SELECT * FROM logs').all() as LogRow[]
    return rows.flatMap((row) => {
      const local = getLocal.get(row.id) as { updatedAt: string | null } | undefined
      if (!local) return [row]
      const isNewer = Date.parse(row.updatedAt ?? '') > (Date.parse(local.updatedAt ?? '') || 0)
      return includeNewer && isNewer ? [row] : []
    })
  }

  const dailyGoals = missing<Task>('daily_goals').map((g) => ({
    ...g,
    restoredAt: g.updatedAt,
    carriedFromGoalId: ref(g.carriedFromGoalId),
    horizonGoalId: ref(g.horizonGoalId)
  }))
  const horizonGoals = missing<HorizonGoal>('horizon_goals').map((g) => ({
    ...g,
    restoredAt: g.updatedAt,
    parentGoalId: ref(g.parentGoalId),
    carriedFromGoalId: ref(g.carriedFromGoalId)
  }))
  // Tasks that were carried to another day are hidden, but still hold the time logged on them
  const hasGoal = db.prepare('SELECT 1 FROM daily_goals WHERE id = ?')
  const carriedOriginals = (
    snapshot
      .prepare(
        "SELECT * FROM daily_goals WHERE deletedAt IS NOT NULL AND COALESCE(carriedToDate, '') != ''"
      )
      .all() as Task[]
  )
    .map((g) => ({ ...g, id: currentId(g.id), carriedFromGoalId: ref(g.carriedFromGoalId) }))
    .filter((g) => !hasGoal.get(g.id))
  const recoveredGoalIds = new Set([...dailyGoals, ...carriedOriginals].map((g) => g.id))

  const unlinkedLog = db.prepare('SELECT 1 FROM logs WHERE id = ? AND goalId IS NULL')
  const linkedLogs = snapshot
    .prepare('SELECT id, goalId FROM logs WHERE goalId IS NOT NULL')
    .all() as { id: string; goalId: string }[]

  const localTags = new Set(
    (db.prepare('SELECT tag FROM group_colors').all() as { tag: string }[]).map((c) =>
      c.tag.toLowerCase()
    )
  )
  const colors = snapshot.prepare('SELECT tag, color FROM group_colors').all() as {
    tag: string
    color: string
  }[]

  const learningItems = missing<LearningItem>('learning_items').map((item) => ({
    ...item,
    sureMiss: Boolean(item.sureMiss),
    originalGoalId: ref(item.originalGoalId)
  }))
  const learningOffers = missing<LearningOffer>('learning_offers').map((offer) => ({
    ...offer,
    goalId: ref(offer.goalId)
  }))
  const missingQuestions = (): LearningQuestion[] => {
    const getLocal = db.prepare('SELECT updatedAt FROM learning_questions WHERE id = ?')
    const rows = snapshot.prepare('SELECT * FROM learning_questions').all() as LearningQuestion[]
    return rows.flatMap((row) => {
      const local = getLocal.get(row.id) as { updatedAt: string | null } | undefined
      if (!local) return [row]
      const isNewer = Date.parse(row.updatedAt ?? '') > (Date.parse(local.updatedAt ?? '') || 0)
      return includeNewer && isNewer ? [row] : []
    })
  }
  const missingReviews = (): LearningReview[] => {
    const getLocal = db.prepare('SELECT 1 FROM learning_reviews WHERE id = ?')
    const rows = snapshot.prepare('SELECT * FROM learning_reviews').all() as Array<
      Omit<LearningReview, 'sure'> & { sure: number | null }
    >
    return rows
      .filter((row) => !getLocal.get(row.id))
      .map((row) => ({
        ...row,
        sure: row.sure === null ? undefined : row.sure === 1
      }))
  }

  return {
    learning_items: learningItems,
    learning_questions: missingQuestions(),
    learning_reviews: missingReviews(),
    learning_offers: learningOffers,
    horizon_goals: horizonGoals,
    daily_goals: [...dailyGoals, ...carriedOriginals],
    // Rows come as stored: the task lists are JSON text, and their ids follow recovered tasks too
    logs: missingLogs().map((l) => {
      const raw = l as unknown as Record<string, unknown>
      return {
        ...l,
        goalId: ref(l.goalId),
        goalIds: parseJsonList(raw.goalIds)?.map(currentId),
        goalTitles: parseJsonList(raw.goalTitles)
      }
    }),
    groupColors: colors.filter((c) => !localTags.has(c.tag.toLowerCase())),
    relinkLogs: linkedLogs
      .map((l) => ({ id: l.id, goalId: currentId(l.goalId) }))
      .filter((l) => recoveredGoalIds.has(l.goalId) && unlinkedLog.get(l.id))
  }
}

function countPlan(plan: RecoveryPlan): BackupRecoveryCounts {
  return {
    tasks: plan.daily_goals.filter((g) => !g.deletedAt).length,
    logs: plan.logs.length,
    learningItems: plan.learning_items.length,
    horizonGoals: plan.horizon_goals.filter((g) => !g.deletedAt).length
  }
}

/** Counts what recoverMissing() would bring back, without changing anything. */
export function previewRecovery(
  dataManager: DataManager,
  snapshot: Database.Database
): BackupRecoveryCounts {
  return countPlan(planRecovery(dataManager.getDb(), snapshot, Date.now()))
}

/**
 * Brings back records that the snapshot has and the local database has lost. Records that still
 * exist are never changed (except logs regaining their goal), so newer work is kept. With
 * `includeNewer`, records that the snapshot has in a newer version are updated too.
 */
export function recoverMissing(
  dataManager: DataManager,
  snapshot: Database.Database,
  options: { includeNewer?: boolean } = {}
): { counts: BackupRecoveryCounts; target: SyncTarget } {
  const db = dataManager.getDb()
  const plan = planRecovery(db, snapshot, Date.now(), options.includeNewer)
  const now = new Date().toISOString()
  const logDates = new Set(plan.logs.map((l) => l.date))
  const reviewMonths = new Set(plan.learning_reviews.map((r) => r.day.slice(0, 7)))
  const affectedItemIds = new Set([
    ...plan.learning_items.map((i) => i.id),
    ...plan.learning_reviews.map((r) => r.itemId)
  ])

  db.transaction(() => {
    const {
      goalsRepo,
      horizonGoalsRepo,
      learningRepo,
      learningOffersRepo,
      logsRepo,
      settingsRepo
    } = dataManager
    // Horizon goals before daily goals so foreign keys resolve on upsert
    horizonGoalsRepo.upsertGoals(plan.horizon_goals)
    horizonGoalsRepo.relinkReferences(plan.horizon_goals)
    learningRepo.upsertItems(plan.learning_items)
    learningRepo.upsertQuestions(plan.learning_questions)
    learningRepo.insertReviews(plan.learning_reviews)
    learningOffersRepo.upsertOffers(plan.learning_offers)
    learningRepo.recomputeItems(affectedItemIds)
    plan.daily_goals.forEach((g) => goalsRepo.upsertGoal(g))
    goalsRepo.daily.relinkCarriedGoals(plan.daily_goals)
    plan.logs.forEach((l) => logsRepo.upsertLog(l, l.date))

    const relink = db.prepare(
      'UPDATE logs SET goalId = ?, updatedAt = ? WHERE id = ? RETURNING date'
    )
    for (const { id, goalId } of plan.relinkLogs) {
      const row = relink.get(goalId, now, id) as { date: string } | undefined
      if (row) logDates.add(row.date)
    }
    plan.groupColors.forEach((c) => settingsRepo.setGroupColor(c.tag, c.color))
  })()

  const hasLearningChange =
    plan.learning_items.length > 0 ||
    plan.learning_questions.length > 0 ||
    plan.learning_offers.length > 0
  const target: SyncTarget = {
    logDates: [...logDates],
    goalDates: [...new Set(plan.daily_goals.map((g) => g.date))],
    reviewDates: [...reviewMonths],
    syncHorizonGoals: plan.horizon_goals.length > 0,
    syncLearning: hasLearningChange,
    syncSettings: plan.groupColors.length > 0
  }
  dataManager.markDirty(target)
  dataManager.invalidateGoalMinutesCache()
  return { counts: countPlan(plan), target }
}
