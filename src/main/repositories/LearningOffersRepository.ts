import type Database from 'better-sqlite3'
import type { LearningOffer, LearningOfferKind } from '@shared/types/learning'

interface LearningOfferRow {
  id: string
  topicId: string
  kind: string
  title: string
  task: string | null
  ask: string | null
  minutes: number | null
  goalId: string | null
  hiddenOn: string | null
  report: string | null
  doneAt: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

function mapOfferRow(r: LearningOfferRow): LearningOffer {
  return {
    id: r.id,
    topicId: r.topicId,
    kind: r.kind as LearningOfferKind,
    title: r.title,
    task: r.task ?? undefined,
    ask: r.ask ?? undefined,
    minutes: r.minutes ?? undefined,
    goalId: r.goalId ?? undefined,
    hiddenOn: r.hiddenOn ?? undefined,
    report: r.report ?? undefined,
    doneAt: r.doneAt ?? undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt ?? undefined
  }
}

export class LearningOffersRepository {
  private readonly db: Database.Database
  private readonly markDirty?: () => void
  private readonly stmts: {
    upsert: Database.Statement
    getById: Database.Statement
    getAllIncludingDeleted: Database.Statement
    getByTopic: Database.Statement
    getByGoalId: Database.Statement
    deleteByTopicIds: Database.Statement
  }

  constructor(db: Database.Database, markDirty?: () => void) {
    this.db = db
    this.markDirty = markDirty
    this.stmts = {
      upsert: db.prepare(`
        INSERT INTO learning_offers (
          id, topicId, kind, title, task, ask, minutes, goalId, hiddenOn, report, doneAt,
          createdAt, updatedAt, deletedAt
        ) VALUES (
          @id, @topicId, @kind, @title, @task, @ask, @minutes, @goalId, @hiddenOn, @report, @doneAt,
          @createdAt, @updatedAt, @deletedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          topicId = excluded.topicId,
          kind = excluded.kind,
          title = excluded.title,
          task = excluded.task,
          ask = excluded.ask,
          minutes = excluded.minutes,
          goalId = excluded.goalId,
          hiddenOn = excluded.hiddenOn,
          report = excluded.report,
          doneAt = excluded.doneAt,
          createdAt = excluded.createdAt,
          updatedAt = excluded.updatedAt,
          deletedAt = excluded.deletedAt
      `),
      getById: db.prepare('SELECT * FROM learning_offers WHERE id = ? AND deletedAt IS NULL'),
      getAllIncludingDeleted: db.prepare('SELECT * FROM learning_offers ORDER BY createdAt ASC'),
      getByTopic: db.prepare(
        'SELECT * FROM learning_offers WHERE topicId = ? AND deletedAt IS NULL ORDER BY createdAt DESC, id ASC'
      ),
      getByGoalId: db.prepare(
        'SELECT * FROM learning_offers WHERE goalId = ? AND deletedAt IS NULL LIMIT 1'
      ),
      deleteByTopicIds: db.prepare(
        'UPDATE learning_offers SET deletedAt = ?, updatedAt = ? WHERE topicId IN (SELECT value FROM json_each(?)) AND deletedAt IS NULL'
      )
    }
  }

  public upsertOffer(offer: LearningOffer, markDirty = true): void {
    this.stmts.upsert.run({
      id: offer.id,
      topicId: offer.topicId,
      kind: offer.kind,
      title: offer.title,
      task: offer.task ?? null,
      ask: offer.ask ?? null,
      minutes: offer.minutes ?? null,
      goalId: offer.goalId ?? null,
      hiddenOn: offer.hiddenOn ?? null,
      report: offer.report ?? null,
      doneAt: offer.doneAt ?? null,
      createdAt: offer.createdAt,
      updatedAt: offer.updatedAt,
      deletedAt: offer.deletedAt ?? null
    })
    if (markDirty) this.markDirty?.()
  }

  public upsertOffers(offers: LearningOffer[], markDirty = false): void {
    this.db.transaction(() => {
      for (const offer of offers) this.upsertOffer(offer, false)
    })()
    if (markDirty && offers.length > 0) this.markDirty?.()
  }

  public getById(id: string): LearningOffer | null {
    const row = this.stmts.getById.get(id) as LearningOfferRow | undefined
    return row ? mapOfferRow(row) : null
  }

  public getAllIncludingDeleted(): LearningOffer[] {
    return (this.stmts.getAllIncludingDeleted.all() as LearningOfferRow[]).map(mapOfferRow)
  }

  public getByTopic(topicId: string): LearningOffer[] {
    return (this.stmts.getByTopic.all(topicId) as LearningOfferRow[]).map(mapOfferRow)
  }

  public getByGoalId(goalId: string): LearningOffer | null {
    const row = this.stmts.getByGoalId.get(goalId) as LearningOfferRow | undefined
    return row ? mapOfferRow(row) : null
  }

  public deleteForTopics(topicIds: string[]): void {
    if (topicIds.length === 0) return
    const now = new Date().toISOString()
    this.stmts.deleteByTopicIds.run(now, now, JSON.stringify(topicIds))
    this.markDirty?.()
  }

  public getCompletedMissionsWithReports(topicId?: string): LearningOffer[] {
    const rows = topicId
      ? (this.db
          .prepare(
            "SELECT * FROM learning_offers WHERE kind = 'mission' AND topicId = ? AND doneAt IS NOT NULL AND deletedAt IS NULL ORDER BY doneAt ASC"
          )
          .all(topicId) as LearningOfferRow[])
      : (this.db
          .prepare(
            "SELECT * FROM learning_offers WHERE kind = 'mission' AND doneAt IS NOT NULL AND deletedAt IS NULL ORDER BY doneAt ASC"
          )
          .all() as LearningOfferRow[])
    return rows.map(mapOfferRow)
  }
}
