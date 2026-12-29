import type { Task } from '@shared/types/task'

/** A task as stored in `daily_goals`, with its database nulls turned into missing fields. */
export function mapGoalRow(r: Task & { sortOrder: number | null }): Task {
  return {
    id: r.id,
    date: r.date,
    effectiveDate: r.effectiveDate ?? undefined,
    title: r.title,
    status: r.status,
    deadline: r.deadline ?? undefined,
    createdAt: r.createdAt,
    completedAt: r.completedAt ?? undefined,
    carriedFromDate: r.carriedFromDate ?? undefined,
    carriedToDate: r.carriedToDate ?? undefined,
    carriedFromGoalId: r.carriedFromGoalId ?? undefined,
    note: r.note ?? undefined,
    groupTag: r.groupTag ?? undefined,
    groupColor: r.groupColor ?? undefined,
    sortOrder: r.sortOrder ?? undefined,
    updatedAt: r.updatedAt ?? undefined,
    deletedAt: r.deletedAt ?? undefined,
    restoredAt: r.restoredAt ?? undefined,
    reopenedAt: r.reopenedAt ?? undefined,
    recallTopicId: r.recallTopicId ?? undefined,
    recallTaskKind: r.recallTaskKind ?? undefined,
    horizonGoalId: r.horizonGoalId ?? undefined,
    badVersion: r.badVersion ?? undefined,
    worstVersion: r.worstVersion ?? undefined,
    activeTier: r.activeTier ?? undefined,
    goalType:
      r.groupTag?.trim().toLowerCase() === 'learning' || r.goalType === 'learning'
        ? 'learning'
        : 'work'
  }
}
