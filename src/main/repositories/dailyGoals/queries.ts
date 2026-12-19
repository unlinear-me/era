import type Database from 'better-sqlite3'
import { type Task } from '@shared/types/task'
import { mapGoalRow } from '../goalRow'
import { assertValidDate, type DailyGoalsStatements } from './statements'

type GoalRow = Task & { sortOrder: number | null }

function withPostponedCounts(stmts: DailyGoalsStatements, goals: Task[]): Task[] {
  const carriedIds = goals.filter((g) => g.carriedFromGoalId).map((g) => g.id)
  if (carriedIds.length === 0) return goals
  const rows = stmts.getPostponedCounts.all(JSON.stringify(carriedIds)) as {
    id: string
    count: number
  }[]
  const counts = new Map(rows.map((r) => [r.id, r.count]))
  return goals.map((g) => (counts.get(g.id) ? { ...g, postponedCount: counts.get(g.id) } : g))
}

/** Every date of a month (`YYYY-MM`) with a task on it, deleted ones included, as sync needs. */
export function getGoalDatesInMonth(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  month: string
): string[] {
  if (!db || !db.open) return []
  const rows = stmts.getGoalDatesInRange.all(`${month}-01`, `${month}-31`) as {
    date: string
  }[]
  return rows.map((r) => r.date)
}

export function getAllGoalDates(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  includeDeleted = false
): string[] {
  if (!db || !db.open) return []
  const stmt = includeDeleted ? stmts.getAllGoalDatesIncludingDeleted : stmts.getAllGoalDates
  const rows = stmt.all() as { date: string }[]
  return rows.map((r) => r.date)
}

export function getGoals(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  date: string,
  includeDeleted = false
): Task[] {
  if (!db || !db.open) return []
  const stmt = includeDeleted ? stmts.getGoalsIncludingDeleted : stmts.getGoals
  const rows = stmt.all(date) as GoalRow[]
  return rows.map((r) => mapGoalRow(r))
}

export function getDayReviewGoals(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  date: string
): Task[] {
  if (!db || !db.open) return []
  assertValidDate(date)
  const rows = stmts.getDayReviewGoals.all({ date }) as GoalRow[]
  return rows.map((r) => mapGoalRow(r))
}

/** Today's tasks; `includeScheduled` adds planned tasks that are due on a later day. */
export function getBoardGoals(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  todayDate: string,
  includeScheduled = false
): Task[] {
  if (!db || !db.open) return []
  assertValidDate(todayDate)
  const rows = stmts.getBoardGoals.all({
    today: todayDate,
    includeScheduled: includeScheduled ? 1 : 0
  }) as GoalRow[]
  return withPostponedCounts(
    stmts,
    rows.map((r) => mapGoalRow(r))
  )
}

export function getGoalById(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  goalId: string,
  includeDeleted = false
): Task | null {
  if (!db || !db.open) return null
  const stmt = includeDeleted ? stmts.getGoalByIdIncludingDeleted : stmts.getGoalById
  const row = stmt.get(goalId) as GoalRow | undefined
  return row ? mapGoalRow(row) : null
}

export function getGoalsByIds(
  db: Database.Database,
  stmts: DailyGoalsStatements,
  goalIds: string[]
): Task[] {
  if (goalIds.length === 0 || !db || !db.open) return []
  const rows = stmts.getGoalsByIdsIncludingDeleted.all(JSON.stringify(goalIds)) as GoalRow[]
  return rows.map((r) => mapGoalRow(r))
}
