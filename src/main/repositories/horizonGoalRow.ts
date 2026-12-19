import type { Horizon, HorizonGoal, HorizonGoalStatus } from '@shared/types/horizonGoal'

export interface RawHorizonGoalRow {
  id: string
  horizon: Horizon
  periodKey: string
  title: string
  note: string | null
  status: HorizonGoalStatus
  parentGoalId: string | null
  groupTag: string | null
  groupColor: string | null
  sortOrder: number | null
  carriedFromPeriod: string | null
  carriedToPeriod: string | null
  carriedFromGoalId: string | null
  createdAt: string
  completedAt: string | null
  reopenedAt: string | null
  restoredAt: string | null
  updatedAt: string | null
  deletedAt: string | null
}

/** A horizon goal as stored in `horizon_goals`, with database nulls normalized to undefined. */
export function mapHorizonGoalRow(r: RawHorizonGoalRow): HorizonGoal {
  return {
    id: r.id,
    horizon: r.horizon,
    periodKey: r.periodKey,
    title: r.title,
    note: r.note ?? undefined,
    status: r.status,
    parentGoalId: r.parentGoalId ?? undefined,
    groupTag: r.groupTag ?? undefined,
    groupColor: r.groupColor ?? undefined,
    sortOrder: r.sortOrder ?? undefined,
    carriedFromPeriod: r.carriedFromPeriod ?? undefined,
    carriedToPeriod: r.carriedToPeriod ?? undefined,
    carriedFromGoalId: r.carriedFromGoalId ?? undefined,
    createdAt: r.createdAt,
    completedAt: r.completedAt ?? undefined,
    reopenedAt: r.reopenedAt ?? undefined,
    restoredAt: r.restoredAt ?? undefined,
    updatedAt: r.updatedAt ?? undefined,
    deletedAt: r.deletedAt ?? undefined
  }
}
