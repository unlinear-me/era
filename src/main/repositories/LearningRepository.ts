import type Database from 'better-sqlite3'
import type {
  LearningItem,
  LearningItemStatus,
  LearningQuestion,
  LearningQuestionMode,
  LearningReview,
  LearningReviewKind,
  LearningReviewResult,
  LearningSource,
  PausedRecallTopic
} from '@shared/types/learning'
import { replayRecallSchedule, type RecallStep } from '@shared/recallSchedule'
import { shiftDate } from '@shared/date'
import { OUTLIVE_DELETION_MS } from '../sync/syncUtils'

interface LearningDirtyCallbacks {
  markDirtyLearning?: () => void
  markDirtyReviewMonth?: (month: string) => void
}

interface LearningItemRow {
  id: string
  source: string
  topicId: string
  topicTitle: string
  conceptRef: string | null
  title: string
  originalGoalId: string | null
  note: string | null
  startAt: string
  startStep: number
  startDue: string
  status: string
  step: number
  dueDate: string
  missStreak: number
  lastMissDay: string | null
  sureMiss: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

interface LearningQuestionRow {
  id: string
  itemId: string
  question: string
  answerKey: string
  why: string | null
  mode: string
  seconds: number | null
  flaggedAt: string | null
  createdAt: string
  updatedAt: string
}

interface LearningReviewRow {
  id: string
  itemId: string
  questionId: string | null
  question: string | null
  answerKey: string | null
  at: string
  day: string
  kind: string
  result: string | null
  regradeOf: string | null
  said: string | null
  hints: number | null
  sure: number | null
  mode: string
  seconds: number | null
  source: string
}

function mapItemRow(r: LearningItemRow): LearningItem {
  return {
    id: r.id,
    source: r.source as LearningSource,
    topicId: r.topicId,
    topicTitle: r.topicTitle,
    conceptRef: r.conceptRef ?? undefined,
    title: r.title,
    originalGoalId: r.originalGoalId ?? undefined,
    note: r.note ?? undefined,
    startAt: r.startAt,
    startStep: r.startStep as RecallStep,
    startDue: r.startDue,
    status: r.status as LearningItemStatus,
    step: r.step as RecallStep,
    dueDate: r.dueDate,
    missStreak: r.missStreak,
    lastMissDay: r.lastMissDay ?? undefined,
    sureMiss: r.sureMiss === 1,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt ?? undefined
  }
}

function mapQuestionRow(r: LearningQuestionRow): LearningQuestion {
  return {
    id: r.id,
    itemId: r.itemId,
    question: r.question,
    answerKey: r.answerKey,
    why: r.why ?? undefined,
    mode: r.mode as LearningQuestionMode,
    seconds: r.seconds ?? undefined,
    flaggedAt: r.flaggedAt ?? undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt
  }
}

function mapReviewRow(r: LearningReviewRow): LearningReview {
  return {
    id: r.id,
    itemId: r.itemId,
    questionId: r.questionId ?? undefined,
    question: r.question ?? undefined,
    answerKey: r.answerKey ?? undefined,
    at: r.at,
    day: r.day,
    kind: r.kind as LearningReviewKind,
    result: (r.result as LearningReviewResult) ?? undefined,
    regradeOf: r.regradeOf ?? undefined,
    said: r.said ?? undefined,
    hints: r.hints ?? undefined,
    sure: r.sure === null ? undefined : r.sure === 1,
    mode: r.mode as LearningQuestionMode,
    seconds: r.seconds ?? undefined,
    source: r.source as LearningSource
  }
}

export class LearningRepository {
  private readonly db: Database.Database
  private readonly callbacks?: LearningDirtyCallbacks

