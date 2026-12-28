import { randomUUID } from 'crypto'
import type Database from 'better-sqlite3'
import { type Task } from '@shared/types/task'
import {
  type ChangeRecallMarkPayload,
  type FlagRecallQuestionPayload,
  type LearningItem,
  type LearningOffer,
  type LearningQuestion,
  type LearningReview,
  type RecallPromptItem,
  type RecallSessionAnswer,
  type RecallSessionData,
  type RecallTaskKind,
  type SaveMissionReportPayload,
  type SaveRecallNotePayload,
  type SkipDoItQuestionPayload,
  type StillKnownEvidence,
  type StillKnownSummary,
  type StillKnownTopic,
  type SubmitRecallPayload
} from '@shared/types/learning'
import {
  computeMinutesPerRecall,
  itemRecallMinutes,
  replayRecallSchedule
} from '@shared/recallSchedule'
import { computeRecallRate, evaluateItemStillKnown } from '@shared/stillKnown'
import { shiftDate } from '@shared/date'
import { DEFAULT_RECALL_MINUTES_PER_DAY } from '@shared/types/settings'
import { ENTRY_MINUTES_SQL } from './AnalyticsService'
import { type LearningRepository } from '../repositories/LearningRepository'
import { type LearningOffersRepository } from '../repositories/LearningOffersRepository'
import { type GoalsRepository } from '../repositories/GoalsRepository'
import { type SettingsRepository } from '../repositories/SettingsRepository'
import { logger } from '../platform/logger'
import { stableId } from './learningIds'

const STATUS_RANK: Record<Task['status'], number> = { done: 0, in_progress: 1, planned: 2 }
const MAD_FIX_HOLD_DAYS = 7
const MAX_RETRIES_PER_ITEM = 2
const MAX_TEXT_LEN = 4000

function isLearningGoal(goal: Task): boolean {
  return goal.goalType === 'learning' || goal.groupTag?.trim().toLowerCase() === 'learning'
}

