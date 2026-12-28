import type {
  LearningItem,
  LearningOffer,
  LearningQuestion,
  LearningReview
} from '@shared/types/learning'
import { lifecycleTime, reconcileEntries } from '../syncUtils'
import { logger } from '../../platform/logger'
import type { SyncContext } from './SyncContext'

const LEARNING_FILE = 'learning.json'
const REVIEW_FILE_RE = /^reviews-(\d{4}-\d{2})\.json$/

interface LearningBundleFile {
  items: LearningItem[]
  questions: LearningQuestion[]
  offers: LearningOffer[]
}

function stripComputed(item: LearningItem): LearningItem {
  return {
    ...item,
    step: item.startStep,
    dueDate: item.startDue,
    missStreak: 0,
    lastMissDay: undefined,
    sureMiss: false
  }
}

function mergeByUpdatedAt<T extends { id: string; updatedAt: string }>(
  local: readonly T[],
  remote: readonly T[]
): T[] {
  const map = new Map<string, T>()
  for (const entry of [...local, ...remote]) {
    const prev = map.get(entry.id)
    if (!prev) {
      map.set(entry.id, entry)
      continue
    }
    const tPrev = Date.parse(prev.updatedAt) || 0
    const tNext = Date.parse(entry.updatedAt) || 0
    if (tNext > tPrev) map.set(entry.id, entry)
  }
  return [...map.values()]
}

/**
 * Syncs `learning.json` (items, questions, offers; computed schedule columns stripped).
 * Questions of deleted items and offers of topics whose items are all deleted are dropped.
 */
export async function syncLearningBundle(
  ctx: SyncContext,
  isDirty: boolean
): Promise<{ changed: boolean; affectedItemIds: string[] }> {
  const {
    dataManager,
    provider,
    remoteFiles,
    isIncremental,
    localManifest,
    syncId,
    checkActive,
    getSignal
  } = ctx
  const remoteFile = remoteFiles.find((f) => f.name === LEARNING_FILE)
  const manifestEntry = localManifest.files[LEARNING_FILE]
  const remoteUnchanged = Boolean(
    remoteFile &&
    manifestEntry &&
    remoteFile.id === manifestEntry.fileId &&
    remoteFile.modifiedTime &&
    remoteFile.modifiedTime === manifestEntry.remoteModifiedTime
  )
  if (isIncremental && !isDirty && remoteUnchanged) {
    return { changed: false, affectedItemIds: [] }
  }

  let remoteBundle: LearningBundleFile = { items: [], questions: [], offers: [] }
  let remoteRaw: string | null = null
  let remoteCorrupt = false
  if (remoteFile) {
    checkActive()
    remoteRaw = await provider.readRemoteFile(LEARNING_FILE, remoteFile.id, syncId, getSignal())
    if (remoteRaw) {
      try {
        const parsed = JSON.parse(remoteRaw) as Partial<LearningBundleFile>
        remoteBundle = {
          items: Array.isArray(parsed.items) ? parsed.items : [],
          questions: Array.isArray(parsed.questions) ? parsed.questions : [],
          offers: Array.isArray(parsed.offers) ? parsed.offers : []
        }
      } catch (err) {
        remoteCorrupt = true
        logger.warn('sync:learning', 'Failed to parse remote learning.json:', err)
      }
    }
  }

  const localItems = dataManager.learningRepo.getAllItemsIncludingDeleted()
  const localQuestions = dataManager.learningRepo.getAllQuestions()
  const localOffers = dataManager.learningOffersRepo.getAllIncludingDeleted()

  const mergedItems = reconcileEntries(localItems, remoteBundle.items, lifecycleTime)
  const liveItemIds = new Set(mergedItems.filter((i) => !i.deletedAt).map((i) => i.id))
  const liveTopicIds = new Set(mergedItems.filter((i) => !i.deletedAt).map((i) => i.topicId))

  const mergedQuestions = mergeByUpdatedAt(localQuestions, remoteBundle.questions).filter((q) =>
    liveItemIds.has(q.itemId)
  )
  const mergedOffers = reconcileEntries(localOffers, remoteBundle.offers, lifecycleTime).filter(
    (o) => !o.topicId || liveTopicIds.has(o.topicId) || Boolean(o.deletedAt)
  )

  const changed =
    mergedItems.length !== localItems.length ||
    mergedQuestions.length !== localQuestions.length ||
    mergedOffers.length !== localOffers.length ||
    JSON.stringify(mergedItems.map((i) => [i.id, i.updatedAt, i.deletedAt])) !==
      JSON.stringify(localItems.map((i) => [i.id, i.updatedAt, i.deletedAt])) ||
    JSON.stringify(mergedQuestions.map((q) => [q.id, q.updatedAt, q.flaggedAt])) !==
      JSON.stringify(localQuestions.map((q) => [q.id, q.updatedAt, q.flaggedAt])) ||
    JSON.stringify(mergedOffers.map((o) => [o.id, o.updatedAt, o.deletedAt])) !==
      JSON.stringify(localOffers.map((o) => [o.id, o.updatedAt, o.deletedAt]))

  dataManager.learningRepo.upsertItems(mergedItems, false)
  dataManager.learningRepo.upsertQuestions(mergedQuestions, false)
  dataManager.learningOffersRepo.upsertOffers(mergedOffers, false)
  dataManager.learningRepo.deleteQuestionsAndReviewsForDeletedItems()

  const payload: LearningBundleFile = {
    items: mergedItems.map(stripComputed),
    questions: mergedQuestions,
    offers: mergedOffers
  }
  const serialized = JSON.stringify(payload)
  const shouldUpload =
    remoteCorrupt ||
    (remoteFile
      ? remoteRaw !== null && serialized !== remoteRaw
      : payload.items.length > 0 || payload.questions.length > 0 || payload.offers.length > 0)
  if (shouldUpload) {
    checkActive()
    const saved = await provider.writeRemoteFile(LEARNING_FILE, serialized, remoteFile?.id, syncId)
    localManifest.files[LEARNING_FILE] = {
      fileId: saved?.fileId ?? remoteFile?.id,
      remoteModifiedTime: saved?.modifiedTime ?? remoteFile?.modifiedTime
    }
  } else if (remoteFile) {
    localManifest.files[LEARNING_FILE] = {
      fileId: remoteFile.id,
      remoteModifiedTime: remoteFile.modifiedTime
    }
  }

  return { changed, affectedItemIds: mergedItems.map((i) => i.id) }
}