  private readonly stmts: {
    getDeletedAt: Database.Statement
    upsertItem: Database.Statement
    upsertQuestion: Database.Statement
    insertReviewIgnore: Database.Statement
    getItemById: Database.Statement
    getItemByIdIncludingDeleted: Database.Statement
    getItemByOriginalGoalId: Database.Statement
    getAllItems: Database.Statement
    getAllItemsIncludingDeleted: Database.Statement
    getActiveItemsByTopic: Database.Statement
    getItemsByTopicIncludingDeleted: Database.Statement
    getDueItems: Database.Statement
    getPausedTopics: Database.Statement
    updateItemComputed: Database.Statement
    getReviewsForItem: Database.Statement
    getAllReviews: Database.Statement
    getReviewsForMonth: Database.Statement
    getAllReviewMonths: Database.Statement
    getReviewById: Database.Statement
    getQuestionsForItem: Database.Statement
    getAllQuestions: Database.Statement
    getQuestionById: Database.Statement
    flagQuestion: Database.Statement
    updateTopicStatus: Database.Statement
    deleteReviewsForItems: Database.Statement
    deleteQuestionsForItems: Database.Statement
  }

  constructor(db: Database.Database, callbacks?: LearningDirtyCallbacks) {
    this.db = db
    this.callbacks = callbacks
    this.stmts = {
      getDeletedAt: db.prepare(
        'SELECT deletedAt FROM learning_items WHERE id = ? AND deletedAt IS NOT NULL'
      ),
      upsertItem: db.prepare(`
        INSERT INTO learning_items (
          id, source, topicId, topicTitle, conceptRef, title, originalGoalId, note,
          startAt, startStep, startDue, status,
          step, dueDate, missStreak, lastMissDay, sureMiss,
          createdAt, updatedAt, deletedAt
        ) VALUES (
          @id, @source, @topicId, @topicTitle, @conceptRef, @title, @originalGoalId, @note,
          @startAt, @startStep, @startDue, @status,
          @step, @dueDate, @missStreak, @lastMissDay, @sureMiss,
          @createdAt, @updatedAt, @deletedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          source = excluded.source,
          topicId = excluded.topicId,
          topicTitle = excluded.topicTitle,
          conceptRef = excluded.conceptRef,
          title = excluded.title,
          originalGoalId = excluded.originalGoalId,
          note = excluded.note,
          startAt = excluded.startAt,
          startStep = excluded.startStep,
          startDue = excluded.startDue,
          status = excluded.status,
          step = excluded.step,
          dueDate = excluded.dueDate,
          missStreak = excluded.missStreak,
          lastMissDay = excluded.lastMissDay,
          sureMiss = excluded.sureMiss,
          createdAt = excluded.createdAt,
          updatedAt = excluded.updatedAt,
          deletedAt = excluded.deletedAt
      `),
      upsertQuestion: db.prepare(`
        INSERT INTO learning_questions (
          id, itemId, question, answerKey, why, mode, seconds, flaggedAt, createdAt, updatedAt
        ) VALUES (
          @id, @itemId, @question, @answerKey, @why, @mode, @seconds, @flaggedAt, @createdAt, @updatedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          question = excluded.question,
          answerKey = excluded.answerKey,
          why = excluded.why,
          mode = excluded.mode,
          seconds = excluded.seconds,
          flaggedAt = COALESCE(excluded.flaggedAt, learning_questions.flaggedAt),
          updatedAt = excluded.updatedAt
      `),
      insertReviewIgnore: db.prepare(`
        INSERT OR IGNORE INTO learning_reviews (
          id, itemId, questionId, question, answerKey, at, day, kind, result,
          regradeOf, said, hints, sure, mode, seconds, source
        ) VALUES (
          @id, @itemId, @questionId, @question, @answerKey, @at, @day, @kind, @result,
          @regradeOf, @said, @hints, @sure, @mode, @seconds, @source
        )
      `),
      getItemById: db.prepare('SELECT * FROM learning_items WHERE id = ? AND deletedAt IS NULL'),
      getItemByIdIncludingDeleted: db.prepare('SELECT * FROM learning_items WHERE id = ?'),
      getItemByOriginalGoalId: db.prepare(
        'SELECT * FROM learning_items WHERE originalGoalId = ? AND deletedAt IS NULL LIMIT 1'
      ),
      getAllItems: db.prepare(
        'SELECT * FROM learning_items WHERE deletedAt IS NULL ORDER BY dueDate ASC, step ASC, createdAt ASC'
      ),
      getAllItemsIncludingDeleted: db.prepare(
        'SELECT * FROM learning_items ORDER BY createdAt ASC'
      ),
      getActiveItemsByTopic: db.prepare(
        "SELECT * FROM learning_items WHERE topicId = ? AND status = 'active' AND deletedAt IS NULL ORDER BY dueDate ASC, step ASC, id ASC"
      ),
      getItemsByTopicIncludingDeleted: db.prepare(
        'SELECT * FROM learning_items WHERE topicId = ? ORDER BY id ASC'
      ),
      getDueItems: db.prepare(
        "SELECT * FROM learning_items WHERE status = 'active' AND deletedAt IS NULL AND dueDate <= ? ORDER BY dueDate ASC, step ASC, id ASC"
      ),
      getPausedTopics: db.prepare(
        "SELECT DISTINCT topicId, topicTitle, source FROM learning_items WHERE status = 'paused' AND deletedAt IS NULL ORDER BY topicTitle ASC"
      ),
      updateItemComputed: db.prepare(`
        UPDATE learning_items
        SET step = @step, dueDate = @dueDate, missStreak = @missStreak, lastMissDay = @lastMissDay, sureMiss = @sureMiss
        WHERE id = @id
      `),
      getReviewsForItem: db.prepare(
        'SELECT * FROM learning_reviews WHERE itemId = ? ORDER BY at ASC, id ASC'
      ),
      getAllReviews: db.prepare('SELECT * FROM learning_reviews ORDER BY at ASC, id ASC'),
      getReviewsForMonth: db.prepare(
        'SELECT * FROM learning_reviews WHERE substr(day, 1, 7) = ? ORDER BY at ASC, id ASC'
      ),
      getAllReviewMonths: db.prepare(
        'SELECT DISTINCT substr(day, 1, 7) AS month FROM learning_reviews ORDER BY month ASC'
      ),
      getReviewById: db.prepare('SELECT * FROM learning_reviews WHERE id = ?'),
      getQuestionsForItem: db.prepare(
        'SELECT * FROM learning_questions WHERE itemId = ? ORDER BY createdAt ASC, id ASC'
      ),
      getAllQuestions: db.prepare(
        'SELECT * FROM learning_questions ORDER BY createdAt ASC, id ASC'
      ),
      getQuestionById: db.prepare('SELECT * FROM learning_questions WHERE id = ?'),
      flagQuestion: db.prepare(
        'UPDATE learning_questions SET flaggedAt = ?, updatedAt = ? WHERE id = ?'
      ),
      updateTopicStatus: db.prepare(
        'UPDATE learning_items SET status = ?, updatedAt = ? WHERE topicId = ? AND deletedAt IS NULL'
      ),
      deleteReviewsForItems: db.prepare(
        'DELETE FROM learning_reviews WHERE itemId IN (SELECT value FROM json_each(?))'
      ),
      deleteQuestionsForItems: db.prepare(
        'DELETE FROM learning_questions WHERE itemId IN (SELECT value FROM json_each(?))'
      )
    }
  }