function cleanLearningTitle(title: string): string {
  return title.replace(/#learning/gi, '').trim() || title.trim()
}

function madTopicSlug(topicId: string): string | null {
  return topicId.startsWith('mad:') ? topicId.slice(4) : null
}

function isHeldForMadFix(item: LearningItem, today: string): boolean {
  if (item.source !== 'mad') return false
  const needsFix = item.missStreak >= 2 || item.sureMiss
  if (!needsFix) return false
  if (!item.lastMissDay) return true
  return today < shiftDate(item.lastMissDay, MAD_FIX_HOLD_DAYS)
}

interface RecallTaskRow {
  id: string
  date: string
  status: Task['status']
  title: string
  note: string | null
  recallTopicId: string
  recallTaskKind: RecallTaskKind
  deletedAt: string | null
}

interface LearningServiceHooks {
  onMadChanged?: () => void
  isTopicFolderLinked?: (topicId: string) => boolean
}

export class LearningService {
  private readonly learningRepo: LearningRepository
  private readonly offersRepo: LearningOffersRepository
  private readonly goalsRepo: GoalsRepository
  private readonly settingsRepo: SettingsRepository
  private hooks: LearningServiceHooks = {}
  /** Ephemeral skips from "Can't do this now": keyed by `${goalId}:${itemId}` -> Set of questionIds. */
  private readonly skippedDoIt = new Map<string, Set<string>>()

  private readonly stmts: {
    getStatus: Database.Statement
    getGoalById: Database.Statement
    getPurged: Database.Statement
    getUnfinishedByTopicKind: Database.Statement
    getTodayByTopicKind: Database.Statement
    getAllActiveRecallTasks: Database.Statement
    getCheckInNotesForGoalChain: Database.Statement
    getTopicMinutes: Database.Statement
  }

  constructor(
    db: Database.Database,
    learningRepo: LearningRepository,
    offersRepo: LearningOffersRepository,
    goalsRepo: GoalsRepository,
    settingsRepo: SettingsRepository
  ) {
    this.learningRepo = learningRepo
    this.offersRepo = offersRepo
    this.goalsRepo = goalsRepo
    this.settingsRepo = settingsRepo

    this.stmts = {
      getStatus: db.prepare('SELECT status FROM daily_goals WHERE id = ?'),
      getGoalById: db.prepare('SELECT * FROM daily_goals WHERE id = ?'),
      getPurged: db.prepare('SELECT 1 FROM purged_records WHERE id = ?'),
      getUnfinishedByTopicKind: db.prepare(`
        SELECT id, date, status, title, note, recallTopicId, recallTaskKind, deletedAt
        FROM daily_goals
        WHERE recallTopicId = ? AND recallTaskKind = ? AND status != 'done'
          AND deletedAt IS NULL AND (carriedToDate IS NULL OR carriedToDate = '')
        ORDER BY createdAt ASC, id ASC
        LIMIT 1
      `),
      getTodayByTopicKind: db.prepare(`
        SELECT id, date, status, title, note, recallTopicId, recallTaskKind, deletedAt
        FROM daily_goals
        WHERE recallTopicId = ? AND recallTaskKind = ? AND date = ?
          AND (status = 'done' OR deletedAt IS NOT NULL)
        LIMIT 1
      `),
      getAllActiveRecallTasks: db.prepare(`
        SELECT id, date, status, title, note, recallTopicId, recallTaskKind, deletedAt
        FROM daily_goals
        WHERE recallTopicId IS NOT NULL AND recallTaskKind IS NOT NULL
          AND deletedAt IS NULL AND (carriedToDate IS NULL OR carriedToDate = '')
        ORDER BY createdAt ASC, id ASC
      `),
      getCheckInNotesForGoalChain: db.prepare(`
        WITH RECURSIVE chain(id) AS (
          SELECT ?
          UNION
          SELECT g.carriedFromGoalId FROM daily_goals g
          JOIN chain c ON g.id = c.id
          WHERE g.carriedFromGoalId IS NOT NULL
        )
        SELECT l.note FROM logs l
        JOIN log_goals lg ON lg.logId = l.id
        WHERE lg.goalId IN (SELECT id FROM chain)
          AND l.note IS NOT NULL AND TRIM(l.note) != ''
        ORDER BY l.timestamp ASC
      `),
      getTopicMinutes: db.prepare(`
        SELECT COALESCE(SUM(minutes), 0) AS total FROM (
          SELECT DISTINCT l.id, ${ENTRY_MINUTES_SQL} AS minutes
          FROM logs l
          JOIN log_goals lg ON lg.logId = l.id
          JOIN daily_goals g ON g.id = lg.goalId
          WHERE g.recallTopicId = ?
            OR g.id IN (SELECT originalGoalId FROM learning_items WHERE topicId = ? AND originalGoalId IS NOT NULL)
        )
      `)
    }
  }

  public setHooks(hooks: LearningServiceHooks): void {
    this.hooks = hooks
  }

  public setAfterReviewHook(cb: () => void): void {
    this.hooks = { ...this.hooks, onMadChanged: cb }
  }

  public setTopicPaused(topicId: string, paused: boolean): void {
    this.learningRepo.setTopicPaused(topicId, paused)
  }

  public getPausedTopics(): ReturnType<LearningRepository['getPausedTopics']> {
    return this.learningRepo.getPausedTopics()
  }

  /** Snapshot to take before updating goals; pass it to onGoalsSaved(). */
  public captureStatuses(goalIds: string[]): Map<string, Task['status']> {
    const statuses = new Map<string, Task['status']>()
    for (const id of goalIds) {
      const row = this.stmts.getStatus.get(id) as { status: Task['status'] } | undefined
      if (row) statuses.set(id, row.status)
    }
    return statuses
  }

  public async onGoalsSaved(
    goals: Task[],
    previous: Map<string, Task['status']> = new Map()
  ): Promise<void> {
    for (const goal of goals) {
      const prevStatus = previous.get(goal.id)
      const becameDone = goal.status === 'done' && prevStatus !== 'done'
      const reopened = goal.status !== 'done' && prevStatus === 'done'
      const stayedDone = goal.status === 'done' && prevStatus === 'done'

      if (reopened) {
        if (!goal.recallTaskKind && isLearningGoal(goal)) {
          await this.cancelItemOf(goal)
        }
        continue
      }

      if (becameDone) {
        if (goal.recallTaskKind === 'mission') {
          await this.markMissionOfferDone(goal)
          continue
        }
        if (goal.recallTaskKind === 'lesson') {
          await this.markLessonOfferDone(goal)
          continue
        }
        if (goal.recallTaskKind) continue
        if (!isLearningGoal(goal)) continue
        try {
          await this.onLearningGoalCompleted(goal)
        } catch (err) {
          logger.error('learning', `Failed to process completed goal ${goal.id}:`, err)
        }
        continue
      }

      if (stayedDone && !goal.recallTaskKind && isLearningGoal(goal)) {
        const rootId = await this.findRootGoalId(goal)
        const itemId = stableId('learning-item', rootId)
        this.learningRepo.updateItemTitleAndNote(itemId, cleanLearningTitle(goal.title), goal.note)
      }
    }
  }

  private async onLearningGoalCompleted(goal: Task): Promise<void> {
    const rootId = await this.findRootGoalId(goal)
    const itemId = stableId('learning-item', rootId)
    const existing = this.learningRepo.getItemById(itemId)
    if (existing) return
    if (this.learningRepo.getItemByOriginalGoalId(goal.id)) return

    const title = cleanLearningTitle(goal.title)
    this.learningRepo.createEraItem({
      id: itemId,
      title,
      originDate: goal.effectiveDate || goal.date,
      originalGoalId: goal.id,
      note: goal.note
    })
  }

  private async cancelItemOf(goal: Task): Promise<void> {
    const rootId = await this.findRootGoalId(goal)
    const itemId = stableId('learning-item', rootId)
    const item =
      this.learningRepo.getItemById(itemId) ?? this.learningRepo.getItemByOriginalGoalId(goal.id)
    if (!item || item.source !== 'era') return
    if (!this.learningRepo.removeUnreviewedItem(item.id)) return

    const openTask = this.stmts.getUnfinishedByTopicKind.get(item.topicId, 'recall') as
      RecallTaskRow | undefined
    if (openTask && openTask.status === 'planned') {
      await this.goalsRepo.deleteGoal(openTask.id)
    }
  }

  private async markMissionOfferDone(goal: Task): Promise<void> {
    const rootId = await this.findRootGoalId(goal)
    const offer = this.offersRepo.getByGoalId(rootId) ?? this.offersRepo.getByGoalId(goal.id)
    if (!offer || offer.doneAt) return
    const now = goal.completedAt || new Date().toISOString()
    this.offersRepo.upsertOffer({ ...offer, doneAt: now, updatedAt: now })
  }

  private async markLessonOfferDone(goal: Task): Promise<void> {
    const rootId = await this.findRootGoalId(goal)
    const offer = this.offersRepo.getByGoalId(rootId) ?? this.offersRepo.getByGoalId(goal.id)
    if (!offer || offer.doneAt) return
    const now = goal.completedAt || new Date().toISOString()
    this.offersRepo.upsertOffer({ ...offer, doneAt: now, updatedAt: now })
  }

  private async findRootGoalId(goal: Task): Promise<string> {
    const seen = new Set<string>([goal.id])
    let id = goal.id
    let parentId = goal.carriedFromGoalId
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId)
      id = parentId
      parentId = (await this.goalsRepo.getGoalById(parentId, true))?.carriedFromGoalId
    }
    return id
  }

  public getBudgetInfo(): { minutesPerItem: number; timedCount: number; acceptNew: boolean } {
    const reviews = this.learningRepo.getAllReviews()
    const { minutesPerItem, timedCount } = computeMinutesPerRecall(reviews)
    const dailyLimit = this.getRecallMinutesLimit()
    const horizonEnd = shiftDate(this.settingsRepo.getTodayDate(), 7)
    const upcoming = this.learningRepo.getDueItems(horizonEnd)
    const upcomingMinutes = upcoming.reduce((sum, item) => {
      const nextQ = this.selectNextQuestion(item.id, reviews)
      return sum + itemRecallMinutes(minutesPerItem, nextQ?.mode, nextQ?.seconds)
    }, 0)
    return {
      minutesPerItem,
      timedCount,
      acceptNew: upcomingMinutes <= dailyLimit * 7
    }
  }

  private getRecallMinutesLimit(): number {
    const raw = this.settingsRepo.getSettings().recallMinutesPerDay
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_RECALL_MINUTES_PER_DAY
    return Math.min(60, Math.max(5, Math.round(raw)))
  }

  private selectNextQuestion(
    itemId: string,
    allReviews: readonly LearningReview[],
    extraExcludedIds?: ReadonlySet<string>
  ): LearningQuestion | null {
    const questions = this.learningRepo
      .getQuestionsForItem(itemId)
      .filter((q) => !q.flaggedAt && !extraExcludedIds?.has(q.id))
    if (questions.length === 0) return null
    const lastUsed = new Map<string, number>()
    for (const r of allReviews) {
      if (r.itemId !== itemId || !r.questionId) continue
      const ms = Date.parse(r.at) || 0
      if (ms > (lastUsed.get(r.questionId) ?? 0)) lastUsed.set(r.questionId, ms)
    }
    return [...questions].sort((a, b) => {
      const ta = lastUsed.get(a.id) ?? 0
      const tb = lastUsed.get(b.id) ?? 0
      if (ta !== tb) return ta - tb
      return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
    })[0]
  }

  public getFreshQuestionCount(itemId: string, allReviews?: readonly LearningReview[]): number {
    const reviews = allReviews ?? this.learningRepo.getReviewsForItem(itemId)
    const asked = new Set(reviews.filter((r) => r.questionId).map((r) => r.questionId!))
    return this.learningRepo
      .getQuestionsForItem(itemId)
      .filter((q) => !q.flaggedAt && !asked.has(q.id)).length
  }

  public hasUsableQuestion(itemId: string): boolean {
    return this.learningRepo.getQuestionsForItem(itemId).some((q) => !q.flaggedAt)
  }

  private buildRecallTitle(topicTitle: string, count: number, minutes: number): string {
    if (count === 1) return `Recall: ${topicTitle}`
    const rounded = Math.max(1, Math.round(minutes))
    return `Recall ${count} ideas from ${topicTitle}, ${rounded} min`
  }

  private buildFixNote(itemIds: string[], topicId: string, allReviews: LearningReview[]): string {
    const lines: string[] = []
    for (const itemId of itemIds) {
      const item = this.learningRepo.getItemById(itemId)
      if (!item) continue
      const lastMiss = [...allReviews]
        .filter((r) => r.itemId === itemId && r.kind === 'direct' && r.result === 'miss')
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
      const answerPart = lastMiss?.said ? `: "${lastMiss.said.slice(0, 200)}"` : ''
      lines.push(`- ${item.conceptRef ? `${item.conceptRef} ` : ''}${item.title}${answerPart}`)
    }
    const slug = madTopicSlug(topicId)
    const folderLinked = this.hooks.isTopicFolderLinked?.(topicId) ?? false
    if (folderLinked && slug) {
      lines.push('', `/mad learn ${slug}`)
    } else {
      lines.push('', 'Use Copy for MAD to paste these misses into your chat.')
    }
    return lines.join('\n')
  }

  public async materializeForDate(date: string): Promise<string[]> {
    const changedDates = new Set<string>()
    try {
      const allItems = this.learningRepo.getAllItems()
      const allReviews = this.learningRepo.getAllReviews()
      const { minutesPerItem } = computeMinutesPerRecall(allReviews)
      const dailyLimit = this.getRecallMinutesLimit()

      const answeredToday = allReviews.filter(
        (r) => r.kind === 'direct' && r.source === 'era' && r.day === date
      )
      let usedMinutes = answeredToday.reduce(
        (sum, r) => sum + itemRecallMinutes(minutesPerItem, r.mode, r.seconds),
        0
      )

      const dueItems = allItems
        .filter((item) => item.status === 'active' && item.dueDate <= date)
        .filter((item) => !isHeldForMadFix(item, date))
        .filter((item) => item.source === 'era' || this.hasUsableQuestion(item.id))
        .sort(
          (a, b) =>
            a.dueDate.localeCompare(b.dueDate) || a.step - b.step || a.id.localeCompare(b.id)
        )

      const dueByTopic = new Map<
        string,
        { title: string; items: LearningItem[]; minutes: number }
      >()
      for (const item of dueItems) {
        const nextQ = this.selectNextQuestion(item.id, allReviews)
        const cost = itemRecallMinutes(minutesPerItem, nextQ?.mode, nextQ?.seconds)
        if (usedMinutes + cost > dailyLimit && dueByTopic.size > 0) continue
        if (usedMinutes + cost > dailyLimit && usedMinutes > 0) continue
        usedMinutes += cost
        const group = dueByTopic.get(item.topicId) ?? {
          title: item.topicTitle,
          items: [],
          minutes: 0
        }
        group.items.push(item)
        group.minutes += cost
        dueByTopic.set(item.topicId, group)
      }

      // Sync existing unfinished recall tasks
      const activeTasks = this.stmts.getAllActiveRecallTasks.all() as RecallTaskRow[]
      for (const task of activeTasks) {
        if (task.recallTaskKind !== 'recall') continue
        const due = dueByTopic.get(task.recallTopicId)
        if (!due || due.items.length === 0) {
          if (task.status === 'planned') {
            await this.goalsRepo.deleteGoal(task.id)
            changedDates.add(task.date)
          }
          continue
        }
        if (task.status === 'planned') {
          const desiredTitle = this.buildRecallTitle(due.title, due.items.length, due.minutes)
          if (task.title !== desiredTitle) {
            const full = await this.goalsRepo.getGoalById(task.id)
            if (full) {
              await this.goalsRepo.updateGoal(full.date, { ...full, title: desiredTitle })
              changedDates.add(full.date)
            }
          }
        }
      }

      // Create new recall tasks for topics that do not have an unfinished one
      for (const [topicId, group] of dueByTopic) {
        const open = this.stmts.getUnfinishedByTopicKind.get(topicId, 'recall') as
          RecallTaskRow | undefined
        if (open) continue
        if (this.stmts.getTodayByTopicKind.get(topicId, 'recall', date)) continue
        const id = stableId('recall-task', topicId, date)
        if (this.stmts.getStatus.get(id) || this.stmts.getPurged.get(id)) continue

        const title = this.buildRecallTitle(group.title, group.items.length, group.minutes)
        await this.goalsRepo.addGoal(
          date,
          title,
          undefined,
          undefined,
          'learning',
          'learning-yellow',
          undefined,
          'planned',
          topicId,
          'recall',
          'learning',
          id
        )
        changedDates.add(date)
      }

      // Materialize/update/remove MAD fix tasks
      const fixByTopic = new Map<string, LearningItem[]>()
      for (const item of allItems) {
        if (item.source !== 'mad' || item.status !== 'active') continue
        if (item.missStreak >= 2 || item.sureMiss) {
          fixByTopic.set(item.topicId, [...(fixByTopic.get(item.topicId) ?? []), item])
        }
      }

      for (const task of activeTasks) {
        if (task.recallTaskKind !== 'fix') continue
        const needs = fixByTopic.get(task.recallTopicId)
        if (!needs || needs.length === 0) {
          if (task.status === 'planned') {
            await this.goalsRepo.deleteGoal(task.id)
            changedDates.add(task.date)
          }
        }
      }

      for (const [topicId, items] of fixByTopic) {
        const fixDay = items
          .map((i) => i.lastMissDay ?? date)
          .sort()
          .reverse()[0]
        const title =
          items.length === 1
            ? `Fix ${items[0].title} with MAD`
            : `Fix ${items.length} ideas with MAD`
        const note = this.buildFixNote(
          items.map((i) => i.id),
          topicId,
          allReviews
        )
        const open = this.stmts.getUnfinishedByTopicKind.get(topicId, 'fix') as
          RecallTaskRow | undefined
        if (open) {
          if (open.status === 'planned' && (open.title !== title || (open.note ?? '') !== note)) {
            const full = await this.goalsRepo.getGoalById(open.id)
            if (full) {
              await this.goalsRepo.updateGoal(full.date, { ...full, title, note })
              changedDates.add(full.date)
            }
          }
          continue
        }
        const id = stableId('fix-task', topicId, fixDay)
        if (this.stmts.getStatus.get(id) || this.stmts.getPurged.get(id)) continue
        await this.goalsRepo.addGoal(
          date,
          title,
          undefined,
          note,
          'learning',
          'learning-red',
          undefined,
          'planned',
          topicId,
          'fix',
          'learning',
          id
        )
        changedDates.add(date)
      }

      // Keep planned lesson tasks updated when a newer `next` offer arrives
      for (const task of activeTasks) {
        if (task.recallTaskKind !== 'lesson' || task.status !== 'planned') continue
        const latestLesson = this.offersRepo
          .getByTopic(task.recallTopicId)
          .find((o) => o.kind === 'lesson' && !o.doneAt)
        if (!latestLesson) continue
        const desiredTitle = `Learn: ${latestLesson.title} with MAD`
        const slug = madTopicSlug(task.recallTopicId)
        const desiredNote = slug ? `/mad learn ${slug}` : ''
        if (task.title !== desiredTitle || (task.note ?? '') !== desiredNote) {
          const full = await this.goalsRepo.getGoalById(task.id)
          if (full) {
            await this.goalsRepo.updateGoal(full.date, {
              ...full,
              title: desiredTitle,
              note: desiredNote
            })
            changedDates.add(full.date)
          }
        }
      }
    } catch (err) {
      logger.error('learning', 'error materializing recall tasks', err)
    }
    return [...changedDates]
  }

  public async removeDuplicateRevisions(): Promise<string[]> {
    const groups = new Map<string, RecallTaskRow[]>()
    for (const row of this.stmts.getAllActiveRecallTasks.all() as RecallTaskRow[]) {
      const key = `${row.recallTopicId}:${row.recallTaskKind}`
      groups.set(key, [...(groups.get(key) ?? []), row])
    }

    const duplicates: string[] = []
    for (const rows of groups.values()) {
      const [, ...rest] = rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])
      duplicates.push(...rest.filter((r) => r.status === 'planned').map((r) => r.id))
    }
    if (duplicates.length === 0) return []
    logger.info('learning', `Removing ${duplicates.length} duplicate recall task(s)`)
    return (await this.goalsRepo.deleteGoals(duplicates)).dates
  }

  private getCheckInNotes(originalGoalId?: string): string | undefined {
    if (!originalGoalId) return undefined
    const rows = this.stmts.getCheckInNotesForGoalChain.all(originalGoalId) as Array<{
      note: string
    }>
    const unique = [...new Set(rows.map((r) => r.note.trim()).filter(Boolean))]
    return unique.length > 0 ? unique.join('\n\n') : undefined
  }

  public async getRecallSession(goalId: string): Promise<RecallSessionData> {
    const goal = await this.goalsRepo.getGoalById(goalId, true)
    if (!goal || !goal.recallTopicId) {
      throw new Error(`Recall task "${goalId}" not found`)
    }
    const topicId = goal.recallTopicId
    const today = this.settingsRepo.getTodayDate()
    const topicItems = this.learningRepo.getActiveItemsByTopic(topicId)
    const topicTitle = topicItems[0]?.topicTitle ?? goal.title.replace(/^Recall:\s*/i, '')
    const isMadTopic = topicId.startsWith('mad:')
    const allReviews = this.learningRepo.getAllReviews()

    // Compute answers from today for items in this topic (applying regrades)
    const topicItemIds = new Set(topicItems.map((i) => i.id))
    const regradeMap = new Map<string, 'pass' | 'miss'>()
    const sortedReviews = [...allReviews].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id)
    )
    for (const r of sortedReviews) {
      if (r.kind === 'regrade' && r.regradeOf && r.result) {
        regradeMap.set(r.regradeOf, r.result)
      }
    }

    const todayReviews = sortedReviews.filter(
      (r) =>
        topicItemIds.has(r.itemId) &&
        r.source === 'era' &&
        r.day === today &&
        (r.kind === 'direct' || r.kind === 'retry')
    )
    const itemById = new Map(topicItems.map((i) => [i.id, i]))
    const answers: RecallSessionAnswer[] = todayReviews.map((r, idx) => ({
      reviewId: r.id,
      itemId: r.itemId,
      title: itemById.get(r.itemId)?.title ?? '',
      result: regradeMap.get(r.id) ?? r.result ?? 'miss',
      said: r.said,
      sure: r.sure,
      retry: r.kind === 'retry',
      canChangeMark: idx === todayReviews.length - 1
    }))

    // Determine remaining items: due items + missed items needing retry (max 2 retries)
    const promptItems: RecallPromptItem[] = []
    const retryQueue: RecallPromptItem[] = []
    for (const item of topicItems) {
      if (isHeldForMadFix(item, today)) continue
      const directToday = todayReviews.filter((r) => r.itemId === item.id && r.kind === 'direct')
      const retriesToday = todayReviews.filter((r) => r.itemId === item.id && r.kind === 'retry')
      const lastDirect = directToday[directToday.length - 1]
      const lastDirectResult = lastDirect
        ? (regradeMap.get(lastDirect.id) ?? lastDirect.result)
        : null
      const passedRetry = retriesToday.some((r) => (regradeMap.get(r.id) ?? r.result) === 'pass')

      const skipped = this.skippedDoIt.get(`${goalId}:${item.id}`)
      const q = this.selectNextQuestion(item.id, allReviews, skipped)
      if (item.source === 'mad' && !q) continue

      const checkInNotes =
        item.source === 'era' ? this.getCheckInNotes(item.originalGoalId) : undefined
      const baseNote = item.note?.trim() || ''
      const hasNote = item.source === 'mad' ? true : Boolean(baseNote || checkInNotes)
      const hasAlternativeTyped =
        q?.mode === 'do' &&
        this.learningRepo
          .getQuestionsForItem(item.id)
          .some((cand) => !cand.flaggedAt && cand.mode === 'type' && !skipped?.has(cand.id))

      const buildPrompt = (isRetry: boolean): RecallPromptItem => ({
        item,
        questionId: q?.id,
        question:
          item.source === 'mad' && q
            ? q.question
            : `From memory, what were the main ideas of "${item.title}"?`,
        answerKey: item.source === 'mad' && q ? q.answerKey : baseNote,
        why: q?.why,
        mode: item.source === 'mad' && q ? q.mode : 'type',
        seconds: item.source === 'mad' && q ? q.seconds : undefined,
        hasNote,
        isRetry,
        canFlagQuestion: item.source === 'mad' && Boolean(q),
        canSkipDoIt: Boolean(q?.mode === 'do' && hasAlternativeTyped),
        checkInNotes
      })

      if (directToday.length === 0) {
        if (item.dueDate <= today) {
          promptItems.push(buildPrompt(false))
        }
      } else if (
        lastDirectResult === 'miss' &&
        !passedRetry &&
        retriesToday.length < MAX_RETRIES_PER_ITEM
      ) {
        retryQueue.push(buildPrompt(true))
      }
    }

    const items = [...promptItems, ...retryQueue]
    const offer = items.length === 0 ? this.getLearningOffer(topicId) : null
    return {
      goalId,
      topicId,
      topicTitle,
      isMadTopic,
      items,
      answers,
      remainingCount: items.length,
      offer
    }
  }

  public async submitRecall(payload: SubmitRecallPayload): Promise<{ remainingCount: number }> {
    const item = this.learningRepo.getItemById(payload.itemId)
    if (!item) throw new Error(`Learning item "${payload.itemId}" not found`)
    const existing = this.learningRepo.getReviewById(payload.id)
    if (existing) {
      const session = await this.getRecallSession(payload.goalId)
      return { remainingCount: session.remainingCount }
    }

    const now = new Date().toISOString()
    const today = this.settingsRepo.getTodayDate()
    const mode = payload.mode ?? 'type'
    const seconds =
      typeof payload.seconds === 'number' && Number.isFinite(payload.seconds)
        ? Math.min(300, Math.max(0, payload.seconds))
        : undefined
    const said =
      mode === 'do'
        ? undefined
        : typeof payload.said === 'string'
          ? payload.said.slice(0, MAX_TEXT_LEN)
          : ''

    const review: LearningReview = {
      id: payload.id,
      itemId: item.id,
      questionId: payload.questionId,
      question: payload.question,
      answerKey: payload.answerKey,
      at: now,
      day: today,
      kind: payload.retry ? 'retry' : 'direct',
      result: payload.result,
      said,
      sure: mode === 'do' || payload.retry ? undefined : payload.sure,
      mode,
      seconds,
      source: 'era'
    }
    this.learningRepo.insertReview(review, true)
    const updated = this.learningRepo.recomputeItem(item.id)
    if (item.source === 'mad') {
      if (updated && (updated.missStreak >= 2 || updated.sureMiss)) {
        await this.materializeForDate(today)
      }
      this.hooks.onMadChanged?.()
    }
    const session = await this.getRecallSession(payload.goalId)
    return { remainingCount: session.remainingCount }
  }

  public async changeRecallMark(
    payload: ChangeRecallMarkPayload
  ): Promise<{ remainingCount: number }> {
    const target = this.learningRepo.getReviewById(payload.reviewId)
    if (!target || target.kind === 'regrade') {
      throw new Error(`Recall review "${payload.reviewId}" not found`)
    }
    const now = new Date().toISOString()
    const regrade: LearningReview = {
      id: randomUUID(),
      itemId: target.itemId,
      at: now,
      day: this.settingsRepo.getTodayDate(),
      kind: 'regrade',
      result: payload.result,
      regradeOf: target.id,
      mode: target.mode,
      source: 'era'
    }
    this.learningRepo.insertReview(regrade, true)
    const item = this.learningRepo.recomputeItem(target.itemId)
    if (item?.source === 'mad') this.hooks.onMadChanged?.()
    const openTask = this.stmts.getUnfinishedByTopicKind.get(item?.topicId ?? '', 'recall') as
      RecallTaskRow | undefined
    if (!openTask) return { remainingCount: 0 }
    const session = await this.getRecallSession(openTask.id)
    return { remainingCount: session.remainingCount }
  }

  public async flagRecallQuestion(payload: FlagRecallQuestionPayload): Promise<RecallSessionData> {
    this.learningRepo.flagQuestion(payload.questionId)
    this.hooks.onMadChanged?.()
    return this.getRecallSession(payload.goalId)
  }

  public async skipDoItQuestion(payload: SkipDoItQuestionPayload): Promise<RecallSessionData> {
    const key = `${payload.goalId}:${payload.itemId}`
    const set = this.skippedDoIt.get(key) ?? new Set<string>()
    set.add(payload.questionId)
    this.skippedDoIt.set(key, set)
    return this.getRecallSession(payload.goalId)
  }

  public saveRecallNote(payload: SaveRecallNotePayload): LearningItem {
    const clean = payload.note.trim().slice(0, MAX_TEXT_LEN)
    const updated = this.learningRepo.updateItemNote(payload.itemId, clean)
    if (!updated) throw new Error(`Learning item "${payload.itemId}" not found`)
    return updated
  }

  public getLearningOffer(topicId: string): LearningOffer | null {
    const items = this.learningRepo.getItemsByTopicIncludingDeleted(topicId)
    if (items.length === 0 || items.every((i) => Boolean(i.deletedAt))) return null
    if (items.some((i) => !i.deletedAt && i.status === 'paused')) return null

    const today = this.settingsRepo.getTodayDate()
    const offers = this.offersRepo.getByTopic(topicId).filter((o) => !o.doneAt)
    const isHiddenToday = (o: LearningOffer): boolean => o.hiddenOn === today
    const hasLiveTask = (o: LearningOffer): boolean => {
      if (!o.goalId) return false
      const row = this.stmts.getGoalById.get(o.goalId) as { deletedAt: string | null } | undefined
      return Boolean(row && !row.deletedAt)
    }

    const mission = offers.find((o) => o.kind === 'mission' && !isHiddenToday(o) && !hasLiveTask(o))
    if (mission) return mission

    const hasOpenFix = Boolean(this.stmts.getUnfinishedByTopicKind.get(topicId, 'fix'))
    const hasOpenLesson = Boolean(this.stmts.getUnfinishedByTopicKind.get(topicId, 'lesson'))
    if (hasOpenFix || hasOpenLesson) return null
    if (!this.getBudgetInfo().acceptNew) return null

    const lesson = offers.find((o) => o.kind === 'lesson' && !isHiddenToday(o) && !hasLiveTask(o))
    return lesson ?? null
  }

  public async planLearningOffer(
    payload: { offerId: string; day: string } | string,
    dayArg?: string
  ): Promise<Task> {
    const offerId = typeof payload === 'string' ? payload : payload.offerId
    const day = typeof payload === 'string' ? (dayArg ?? '') : payload.day
    const offer = this.offersRepo.getById(offerId)
    if (!offer) throw new Error(`Learning offer "${offerId}" not found`)
    const today = this.settingsRepo.getTodayDate()
    if (day < today) throw new Error('Offer day must be today or later')

    const taskId = stableId('offer-task', offer.id, day)
    const existing = await this.goalsRepo.getGoalById(taskId)
    if (existing) return existing

    const slug = madTopicSlug(offer.topicId)
    const isMission = offer.kind === 'mission'
    const title = isMission ? `Try it: ${offer.title}` : `Learn: ${offer.title} with MAD`
    const note = isMission ? offer.task : slug ? `/mad learn ${slug}` : undefined
    const task = await this.goalsRepo.addGoal(
      day,
      title,
      undefined,
      note,
      'learning',
      isMission ? 'learning-green' : 'learning-yellow',
      undefined,
      'planned',
      offer.topicId,
      offer.kind,
      'learning',
      taskId
    )
    this.offersRepo.upsertOffer({
      ...offer,
      goalId: task.id,
      hiddenOn: undefined,
      updatedAt: new Date().toISOString()
    })
    return task
  }

  public hideLearningOffer(offerId: string): boolean {
    const offer = this.offersRepo.getById(offerId)
    if (!offer) return false
    const today = this.settingsRepo.getTodayDate()
    this.offersRepo.upsertOffer({
      ...offer,
      hiddenOn: today,
      updatedAt: new Date().toISOString()
    })
    return true
  }

  public saveMissionReport(payload: SaveMissionReportPayload): boolean {
    const offer = this.offersRepo.getById(payload.offerId)
    if (!offer || offer.kind !== 'mission') {
      throw new Error(`Mission offer "${payload.offerId}" not found`)
    }
    const now = new Date().toISOString()
    this.offersRepo.upsertOffer({
      ...offer,
      report: payload.report.trim().slice(0, MAX_TEXT_LEN),
      doneAt: offer.doneAt ?? now,
      updatedAt: now
    })
    this.hooks.onMadChanged?.()
    return true
  }

  public getStillKnown(): StillKnownSummary {
    const allItems = this.learningRepo.getAllItems()
    const allReviews = this.learningRepo.getAllReviews()
    const reviewsByItem = new Map<string, LearningReview[]>()
    for (const r of allReviews) {
      const list = reviewsByItem.get(r.itemId) ?? []
      list.push(r)
      reviewsByItem.set(r.itemId, list)
    }

    const topicsMap = new Map<string, StillKnownTopic>()
    for (const item of allItems) {
      const evalResult = evaluateItemStillKnown(item, reviewsByItem.get(item.id) ?? [])
      const topic = topicsMap.get(item.topicId) ?? {
        topicId: item.topicId,
        topicTitle: item.topicTitle,
        source: item.source,
        ideas: [],
        minutesSpent: 0,
        recall14Count: 0,
        recall14Pass: 0,
        recall14Rate: null,
        sureCount: 0,
        surePass: 0,
        sureRate: null,
        offer: null
      }
      if (evalResult.idea) topic.ideas.push(evalResult.idea)
      topic.recall14Count += evalResult.recall14Count
      topic.recall14Pass += evalResult.recall14Pass
      topic.sureCount += evalResult.sureCount
      topic.surePass += evalResult.surePass
      topicsMap.set(item.topicId, topic)
    }

    const topics: StillKnownTopic[] = []
    for (const topic of topicsMap.values()) {
      const minRow = this.stmts.getTopicMinutes.get(topic.topicId, topic.topicId) as {
        total: number
      }
      topic.minutesSpent = Math.round(Number(minRow?.total ?? 0))
      topic.recall14Rate = computeRecallRate(topic.recall14Pass, topic.recall14Count)
      topic.sureRate = computeRecallRate(topic.surePass, topic.sureCount)
      topic.offer = this.getLearningOffer(topic.topicId)
      if (topic.ideas.length > 0 || topic.offer || topic.recall14Count > 0 || topic.sureCount > 0) {
        topics.push(topic)
      }
    }

    topics.sort((a, b) => a.topicTitle.localeCompare(b.topicTitle))
    return { topics }
  }

  public getStillKnownEvidence(itemId: string): StillKnownEvidence | null {
    const item = this.learningRepo.getItemById(itemId)
    if (!item) return null
    const reviews = this.learningRepo.getReviewsForItem(itemId)
    return evaluateItemStillKnown(item, reviews).evidence
  }

  public getLatestReviewState(itemId: string): ReturnType<typeof replayRecallSchedule> | null {
    const item = this.learningRepo.getItemById(itemId)
    if (!item) return null
    return replayRecallSchedule(item, this.learningRepo.getReviewsForItem(itemId))
  }
}
