import { lifecycleTime, mergedDiffers, reconcileEntries } from '../syncUtils'
import type { HorizonGoal } from '@shared/types/horizonGoal'
import type { SyncContext } from './SyncContext'
import { syncArrayEntity } from './syncArrayEntity'

const FILE_NAME = 'horizon-goals.json'

interface HorizonGoalsSyncResult {
  changed: boolean
  /** Re-applies parent/carry references once every goal is present locally. */
  relink: () => Promise<void>
}

/** Keep known parent/carry IDs when one replica has not yet received the referenced goal. */
function fillReferences(goal: HorizonGoal, other: HorizonGoal | undefined): HorizonGoal {
  if (!other) return goal
  return {
    ...goal,
    parentGoalId: goal.parentGoalId ?? other.parentGoalId,
    carriedFromGoalId: goal.carriedFromGoalId ?? other.carriedFromGoalId
  }
}

/**
 * Prevent an unrelated edit on one device from silently flipping a completed goal back to open
 * or overwriting an explicit reopen from another device.
 */
function preserveReopenOrCompletion(
  goal: HorizonGoal,
  other: HorizonGoal | undefined
): HorizonGoal {
  if (!other || goal.deletedAt || other.deletedAt) return goal

  const goalCompleted = Date.parse(goal.completedAt ?? '') || 0
  const otherCompleted = Date.parse(other.completedAt ?? '') || 0
  const goalReopened = Date.parse(goal.reopenedAt ?? '') || 0
  const otherReopened = Date.parse(other.reopenedAt ?? '') || 0

  const latestReopen = Math.max(goalReopened, otherReopened)
  const latestCompletion = Math.max(goalCompleted, otherCompleted)

  if (latestReopen > 0 && latestReopen >= latestCompletion) {
    if (goal.status === 'done' && other.status !== 'done') {
      return {
        ...goal,
        status: other.status,
        completedAt: undefined,
        reopenedAt: new Date(latestReopen).toISOString(),
        updatedAt: new Date(
          Math.max(Date.now(), lifecycleTime(goal) + 1, lifecycleTime(other) + 1)
        ).toISOString()
      }
    }
    if (goal.reopenedAt !== new Date(latestReopen).toISOString() && goal.status !== 'done') {
      return { ...goal, reopenedAt: new Date(latestReopen).toISOString() }
    }
  } else if (latestCompletion > 0 && latestCompletion > latestReopen) {
    if (goal.status !== 'done' && other.status === 'done') {
      return {
        ...goal,
        status: 'done',
        completedAt: other.completedAt,
        updatedAt: new Date(
          Math.max(Date.now(), lifecycleTime(goal) + 1, lifecycleTime(other) + 1)
        ).toISOString()
      }
    }
  }

  return goal
}

function goalsDiffer(merged: HorizonGoal[], original: HorizonGoal[]): boolean {
  if (mergedDiffers(merged, original, lifecycleTime)) return true
  const byId = new Map(original.map((g) => [g.id, g]))
  return merged.some((g) => {
    const o = byId.get(g.id)
    if (!o) return true
    return (
      g.status !== o.status ||
      g.parentGoalId !== o.parentGoalId ||
      g.carriedToPeriod !== o.carriedToPeriod ||
      g.carriedFromGoalId !== o.carriedFromGoalId
    )
  })
}

export async function syncHorizonGoals(
  ctx: SyncContext,
  isDirty: boolean
): Promise<HorizonGoalsSyncResult> {
  const { dataManager } = ctx
  const { changed, merged } = await syncArrayEntity<HorizonGoal>(ctx, isDirty, {
    fileName: FILE_NAME,
    label: 'horizon goals',
    readLocal: () => dataManager.getHorizonGoalsForSync(),
    merge: (local, remote) => {
      const localById = new Map(local.map((g) => [g.id, g]))
      const remoteById = new Map(remote.map((g) => [g.id, g]))
      const purged = dataManager.getPurgedAmong([...localById.keys(), ...remoteById.keys()])
      return reconcileEntries(local, remote, lifecycleTime)
        .filter((g) => !purged.has(g.id))
        .map((winner) => {
          const inputs = [remoteById.get(winner.id), localById.get(winner.id)]
          return inputs.reduce<HorizonGoal>(
            (goal, input) => fillReferences(preserveReopenOrCompletion(goal, input), input),
            winner
          )
        })
    },
    differs: goalsDiffer,
    writeLocal: (entries) => dataManager.upsertHorizonGoalsFromSync(entries)
  })

  return {
    changed,
    relink: async () => {
      if (merged) dataManager.relinkHorizonGoals(merged)
    }
  }
}
