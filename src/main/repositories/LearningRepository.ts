import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  type LearningTrack,
  type LearningTrackStatus,
  type LearningRevisionStatus,
  type LearningStage
} from '@shared/types/learning'
import { localDateStr, shiftDate } from '@shared/date'

/** A deletion wins a sync merge unless the other copy is newer by more than the clock tolerance. */
const OUTLIVE_DELETION_MS = 61_000

/**
 * Skips the scheduled stages whose task is about to be deleted for good, so the track can go on.
 * Must run before the delete: the stage's reference to the task is cleared with the row, and a
 * stage without one can just as well be waiting for its task to arrive from another device.
 * Returns how many stages were skipped.
 */
export function skipStagesOfPurgedGoals(db: Database.Database, goalIds: string[]): number {
  if (goalIds.length === 0) return 0
  const ids = JSON.stringify(goalIds)
  const now = new Date().toISOString()
  let changes = 0
  for (const [n, stage] of [1, 2, 3].entries()) {
    const day = (['day1', 'day7', 'day30'] as const)[n]
    changes += db
      .prepare(
        `UPDATE learning_tracks SET ${day}Status = 'skipped', currentStage = ${stage + 1},
           status = '${stage === 3 ? 'paused' : 'active'}', updatedAt = ?
         WHERE deletedAt IS NULL AND status = 'active' AND ${day}Status = 'scheduled'
           AND ${day}GoalId IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (SELECT 1 FROM daily_goals g
             WHERE g.learningTrackId = learning_tracks.id AND g.learningStage = ${stage}
               AND g.deletedAt IS NULL AND g.id NOT IN (SELECT value FROM json_each(?)))`
      )
      .run(now, ids, ids).changes
  }
  return changes
}

interface LearningDirtyCallbacks {
  markDirtyLearning?: () => void
}

interface LearningTrackRow {
  id: string
  title: string
  originalGoalId: string | null
  originDate: string
  currentStage: number
  status: string
  day1Date: string
  day1Status: string
  day1GoalId: string | null
  day1CompletedAt: string | null
  day7Date: string
  day7Status: string
  day7GoalId: string | null
  day7CompletedAt: string | null
  day30Date: string
  day30Status: string
  day30GoalId: string | null
  day30CompletedAt: string | null
  note?: string | null
  createdAt: string
  updatedAt: string | null
  deletedAt: string | null
}

export class LearningRepository {
  private db: Database.Database
  private callbacks?: LearningDirtyCallbacks

  private stmts: {
    getDeletedAt: Database.Statement
    upsertTrack: Database.Statement
    relinkTrack: Database.Statement
    getAllTracksIncludingDeleted: Database.Statement
    updateTrack: Database.Statement
    getTrackById: Database.Statement
    getTrackByOriginalGoalId: Database.Statement
    getActiveTracks: Database.Statement
    getMasteredTracks: Database.Statement
    getAllTracks: Database.Statement
    deleteTrack: Database.Statement
    getPendingRevisions: Database.Statement
    updateStageScheduled: (stage: LearningStage) => Database.Statement
    updateStageCompleted: (stage: LearningStage) => Database.Statement
  }