  private itemParams(item: LearningItem): Record<string, unknown> {
    return {
      id: item.id,
      source: item.source,
      topicId: item.topicId,
      topicTitle: item.topicTitle,
      conceptRef: item.conceptRef ?? null,
      title: item.title,
      originalGoalId: item.originalGoalId ?? null,
      note: item.note ?? null,
      startAt: item.startAt,
      startStep: item.startStep,
      startDue: item.startDue,
      status: item.status,
      step: item.step,
      dueDate: item.dueDate,
      missStreak: item.missStreak,
      lastMissDay: item.lastMissDay ?? null,
      sureMiss: item.sureMiss ? 1 : 0,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      deletedAt: item.deletedAt ?? null
    }
  }

  public createEraItem(params: {
    id: string
    title: string
    originDate: string
    originalGoalId?: string
    note?: string
    now?: string
  }): LearningItem {
    const now = params.now ?? new Date().toISOString()
    const startDue = shiftDate(params.originDate, 1)
    let updatedAt = now
    const prev = this.stmts.getDeletedAt.get(params.id) as { deletedAt: string } | undefined
    if (prev) {
      const time = Math.max(Date.parse(now), Date.parse(prev.deletedAt) + OUTLIVE_DELETION_MS)
      updatedAt = new Date(time).toISOString()
    }
    const item: LearningItem = {
      id: params.id,
      source: 'era',
      topicId: params.id,
      topicTitle: params.title.trim(),
      title: params.title.trim(),
      originalGoalId: params.originalGoalId,
      note: params.note?.trim() || undefined,
      startAt: now,
      startStep: 1,
      startDue,
      status: 'active',
      step: 1,
      dueDate: startDue,
      missStreak: 0,
      sureMiss: false,
      createdAt: now,
      updatedAt
    }
    this.stmts.upsertItem.run(this.itemParams(item))
    this.callbacks?.markDirtyLearning?.()
    return item
  }

