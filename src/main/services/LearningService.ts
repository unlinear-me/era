import { createHash } from 'crypto'
import type Database from 'better-sqlite3'
import { type Task } from '@shared/types/task'
import { type LearningTrack, type LearningStage } from '@shared/types/learning'
import { type LearningRepository } from '../repositories/LearningRepository'
import { type GoalsRepository } from '../repositories/GoalsRepository'
import { logger } from '../platform/logger'

/** Same input, same id on every device, so concurrent creations merge into one record. */
function stableId(...parts: (string | number)[]): string {
  const h = createHash('sha256').update(parts.join('\n')).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const STAGE_KEY = { 1: 'day1', 2: 'day7', 3: 'day30' } as const
const STATUS_RANK: Record<Task['status'], number> = { done: 0, in_progress: 1, planned: 2 }

function isLearningGoal(goal: Task): boolean {
  return goal.goalType === 'learning' || goal.groupTag?.trim().toLowerCase() === 'learning'
}

function pendingStage(track: LearningTrack, date: string): LearningStage | null {
  if (track.day1Status === 'pending') return track.day1Date <= date ? 1 : null
  if (track.day1Status !== 'completed' && track.day1Status !== 'skipped') return null
  if (track.day7Status === 'pending') return track.day7Date <= date ? 2 : null
  if (track.day7Status !== 'completed' && track.day7Status !== 'skipped') return null
  return track.day30Status === 'pending' && track.day30Date <= date ? 3 : null
}

interface RevisionRow {
  id: string
  status: Task['status']
  trackId: string
  stage: LearningStage
}

export class LearningService {
  private learningRepo: LearningRepository
  private goalsRepo: GoalsRepository

  private stmts: {
    getStatus: Database.Statement
    getGoalForStage: Database.Statement
    getCurrentRevisions: Database.Statement
  }

  constructor(db: Database.Database, learningRepo: LearningRepository, goalsRepo: GoalsRepository) {
    this.learningRepo = learningRepo
    this.goalsRepo = goalsRepo

    this.stmts = {
      getStatus: db.prepare('SELECT status FROM daily_goals WHERE id = ?'),
      getGoalForStage: db.prepare(`
        SELECT id, status, completedAt FROM daily_goals
        WHERE learningTrackId = ?
          AND learningStage = ?
          AND date >= ?
          AND deletedAt IS NULL
        ORDER BY CASE status WHEN 'done' THEN 0 ELSE 1 END
        LIMIT 1
      `),
      // Goals dated before the stage's due date belong to a schedule that was reset
      getCurrentRevisions: db.prepare(`
        SELECT g.id, g.status,
               g.learningTrackId AS trackId, g.learningStage AS stage
        FROM daily_goals g
        JOIN learning_tracks t ON t.id = g.learningTrackId
        WHERE g.deletedAt IS NULL
          AND g.date >= CASE g.learningStage
            WHEN 1 THEN t.day1Date WHEN 2 THEN t.day7Date ELSE t.day30Date END
        ORDER BY g.createdAt, g.id
      `)
    }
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

  /** Advances learning tracks for goals that became done, and takes it back when reopened. */
  public async onGoalsSaved(
    goals: Task[],
    previous: Map<string, Task['status']> = new Map()
  ): Promise<void> {
    for (const goal of goals) {
      if (goal.status !== 'done' && previous.get(goal.id) === 'done') {
        if (goal.learningTrackId && goal.learningStage) {
          this.learningRepo.reopenStage(goal.learningTrackId, goal.learningStage, goal.id)
        } else if (isLearningGoal(goal)) {
          await this.cancelTrackOf(goal)
        }
        continue
      }
      // Editing an already completed goal must not create or advance a track again
      if (goal.status !== 'done' || previous.get(goal.id) === 'done') continue
      if (!isLearningGoal(goal)) continue
      try {
        await this.onGoalCompleted(goal)
      } catch (err) {
        logger.error('learning', `Failed to process completed goal ${goal.id}:`, err)
      }
    }
  }

  private async onGoalCompleted(goal: Task): Promise<void> {
    if (goal.learningTrackId && goal.learningStage) {
      const track = await this.learningRepo.getTrackById(goal.learningTrackId)
      if (!track || track[`${STAGE_KEY[goal.learningStage]}Status`] === 'completed') return
      await this.learningRepo.markStageCompleted(
        track.id,
        goal.learningStage,
        goal.completedAt || new Date().toISOString()
      )
      return
    }
    if (goal.learningTrackId) return

    // Copies carried to another day belong to the same study goal
    const rootId = await this.findRootGoalId(goal)
    const trackId = stableId('learning-track', rootId)
    if (await this.learningRepo.getTrackById(trackId)) return
    if (await this.learningRepo.getTrackByOriginalGoalId(goal.id)) return

    const title = goal.title.replace(/#learning/gi, '').trim() || goal.title
    await this.learningRepo.createTrack(title, goal.effectiveDate || goal.date, {
      id: trackId,
      originalGoalId: goal.id,
      note: goal.note
    })
  }

  /** The task is not finished after all, so it has nothing to revise yet. */
  private async cancelTrackOf(goal: Task): Promise<void> {
    const trackId = stableId('learning-track', await this.findRootGoalId(goal))
    const track =
      (await this.learningRepo.getTrackById(trackId)) ??
      (await this.learningRepo.getTrackByOriginalGoalId(goal.id))
    if (!track) return
    const revision = track.day1GoalId ? await this.goalsRepo.getGoalById(track.day1GoalId) : null
    // A revision that was started is work of its own
    if (revision && revision.status !== 'planned') return
    if (this.learningRepo.cancelTrack(track.id) && revision) {
      await this.goalsRepo.deleteGoal(revision.id)
    }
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

  /** Creates planned goals for revisions due on or before `date`. Never throws. */
  public async materializeRevisionsForDate(date: string): Promise<Task[]> {
    const materialized: Task[] = []
    try {
      this.learningRepo.skipDeletedStages()
      for (const track of await this.learningRepo.getPendingRevisions(date)) {
        const stage = pendingStage(track, date)
        if (!stage) continue
        const goal = await this.materialize(track, stage, date)
        if (goal) materialized.push(goal)
      }
    } catch (err) {
      logger.error('learning', 'error materializing revisions', err)
    }
    return materialized
  }

  private async materialize(
    track: LearningTrack,
    stage: LearningStage,
    date: string
  ): Promise<Task | null> {
    const dueDate = track[`${STAGE_KEY[stage]}Date`]
    const existing = this.stmts.getGoalForStage.get(track.id, stage, dueDate) as
      { id: string; status: Task['status']; completedAt: string | null } | undefined
    if (existing) {
      // The goal arrived from another device before its track did
      if (existing.status === 'done') {
        await this.learningRepo.markStageCompleted(
          track.id,
          stage,
          existing.completedAt ?? undefined
        )
      } else {
        await this.learningRepo.markStageScheduled(track.id, stage, existing.id)
      }
      return null
    }

    const id = stableId('learning-revision', track.id, stage, date)
    if (this.stmts.getStatus.get(id)) return null // deleted by the user

    const groupColor =
      stage === 1 ? 'learning-red' : stage === 2 ? 'learning-yellow' : 'learning-green'
    const baseTitle = track.title.trim()
    const title = baseTitle.toLowerCase().startsWith('revise:') ? baseTitle : `Revise: ${baseTitle}`

    const goal = await this.goalsRepo.addGoal(
      date,
      title,
      undefined, // deadline
      track.note,
      'learning',
      groupColor,
      undefined, // sortOrder
      'planned',
      track.id,
      stage,
      'learning',
      id
    )
    await this.learningRepo.markStageScheduled(track.id, stage, goal.id)
    return goal
  }

  /**
   * Removes planned copies of a revision that another device created or carried on a different
   * day. The choice is deterministic, so every device keeps the same copy. Started and completed
   * goals are never removed; removed ones go to the trash. Returns the affected dates.
   */
  public async removeDuplicateRevisions(): Promise<string[]> {
    const groups = new Map<string, RevisionRow[]>()
    for (const row of this.stmts.getCurrentRevisions.all() as RevisionRow[]) {
      const key = `${row.trackId}:${row.stage}`
      groups.set(key, [...(groups.get(key) ?? []), row])
    }

    const duplicates: string[] = []
    for (const rows of groups.values()) {
      // Array.sort is stable: equal statuses keep their creation order
      const [, ...rest] = rows.sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])
      duplicates.push(...rest.filter((r) => r.status === 'planned').map((r) => r.id))
    }
    if (duplicates.length === 0) return []
    logger.info('learning', `Removing ${duplicates.length} duplicate revision goal(s)`)
    return (await this.goalsRepo.deleteGoals(duplicates)).dates
  }
}