  constructor(db: Database.Database, callbacks?: LearningDirtyCallbacks) {
    this.db = db
    this.callbacks = callbacks

    this.stmts = {
      getDeletedAt: this.db.prepare(
        'SELECT deletedAt FROM learning_tracks WHERE id = ? AND deletedAt IS NOT NULL'
      ),
      // Goal references that do not exist locally (yet) are stored as NULL.
      upsertTrack: this.db.prepare(`
        INSERT INTO learning_tracks (id, title, originalGoalId, originDate, currentStage, status, day1Date, day1Status, day1GoalId, day1CompletedAt, day7Date, day7Status, day7GoalId, day7CompletedAt, day30Date, day30Status, day30GoalId, day30CompletedAt, note, createdAt, updatedAt, deletedAt)
        VALUES (
          @id,
          @title,
          (SELECT id FROM daily_goals WHERE id = @originalGoalId),
          @originDate,
          @currentStage,
          @status,
          @day1Date,
          @day1Status,
          (SELECT id FROM daily_goals WHERE id = @day1GoalId),
          @day1CompletedAt,
          @day7Date,
          @day7Status,
          (SELECT id FROM daily_goals WHERE id = @day7GoalId),
          @day7CompletedAt,
          @day30Date,
          @day30Status,
          (SELECT id FROM daily_goals WHERE id = @day30GoalId),
          @day30CompletedAt,
          @note,
          @createdAt,
          @updatedAt,
          @deletedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          originalGoalId = excluded.originalGoalId,
          originDate = excluded.originDate,
          currentStage = excluded.currentStage,
          status = excluded.status,
          day1Date = excluded.day1Date,
          day1Status = excluded.day1Status,
          day1GoalId = excluded.day1GoalId,
          day1CompletedAt = excluded.day1CompletedAt,
          day7Date = excluded.day7Date,
          day7Status = excluded.day7Status,
          day7GoalId = excluded.day7GoalId,
          day7CompletedAt = excluded.day7CompletedAt,
          day30Date = excluded.day30Date,
          day30Status = excluded.day30Status,
          day30GoalId = excluded.day30GoalId,
          day30CompletedAt = excluded.day30CompletedAt,
          note = excluded.note,
          createdAt = excluded.createdAt,
          updatedAt = excluded.updatedAt,
          deletedAt = excluded.deletedAt
      `),
      relinkTrack: this.db.prepare(`
        UPDATE learning_tracks SET
          originalGoalId = COALESCE(originalGoalId, (SELECT id FROM daily_goals WHERE id = @originalGoalId)),
          day1GoalId = COALESCE(day1GoalId, (SELECT id FROM daily_goals WHERE id = @day1GoalId AND @day1Date = learning_tracks.day1Date)),
          day7GoalId = COALESCE(day7GoalId, (SELECT id FROM daily_goals WHERE id = @day7GoalId AND @day7Date = learning_tracks.day7Date)),
          day30GoalId = COALESCE(day30GoalId, (SELECT id FROM daily_goals WHERE id = @day30GoalId AND @day30Date = learning_tracks.day30Date))
        WHERE id = @id
      `),
      getAllTracksIncludingDeleted: this.db.prepare(`
        SELECT * FROM learning_tracks ORDER BY originDate DESC
      `),
      updateTrack: this.db.prepare(`
        UPDATE learning_tracks SET
          title = @title,
          originalGoalId = @originalGoalId,
          originDate = @originDate,
          currentStage = @currentStage,
          status = @status,
          day1Date = @day1Date,
          day1Status = @day1Status,
          day1GoalId = @day1GoalId,
          day1CompletedAt = @day1CompletedAt,
          day7Date = @day7Date,
          day7Status = @day7Status,
          day7GoalId = @day7GoalId,
          day7CompletedAt = @day7CompletedAt,
          day30Date = @day30Date,
          day30Status = @day30Status,
          day30GoalId = @day30GoalId,
          day30CompletedAt = @day30CompletedAt,
          note = @note,
          updatedAt = @updatedAt,
          deletedAt = @deletedAt
        WHERE id = @id
      `),
      getTrackById: this.db.prepare(`
        SELECT * FROM learning_tracks WHERE id = ? AND deletedAt IS NULL
      `),
      getTrackByOriginalGoalId: this.db.prepare(`
        SELECT * FROM learning_tracks WHERE originalGoalId = ? AND deletedAt IS NULL LIMIT 1
      `),
      getActiveTracks: this.db.prepare(`
        SELECT * FROM learning_tracks WHERE status = 'active' AND deletedAt IS NULL ORDER BY originDate DESC
      `),
      getMasteredTracks: this.db.prepare(`
        SELECT * FROM learning_tracks WHERE status = 'mastered' AND deletedAt IS NULL ORDER BY updatedAt DESC
      `),
      getAllTracks: this.db.prepare(`
        SELECT * FROM learning_tracks WHERE deletedAt IS NULL ORDER BY originDate DESC
      `),
      deleteTrack: this.db.prepare(`
        UPDATE learning_tracks SET deletedAt = ?, updatedAt = ?, status = 'deleted' WHERE id = ?
      `),
      getPendingRevisions: this.db.prepare(`
        SELECT * FROM learning_tracks
        WHERE deletedAt IS NULL
          AND status = 'active'
          AND (
            (day1Date <= ? AND day1Status = 'pending')
            OR (day7Date <= ? AND day7Status = 'pending' AND day1Status IN ('completed', 'skipped'))
            OR (day30Date <= ? AND day30Status = 'pending' AND day7Status IN ('completed', 'skipped'))
          )
        ORDER BY originDate ASC
      `),
      updateStageScheduled: (stage: LearningStage) => {
        const goalCol = stage === 1 ? 'day1GoalId' : stage === 2 ? 'day7GoalId' : 'day30GoalId'
        const statusCol = stage === 1 ? 'day1Status' : stage === 2 ? 'day7Status' : 'day30Status'
        return this.db.prepare(`
          UPDATE learning_tracks
          SET ${statusCol} = 'scheduled', ${goalCol} = ?, updatedAt = ?
          WHERE id = ? AND deletedAt IS NULL
        `)
      },
      updateStageCompleted: (stage: LearningStage) => {
        const statusCol = stage === 1 ? 'day1Status' : stage === 2 ? 'day7Status' : 'day30Status'
        const completedCol =
          stage === 1 ? 'day1CompletedAt' : stage === 2 ? 'day7CompletedAt' : 'day30CompletedAt'
        const nextStage = stage + 1
        // A late revision moves the next one, so the gap between them is kept
        const spacing = { 1: ['day7Date', 6], 2: ['day30Date', 23], 3: null } as const
        const next = spacing[stage]
        const shiftNext = next
          ? `${next[0]} = CASE WHEN ${next[0].replace('Date', 'Status')} = 'pending'
               THEN MAX(${next[0]}, date(?, '+${next[1]} days')) ELSE ${next[0]} END,`
          : ''
        // An earlier stage that is caught up later must not set the track back
        const status =
          stage === 3
            ? "'mastered'"
            : "CASE WHEN day30Status = 'completed' THEN 'mastered' ELSE status END"
        return this.db.prepare(`
          UPDATE learning_tracks
          SET ${statusCol} = 'completed',
              ${completedCol} = ?,
              ${shiftNext}
              currentStage = MAX(currentStage, ${nextStage}),
              status = ${status},
              updatedAt = ?
          WHERE id = ? AND deletedAt IS NULL
        `)
      }
    }
  }

