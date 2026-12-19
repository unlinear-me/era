import { lifecycleTime, mergedDiffers, reconcileEntries } from '../syncUtils'
import { logger } from '../../platform/logger'
import type { LearningTrack } from '@shared/types/learning'
import type { SyncContext } from './SyncContext'

const FILE_NAME = 'learning-tracks.json'

interface LearningSyncResult {
  changed: boolean
  /** Re-applies track -> goal references; call once the goals themselves are synced. */
  relink: () => Promise<void>
}

/** A replica that has not received a goal yet stores no reference to it: keep the known one. */
function fillGoalReferences(track: LearningTrack, other: LearningTrack | undefined): LearningTrack {
  if (!other) return track
  const keep = (
    date: string,
    otherDate: string,
    id?: string,
    otherId?: string
  ): string | undefined => id ?? (date === otherDate ? otherId : undefined)
  return {
    ...track,
    originalGoalId: track.originalGoalId ?? other.originalGoalId,
    day1GoalId: keep(track.day1Date, other.day1Date, track.day1GoalId, other.day1GoalId),
    day7GoalId: keep(track.day7Date, other.day7Date, track.day7GoalId, other.day7GoalId),
    day30GoalId: keep(track.day30Date, other.day30Date, track.day30GoalId, other.day30GoalId)
  }
}

const STAGES = ['day1', 'day7', 'day30'] as const

/** An open stage keeps the time of the completion that was taken back. */
function wasReopened(openCompletedAt?: string, completedAt?: string): boolean {
  return Boolean(openCompletedAt) && openCompletedAt! >= (completedAt ?? '')
}

/**
 * A later, unrelated change on one device must not undo a revision completed on another, so a
 * completed stage wins over a pending or scheduled one with the same due date.
 */
function keepCompletedStages(
  track: LearningTrack,
  other: LearningTrack | undefined
): LearningTrack {
  if (!other || track.deletedAt || other.deletedAt) return track
  const result = { ...track }
  let changed = false
  for (const day of STAGES) {
    const open = result[`${day}Status`] === 'pending' || result[`${day}Status`] === 'scheduled'
    if (
      open &&
      other[`${day}Status`] === 'completed' &&
      !wasReopened(result[`${day}CompletedAt`], other[`${day}CompletedAt`]) &&
      result[`${day}Date`] === other[`${day}Date`]
    ) {
      result[`${day}Status`] = 'completed'
      result[`${day}CompletedAt`] = other[`${day}CompletedAt`]
      changed = true
    }
  }
  if (!changed) return track
  const firstOpen = STAGES.findIndex((day) => {
    const status = result[`${day}Status`]
    return status !== 'completed' && status !== 'skipped'
  })
  result.currentStage = firstOpen < 0 ? 4 : firstOpen + 1
  if (firstOpen < 0 && result.status === 'active') result.status = 'mastered'
  // Newer than both inputs, so the combined track replaces them everywhere
  result.updatedAt = new Date(
    Math.max(Date.now(), lifecycleTime(track) + 1, lifecycleTime(other) + 1)
  ).toISOString()
  return result
}

/** Also notices a stage that differs between copies saved in the same millisecond. */
function tracksDiffer(merged: LearningTrack[], original: LearningTrack[]): boolean {
  if (mergedDiffers(merged, original, lifecycleTime)) return true
  const byId = new Map(original.map((t) => [t.id, t]))
  return merged.some((t) =>
    STAGES.some((day) => t[`${day}Status`] !== byId.get(t.id)?.[`${day}Status`])
  )
}

/**
 * Syncs learning tracks. Tracks and goals reference each other, so tracks are applied before the
 * goals (letting goals link to them) and linked back to their goals afterwards via relink().
 */
export async function syncLearningTracks(
  ctx: SyncContext,
  isDirty: boolean
): Promise<LearningSyncResult> {
  const { dataManager, provider, localManifest, syncId } = ctx
  const unchanged: LearningSyncResult = { changed: false, relink: async () => undefined }
  const remoteFile = ctx.remoteFiles.find((f) => f.name === FILE_NAME)

  // Goals arriving incrementally may reference new tracks, so remote changes are always pulled
  const remoteUnchanged =
    !remoteFile ||
    (Boolean(remoteFile.modifiedTime) &&
      remoteFile.modifiedTime === localManifest.files[FILE_NAME]?.remoteModifiedTime)
  if (ctx.isIncremental && !isDirty && remoteUnchanged) return unchanged

  ctx.checkActive()
  let local = await dataManager.getLearningTracks()
  const maxTime = (tracks: LearningTrack[]): number =>
    tracks.reduce((max, t) => Math.max(max, lifecycleTime(t)), 0)
  const upload = async (tracks: LearningTrack[]): Promise<void> => {
    const body = JSON.stringify(tracks, null, 2)
    ctx.checkActive()
    const res = await provider.writeRemoteFile(FILE_NAME, body, remoteFile?.id, syncId)
    // Without a reported modified time, the next run reads the file once and records it
    localManifest.files[FILE_NAME] = {
      fileId: res?.fileId ?? remoteFile?.id,
      remoteModifiedTime: res?.modifiedTime,
      localTimestamp: maxTime(tracks)
    }
  }

  if (!remoteFile) {
    if (local.length > 0) await upload(local)
    return unchanged
  }

  const raw = await provider.readRemoteFile(FILE_NAME, remoteFile.id, syncId, ctx.getSignal())
  if (!raw) return unchanged

  let remote: LearningTrack[]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) throw new Error('Remote learning tracks payload is not an array')
    remote = parsed
  } catch (err) {
    // Skipping it would download the bad file on every sync and never upload local changes
    logger.warn(
      provider.providerId,
      `Failed to parse ${FILE_NAME}, replacing it with local data:`,
      err
    )
    await upload(await dataManager.getLearningTracks())
    return unchanged
  }

  // Read again: a track may have changed while the remote file was downloading
  local = await dataManager.getLearningTracks()
  const localById = new Map(local.map((t) => [t.id, t]))
  const remoteById = new Map(remote.map((t) => [t.id, t]))
  const merged = reconcileEntries(local, remote, lifecycleTime).map((winner) => {
    const inputs = [remoteById.get(winner.id), localById.get(winner.id)]
    return inputs.reduce<LearningTrack>(
      (track, input) => fillGoalReferences(keepCompletedStages(track, input), input),
      winner
    )
  })

  const changed = tracksDiffer(merged, local)
  if (changed) await dataManager.setLearningTracks(merged)
  if (tracksDiffer(merged, remote)) {
    await upload(merged)
  } else {
    localManifest.files[FILE_NAME] = {
      fileId: remoteFile.id,
      remoteModifiedTime: remoteFile.modifiedTime,
      localTimestamp: maxTime(merged)
    }
  }

  return { changed, relink: () => dataManager.relinkLearningTracks(merged) }
}