  public upsertItem(item: LearningItem, markDirty = true): void {
    this.stmts.upsertItem.run(this.itemParams(item))
    if (markDirty) this.callbacks?.markDirtyLearning?.()
  }

  public upsertItems(items: LearningItem[], markDirty = false): void {
    this.db.transaction(() => {
      for (const item of items) this.stmts.upsertItem.run(this.itemParams(item))
    })()
    if (markDirty && items.length > 0) this.callbacks?.markDirtyLearning?.()
  }

  public upsertQuestion(question: LearningQuestion, markDirty = true): void {
    this.stmts.upsertQuestion.run({
      id: question.id,
      itemId: question.itemId,
      question: question.question,
      answerKey: question.answerKey,
      why: question.why ?? null,
      mode: question.mode,
      seconds: question.seconds ?? null,
      flaggedAt: question.flaggedAt ?? null,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt
    })
    if (markDirty) this.callbacks?.markDirtyLearning?.()
  }

  public upsertQuestions(questions: LearningQuestion[], markDirty = false): void {
    this.db.transaction(() => {
      for (const q of questions) this.upsertQuestion(q, false)
    })()
    if (markDirty && questions.length > 0) this.callbacks?.markDirtyLearning?.()
  }

  /** Inserts a review if its ID does not exist yet. Returns true when inserted. */
  public insertReview(review: LearningReview, markDirty = true): boolean {
    const info = this.stmts.insertReviewIgnore.run({
      id: review.id,
      itemId: review.itemId,
      questionId: review.questionId ?? null,
      question: review.question ?? null,
      answerKey: review.answerKey ?? null,
      at: review.at,
      day: review.day,
      kind: review.kind,
      result: review.result ?? null,
      regradeOf: review.regradeOf ?? null,
      said: review.said ?? null,
      hints: review.hints ?? null,
      sure: review.sure === undefined ? null : review.sure ? 1 : 0,
      mode: review.mode,
      seconds: review.seconds ?? null,
      source: review.source
    })
    if (info.changes > 0) {
      if (markDirty) this.callbacks?.markDirtyReviewMonth?.(review.day.slice(0, 7))
      return true
    }
    return false
  }

  public insertReviews(reviews: LearningReview[], markDirty = false): number {
    let inserted = 0
    const months = new Set<string>()
    this.db.transaction(() => {
      for (const r of reviews) {
        if (this.insertReview(r, false)) {
          inserted++
          months.add(r.day.slice(0, 7))
        }
      }
    })()
    if (markDirty) {
      for (const m of months) this.callbacks?.markDirtyReviewMonth?.(m)
    }
    return inserted
  }