  private mapTrackRow(r: LearningTrackRow): LearningTrack {
    return {
      id: r.id,
      title: r.title,
      originalGoalId: r.originalGoalId || undefined,
      originDate: r.originDate,
      currentStage: Number(r.currentStage),
      status: r.status as LearningTrackStatus,
      day1Date: r.day1Date,
      day1Status: r.day1Status as LearningRevisionStatus,
      day1GoalId: r.day1GoalId || undefined,
      day1CompletedAt: r.day1CompletedAt || undefined,
      day7Date: r.day7Date,
      day7Status: r.day7Status as LearningRevisionStatus,
      day7GoalId: r.day7GoalId || undefined,
      day7CompletedAt: r.day7CompletedAt || undefined,
      day30Date: r.day30Date,
      day30Status: r.day30Status as LearningRevisionStatus,
      day30GoalId: r.day30GoalId || undefined,
      day30CompletedAt: r.day30CompletedAt || undefined,
      note: r.note || undefined,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt || undefined,
      deletedAt: r.deletedAt || undefined
    }
  }

  private trackParams(track: LearningTrack): Record<string, unknown> {
    return {
      id: track.id,
      title: track.title,
      originalGoalId: track.originalGoalId ?? null,
      originDate: track.originDate,
      currentStage: track.currentStage,
      status: track.status,
      day1Date: track.day1Date,
      day1Status: track.day1Status,
      day1GoalId: track.day1GoalId ?? null,
      day1CompletedAt: track.day1CompletedAt ?? null,
      day7Date: track.day7Date,
      day7Status: track.day7Status,
      day7GoalId: track.day7GoalId ?? null,
      day7CompletedAt: track.day7CompletedAt ?? null,
      day30Date: track.day30Date,
      day30Status: track.day30Status,
      day30GoalId: track.day30GoalId ?? null,
      day30CompletedAt: track.day30CompletedAt ?? null,
      note: track.note ?? null,
      createdAt: track.createdAt,
      updatedAt: track.updatedAt ?? new Date().toISOString(),
      deletedAt: track.deletedAt ?? null
    }
  }

