import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  type AddConditioningEntryPayload,
  type ConditioningEntry,
  isConditioningCategory
} from '@shared/types/conditioning'

interface ConditioningRow {
  id: string
  goalLabel: string
  thought: string
  bodySignal: string | null
  category: ConditioningEntry['category']
  nextStep: string | null
  horizonGoalId: string | null
  createdAt: string
}

function mapRow(r: ConditioningRow): ConditioningEntry {
  return {
    id: r.id,
    goalLabel: r.goalLabel,
    thought: r.thought,
    bodySignal: r.bodySignal ?? undefined,
    category: r.category,
    nextStep: r.nextStep ?? undefined,
    horizonGoalId: r.horizonGoalId ?? undefined,
    createdAt: r.createdAt
  }
}

/**
 * Local-first repository for Capped conditioning labels.
 * Helps users separate introjected conditioning ("rich people are bad", "business is bad")
 * from reality so dual feelings / dissonance stop capping execution.
 */
export class ConditioningRepository {
  private readonly listStmt: Database.Statement
  private readonly insertStmt: Database.Statement
  private readonly deleteStmt: Database.Statement

  constructor(db: Database.Database) {
    this.listStmt = db.prepare(`
      SELECT id, goalLabel, thought, bodySignal, category, nextStep, horizonGoalId, createdAt
      FROM conditioning_entries
      ORDER BY createdAt DESC
      LIMIT 200
    `)
    this.insertStmt = db.prepare(`
      INSERT INTO conditioning_entries (
        id, goalLabel, thought, bodySignal, category, nextStep, horizonGoalId, createdAt
      )
      VALUES (
        @id, @goalLabel, @thought, @bodySignal, @category, @nextStep,
        (SELECT id FROM horizon_goals WHERE id = @horizonGoalId), @createdAt
      )
    `)
    this.deleteStmt = db.prepare(`DELETE FROM conditioning_entries WHERE id = ?`)
  }

  public list(): ConditioningEntry[] {
    return (this.listStmt.all() as ConditioningRow[]).map(mapRow)
  }

  public add(payload: AddConditioningEntryPayload): ConditioningEntry {
    const goalLabel = payload.goalLabel.trim()
    const thought = payload.thought.trim()
    if (!goalLabel) throw new Error('Goal label is required')
    if (!thought) throw new Error('Conditioned thought is required')
    if (!isConditioningCategory(payload.category)) {
      throw new Error('Invalid conditioning category')
    }

    const entry: ConditioningEntry = {
      id: randomUUID(),
      goalLabel: goalLabel.slice(0, 300),
      thought: thought.slice(0, 1000),
      bodySignal: payload.bodySignal?.trim().slice(0, 500) || undefined,
      category: payload.category,
      nextStep: payload.nextStep?.trim().slice(0, 500) || undefined,
      horizonGoalId: payload.horizonGoalId?.trim() || undefined,
      createdAt: new Date().toISOString()
    }

    this.insertStmt.run({
      id: entry.id,
      goalLabel: entry.goalLabel,
      thought: entry.thought,
      bodySignal: entry.bodySignal ?? null,
      category: entry.category,
      nextStep: entry.nextStep ?? null,
      horizonGoalId: entry.horizonGoalId ?? null,
      createdAt: entry.createdAt
    })

    return entry
  }

  public delete(id: string): boolean {
    return this.deleteStmt.run(id).changes > 0
  }
}