  /** Recomputes computed columns for a single item from its review history. */
  public recomputeItem(itemId: string): LearningItem | null {
    const item = this.getItemByIdIncludingDeleted(itemId)
    if (!item) return null
    const reviews = this.getReviewsForItem(itemId)
    const state = replayRecallSchedule(item, reviews)
    this.stmts.updateItemComputed.run({
      id: itemId,
      step: state.step,
      dueDate: state.dueDate,
      missStreak: state.missStreak,
      lastMissDay: state.lastMissDay,
      sureMiss: state.sureMiss ? 1 : 0
    })
    return {
      ...item,
      step: state.step,
      dueDate: state.dueDate,
      missStreak: state.missStreak,
      lastMissDay: state.lastMissDay ?? undefined,
      sureMiss: state.sureMiss
    }
  }

  public recomputeItems(itemIds: Iterable<string>): void {
    const ids = [...new Set(itemIds)]
    if (ids.length === 0) return
    this.db.transaction(() => {
      for (const id of ids) this.recomputeItem(id)
    })()
  }

  public recomputeAllItems(): void {
    const items = this.getAllItemsIncludingDeleted()
    this.recomputeItems(items.map((i) => i.id))
  }

  public getItemById(id: string): LearningItem | null {
    const row = this.stmts.getItemById.get(id) as LearningItemRow | undefined
    return row ? mapItemRow(row) : null
  }

  public getItemByIdIncludingDeleted(id: string): LearningItem | null {
    const row = this.stmts.getItemByIdIncludingDeleted.get(id) as LearningItemRow | undefined
    return row ? mapItemRow(row) : null
  }

  public getItemByOriginalGoalId(goalId: string): LearningItem | null {
    const row = this.stmts.getItemByOriginalGoalId.get(goalId) as LearningItemRow | undefined
    return row ? mapItemRow(row) : null
  }

  public getAllItems(): LearningItem[] {
    return (this.stmts.getAllItems.all() as LearningItemRow[]).map(mapItemRow)
  }

  public getAllItemsIncludingDeleted(): LearningItem[] {
    return (this.stmts.getAllItemsIncludingDeleted.all() as LearningItemRow[]).map(mapItemRow)
  }

  public getActiveItemsByTopic(topicId: string): LearningItem[] {
    return (this.stmts.getActiveItemsByTopic.all(topicId) as LearningItemRow[]).map(mapItemRow)
  }

  public getItemsByTopicIncludingDeleted(topicId: string): LearningItem[] {
    return (this.stmts.getItemsByTopicIncludingDeleted.all(topicId) as LearningItemRow[]).map(
      mapItemRow
    )
  }

  public getDueItems(date: string): LearningItem[] {
    return (this.stmts.getDueItems.all(date) as LearningItemRow[]).map(mapItemRow)
  }

  public getPausedTopics(): PausedRecallTopic[] {
    return this.stmts.getPausedTopics.all() as PausedRecallTopic[]
  }

  public setTopicPaused(topicId: string, paused: boolean): void {
    const now = new Date().toISOString()
    const { changes } = this.stmts.updateTopicStatus.run(paused ? 'paused' : 'active', now, topicId)
    if (changes > 0) this.callbacks?.markDirtyLearning?.()
  }

  public getReviewsForItem(itemId: string): LearningReview[] {
    return (this.stmts.getReviewsForItem.all(itemId) as LearningReviewRow[]).map(mapReviewRow)
  }

  public getAllReviews(): LearningReview[] {
    return (this.stmts.getAllReviews.all() as LearningReviewRow[]).map(mapReviewRow)
  }

  public getReviewsForMonth(month: string): LearningReview[] {
    return (this.stmts.getReviewsForMonth.all(month) as LearningReviewRow[]).map(mapReviewRow)
  }

  public getAllReviewMonths(): string[] {
    return (this.stmts.getAllReviewMonths.all() as Array<{ month: string }>).map((r) => r.month)
  }

  public getReviewById(reviewId: string): LearningReview | null {
    const row = this.stmts.getReviewById.get(reviewId) as LearningReviewRow | undefined
    return row ? mapReviewRow(row) : null
  }

  public getQuestionsForItem(itemId: string): LearningQuestion[] {
    return (this.stmts.getQuestionsForItem.all(itemId) as LearningQuestionRow[]).map(mapQuestionRow)
  }