  public async createTrack(
    title: string,
    originDate: string,
    options?: {
      id?: string
      originalGoalId?: string
      note?: string
    }
  ): Promise<LearningTrack> {
    const now = new Date().toISOString()
    const track: LearningTrack = {
      id: options?.id ?? randomUUID(),
      title: title.trim(),
      originalGoalId: options?.originalGoalId,
      originDate,
      currentStage: 1,
      status: 'active',
      day1Date: shiftDate(originDate, 1),
      day1Status: 'pending',
      day7Date: shiftDate(originDate, 7),
      day7Status: 'pending',
      day30Date: shiftDate(originDate, 30),
      day30Status: 'pending',
      note: options?.note?.trim() || undefined,
      createdAt: now,
      updatedAt: now
    }

    // A cancelled track starts over; it has to outlive its own deletion in a sync
    const previous = this.stmts.getDeletedAt.get(track.id) as { deletedAt: string } | undefined
    if (previous) {
      const time = Math.max(Date.now(), Date.parse(previous.deletedAt) + OUTLIVE_DELETION_MS)
      track.updatedAt = new Date(time).toISOString()
    }
    this.stmts.upsertTrack.run(this.trackParams(track))
    this.callbacks?.markDirtyLearning?.()
    return track
  }

  public upsertTracks(tracks: LearningTrack[]): void {
    this.db.transaction(() => {
      for (const track of tracks) this.stmts.upsertTrack.run(this.trackParams(track))
    })()
  }

  /** Fills in goal references that were missing when the tracks were stored. */
  public relinkTracks(tracks: LearningTrack[]): void {
    this.db.transaction(() => {
      for (const track of tracks) this.stmts.relinkTrack.run(this.trackParams(track))
    })()
  }

  public getAllTracksIncludingDeleted(): LearningTrack[] {
    const rows = this.stmts.getAllTracksIncludingDeleted.all() as LearningTrackRow[]
    return rows.map((r) => this.mapTrackRow(r))
  }

  /** Takes a track back whose first revision has not been finished. Returns whether it did. */
  public cancelTrack(id: string): boolean {
    const now = new Date().toISOString()
    const { changes } = this.db
      .prepare(
        `UPDATE learning_tracks SET deletedAt = ?, updatedAt = ?, status = 'deleted'
         WHERE id = ? AND deletedAt IS NULL AND day1Status IN ('pending', 'scheduled')`
      )
      .run(now, now, id)
    if (changes > 0) this.callbacks?.markDirtyLearning?.()
    return changes > 0
  }

  public async getTrackById(id: string): Promise<LearningTrack | null> {
    const row = this.stmts.getTrackById.get(id) as LearningTrackRow | undefined
    return row ? this.mapTrackRow(row) : null
  }

