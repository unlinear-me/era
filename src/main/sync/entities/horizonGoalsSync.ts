import { lifecycleTime, mergedDiffers, reconcileEntries } from '../syncUtils'
import { logger } from '../../platform/logger'
import type { HorizonGoal } from '@shared/types/horizonGoal'
import type { SyncContext } from './SyncContext'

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
  const { dataManager, provider, localManifest, syncId } = ctx
  const unchanged: HorizonGoalsSyncResult = { changed: false, relink: async () => undefined }
  const remoteFile = ctx.remoteFiles.find((f) => f.name === FILE_NAME)

  const remoteUnchanged =
    !remoteFile ||
    (Boolean(remoteFile.modifiedTime) &&
      remoteFile.modifiedTime === localManifest.files[FILE_NAME]?.remoteModifiedTime)
  if (ctx.isIncremental && !isDirty && remoteUnchanged) return unchanged

  ctx.checkActive()
  let local = await dataManager.getHorizonGoalsForSync()
  const maxTime = (goals: HorizonGoal[]): number =>
    goals.reduce((max, g) => Math.max(max, lifecycleTime(g)), 0)

  const upload = async (goals: HorizonGoal[]): Promise<void> => {
    const body = JSON.stringify(goals, null, 2)
    ctx.checkActive()
    const res = await provider.writeRemoteFile(FILE_NAME, body, remoteFile?.id, syncId)
    localManifest.files[FILE_NAME] = {
      fileId: res?.fileId ?? remoteFile?.id,
      remoteModifiedTime: res?.modifiedTime,
      localTimestamp: maxTime(goals)
    }
  }

  if (!remoteFile) {
    if (local.length > 0) await upload(local)
    return unchanged
  }

  const raw = await provider.readRemoteFile(FILE_NAME, remoteFile.id, syncId, ctx.getSignal())
  if (!raw) return unchanged

  let remote: HorizonGoal[]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('Remote horizon goals payload is not an array')
    remote = parsed
  } catch (err) {
    logger.warn(
      provider.providerId,
      `Failed to parse ${FILE_NAME}, replacing it with local data:`,
      err
    )
    await upload(await dataManager.getHorizonGoalsForSync())
    return unchanged
  }

  local = await dataManager.getHorizonGoalsForSync()
  const localById = new Map(local.map((g) => [g.id, g]))
  const remoteById = new Map(remote.map((g) => [g.id, g]))
  const purged = dataManager.getPurgedAmong([...localById.keys(), ...remoteById.keys()])

  const merged = reconcileEntries(local, remote, lifecycleTime)
    .filter((g) => !purged.has(g.id))
    .map((winner) => {
      const inputs = [remoteById.get(winner.id), localById.get(winner.id)]
      return inputs.reduce<HorizonGoal>(
        (goal, input) => fillReferences(preserveReopenOrCompletion(goal, input), input),
        winner
      )
    })

  const changed = goalsDiffer(merged, local)
  if (changed) await dataManager.upsertHorizonGoalsFromSync(merged)

  if (goalsDiffer(merged, remote)) {
    await upload(merged)
  } else {
    localManifest.files[FILE_NAME] = {
      fileId: remoteFile.id,
      remoteModifiedTime: remoteFile.modifiedTime,
      localTimestamp: maxTime(merged)
    }
  }

  return {
    changed,
    relink: async () => {
      dataManager.relinkHorizonGoals(merged)
    }
  }
}