  public getAllQuestions(): LearningQuestion[] {
    return (this.stmts.getAllQuestions.all() as LearningQuestionRow[]).map(mapQuestionRow)
  }

  public getQuestionById(id: string): LearningQuestion | null {
    const row = this.stmts.getQuestionById.get(id) as LearningQuestionRow | undefined
    return row ? mapQuestionRow(row) : null
  }

  public flagQuestion(questionId: string, at = new Date().toISOString()): boolean {
    const { changes } = this.stmts.flagQuestion.run(at, at, questionId)
    if (changes > 0) this.callbacks?.markDirtyLearning?.()
    return changes > 0
  }

  public updateItemNote(itemId: string, note: string): LearningItem | null {
    const item = this.getItemById(itemId)
    if (!item) return null
    const now = new Date().toISOString()
    const updated: LearningItem = { ...item, note: note.trim() || undefined, updatedAt: now }
    this.upsertItem(updated, true)
    return updated
  }

  public updateItemTitleAndNote(itemId: string, title: string, note?: string): void {
    const item = this.getItemById(itemId)
    if (!item) return
    const trimmedTitle = title.trim() || item.title
    const trimmedNote = note?.trim() || undefined
    if (item.title === trimmedTitle && item.note === trimmedNote) return
    const now = new Date().toISOString()
    this.upsertItem(
      {
        ...item,
        title: trimmedTitle,
        topicTitle: item.source === 'era' ? trimmedTitle : item.topicTitle,
        note: trimmedNote,
        updatedAt: now
      },
      true
    )
  }

  /** Removes an item only if it has zero recorded reviews (used when reopening an original task). */
  public removeUnreviewedItem(itemId: string): boolean {
    const item = this.getItemById(itemId)
    if (!item) return false
    const reviewCount = (
      this.db
        .prepare('SELECT COUNT(*) AS count FROM learning_reviews WHERE itemId = ?')
        .get(itemId) as {
        count: number
      }
    ).count
    if (reviewCount > 0) return false
    const now = new Date().toISOString()
    this.upsertItem({ ...item, deletedAt: now, updatedAt: now }, true)
    return true
  }

  /** Soft-deletes items and hard-deletes their questions/reviews (SPEC-003 disconnect removal). */
  public removeItems(itemIds: string[]): void {
    if (itemIds.length === 0) return
    const now = new Date().toISOString()
    const idsJson = JSON.stringify(itemIds)
    const months = new Set<string>()
    this.db.transaction(() => {
      const reviewRows = this.db
        .prepare(
          'SELECT DISTINCT substr(day, 1, 7) AS month FROM learning_reviews WHERE itemId IN (SELECT value FROM json_each(?))'
        )
        .all(idsJson) as Array<{ month: string }>
      for (const r of reviewRows) months.add(r.month)
      for (const id of itemIds) {
        const item = this.getItemByIdIncludingDeleted(id)
        if (item) {
          this.upsertItem({ ...item, deletedAt: now, updatedAt: now }, false)
        }
      }
      this.stmts.deleteReviewsForItems.run(idsJson)
      this.stmts.deleteQuestionsForItems.run(idsJson)
    })()
    this.callbacks?.markDirtyLearning?.()
    for (const m of months) this.callbacks?.markDirtyReviewMonth?.(m)
  }

  public removeAllMadData(): string[] {
    const madItems = this.getAllItemsIncludingDeleted().filter((i) => i.source === 'mad')
    const ids = madItems.map((i) => i.id)
    const topicIds = [...new Set(madItems.map((i) => i.topicId))]
    this.removeItems(ids)
    return topicIds
  }

  public deleteQuestionsAndReviewsForDeletedItems(): void {
    const deletedIds = this.getAllItemsIncludingDeleted()
      .filter((i) => Boolean(i.deletedAt))
      .map((i) => i.id)
    if (deletedIds.length === 0) return
    const idsJson = JSON.stringify(deletedIds)
    this.db.transaction(() => {
      this.stmts.deleteReviewsForItems.run(idsJson)
      this.stmts.deleteQuestionsForItems.run(idsJson)
    })()
  }
}