/**
 * Syncs append-only monthly review files (`reviews-YYYY-MM.json`).
 * Returns the set of item IDs whose reviews changed so the caller recomputes their schedules.
 */
export async function syncLearningReviews(
  ctx: SyncContext,
  dirtyDatesOrMonths: readonly string[]
): Promise<{ changed: boolean; affectedItemIds: string[] }> {
  const dirtyMonths = [...new Set(dirtyDatesOrMonths.map((d) => d.slice(0, 7)))]
  const {
    dataManager,
    provider,
    remoteFiles,
    isIncremental,
    localManifest,
    syncId,
    checkActive,
    getSignal
  } = ctx

  const remoteByMonth = new Map<string, (typeof remoteFiles)[number]>()
  for (const f of remoteFiles) {
    const m = f.name.match(REVIEW_FILE_RE)
    if (m) remoteByMonth.set(m[1], f)
  }

  const localMonths = dataManager.learningRepo.getAllReviewMonths()
  const months = new Set<string>([...dirtyMonths, ...localMonths, ...remoteByMonth.keys()])
  const changedItemIds = new Set<string>()
  let changed = false

  const liveItemIds = new Set(dataManager.learningRepo.getAllItems().map((i) => i.id))

  for (const month of [...months].sort()) {
    const fileName = `reviews-${month}.json`
    const remoteFile = remoteByMonth.get(month)
    const isDirty = dirtyMonths.includes(month)
    const manifestEntry = localManifest.files[fileName]
    const remoteUnchanged = Boolean(
      remoteFile &&
      manifestEntry &&
      remoteFile.id === manifestEntry.fileId &&
      remoteFile.modifiedTime &&
      remoteFile.modifiedTime === manifestEntry.remoteModifiedTime
    )
    if (isIncremental && !isDirty && remoteUnchanged) continue

    let remoteReviews: LearningReview[] = []
    if (remoteFile) {
      checkActive()
      const raw = await provider.readRemoteFile(fileName, remoteFile.id, syncId, getSignal())
      if (raw) {
        try {
          const parsed: unknown = JSON.parse(raw)
          if (Array.isArray(parsed)) remoteReviews = parsed as LearningReview[]
        } catch (err) {
          logger.warn('sync:reviews', `Failed to parse remote ${fileName}:`, err)
        }
      }
    }

    const localReviews = dataManager.learningRepo.getReviewsForMonth(month)
    const mergedMap = new Map<string, LearningReview>()
    for (const r of [...localReviews, ...remoteReviews]) {
      if (!liveItemIds.has(r.itemId)) continue
      if (!mergedMap.has(r.id)) mergedMap.set(r.id, r)
    }
    const merged = [...mergedMap.values()].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id)
    )

    const inserted = dataManager.learningRepo.insertReviews(merged, false)
    if (inserted > 0) {
      changed = true
      for (const r of remoteReviews) {
        if (liveItemIds.has(r.itemId)) changedItemIds.add(r.itemId)
      }
    }

    const remoteIds = new Set(remoteReviews.map((r) => r.id))
    const needsUpload = isDirty || merged.some((r) => !remoteIds.has(r.id))
    if (needsUpload && merged.length > 0) {
      checkActive()
      const saved = await provider.writeRemoteFile(
        fileName,
        JSON.stringify(merged),
        remoteFile?.id,
        syncId
      )
      localManifest.files[fileName] = {
        fileId: saved?.fileId ?? remoteFile?.id,
        remoteModifiedTime: saved?.modifiedTime ?? remoteFile?.modifiedTime
      }
    } else if (remoteFile) {
      localManifest.files[fileName] = {
        fileId: remoteFile.id,
        remoteModifiedTime: remoteFile.modifiedTime
      }
    }
  }

  return { changed, affectedItemIds: [...changedItemIds] }
}