  public async getTrackByOriginalGoalId(goalId: string): Promise<LearningTrack | null> {
    const row = this.stmts.getTrackByOriginalGoalId.get(goalId) as LearningTrackRow | undefined
    return row ? this.mapTrackRow(row) : null
  }

  public async getTracks(status?: 'active' | 'mastered'): Promise<LearningTrack[]> {
    let rows: LearningTrackRow[]
    if (status === 'active') {
      rows = this.stmts.getActiveTracks.all() as LearningTrackRow[]
    } else if (status === 'mastered') {
      rows = this.stmts.getMasteredTracks.all() as LearningTrackRow[]
    } else {
      rows = this.stmts.getAllTracks.all() as LearningTrackRow[]
    }
    return rows.map((r) => this.mapTrackRow(r))
  }

  public async getPendingRevisions(date: string): Promise<LearningTrack[]> {
    const rows = this.stmts.getPendingRevisions.all(date, date, date) as LearningTrackRow[]
    return rows.map((r) => this.mapTrackRow(r))
  }

  public async markStageScheduled(
    trackId: string,
    stage: LearningStage,
    goalId: string
  ): Promise<void> {
    const now = new Date().toISOString()
    this.stmts.updateStageScheduled(stage).run(goalId, now, trackId)
    this.callbacks?.markDirtyLearning?.()
  }

  public async markStageCompleted(
    trackId: string,
    stage: LearningStage,
    completedAt = new Date().toISOString()
  ): Promise<void> {
    const now = new Date().toISOString()
    const day = localDateStr(new Date(completedAt))
    const params = stage === 3 ? [completedAt] : [completedAt, day]
    this.stmts.updateStageCompleted(stage).run(...params, now, trackId)
    this.callbacks?.markDirtyLearning?.()
  }

  /** Takes back a completed stage, unless the stage after it has already begun. */
  public reopenStage(trackId: string, stage: LearningStage, goalId: string): void {
    const days: readonly string[] = ['day1', 'day7', 'day30']
    const day = days[stage - 1]
    const next = stage < 3 ? days[stage] : undefined
    // The completion time stays: it tells sync which completion was taken back. Finishing late
    // moved the next stage, which goes back to where it was planned.
    const resetNext = next ? `${next}Date = date(originDate, '+${next.slice(3)} days'),` : ''
    const { changes } = this.db
      .prepare(
        `UPDATE learning_tracks SET ${day}Status = 'scheduled', ${resetNext}
           ${day}GoalId = ?,
           currentStage = ${stage}, status = 'active', updatedAt = ?
         WHERE id = ? AND deletedAt IS NULL AND ${day}Status = 'completed'
           ${next ? `AND ${next}Status = 'pending'` : ''}`
      )
      .run(goalId, new Date().toISOString(), trackId)
    if (changes > 0) this.callbacks?.markDirtyLearning?.()
  }

  /** Skips stages whose scheduled task was deleted, so the track can go on. */
  public skipDeletedStages(): void {
    const now = new Date().toISOString()
    let changes = 0
    for (const [n, stage] of [1, 2, 3].entries()) {
      const day = (['day1', 'day7', 'day30'] as const)[n]
      changes += this.db
        .prepare(
          `UPDATE learning_tracks SET ${day}Status = 'skipped', currentStage = ${stage + 1},
             status = '${stage === 3 ? 'paused' : 'active'}', updatedAt = ?
           WHERE deletedAt IS NULL AND status = 'active' AND ${day}Status = 'scheduled'
             AND EXISTS (SELECT 1 FROM daily_goals g WHERE g.id = ${day}GoalId
               AND g.deletedAt IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM daily_goals g
               WHERE g.learningTrackId = learning_tracks.id AND g.learningStage = ${stage}
                 AND g.deletedAt IS NULL)`
        )
        .run(now).changes
    }
    if (changes > 0) this.callbacks?.markDirtyLearning?.()
  }
}
