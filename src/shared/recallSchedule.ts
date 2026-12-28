import { shiftDate } from './date'
import type { LearningItem, LearningReview, LearningReviewResult } from './types/learning'

export const RECALL_WAITS = [1, 4, 14, 45, 180] as const
export const RECALL_WINDOWS = [0, 2, 7, 22, 90] as const

export type RecallStep = 1 | 2 | 3 | 4 | 5

export function waitForStep(step: RecallStep): number {
  return RECALL_WAITS[step - 1]
}

export function windowForStep(step: RecallStep): number {
  return RECALL_WINDOWS[step - 1]
}

export interface RecallScheduleState {
  step: RecallStep
  dueDate: string
  missStreak: number
  lastMissDay: string | null
  sureMiss: boolean
  needsFix: boolean
  lastCountedDay: string | null
  lastCountedAt: string | null
}

function compareReviews(a: LearningReview, b: LearningReview): number {
  const ta = Date.parse(a.at)
  const tb = Date.parse(b.at)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  if (a.at !== b.at) return a.at.localeCompare(b.at)
  return a.id.localeCompare(b.id)
}

/**
 * Resolves effective results for reviews after applying any `regrade` events.
 * The latest regrade (by `at`, then `id`) pointing to a review wins.
 */
export function resolveEffectiveResults(
  reviews: readonly LearningReview[]
): Map<string, LearningReviewResult | undefined> {
  const sorted = [...reviews].sort(compareReviews)
  const results = new Map<string, LearningReviewResult | undefined>()
  const existingIds = new Set(sorted.map((r) => r.id))
  for (const r of sorted) {
    if (r.kind !== 'regrade') results.set(r.id, r.result)
  }
  for (const r of sorted) {
    if (r.kind === 'regrade' && r.regradeOf && existingIds.has(r.regradeOf) && r.result) {
      results.set(r.regradeOf, r.result)
    }
  }
  return results
}

/**
 * Pure deterministic replay of an item's recall schedule per SPEC-001 Section 6.
 */
export function replayRecallSchedule(
  item: Pick<LearningItem, 'startAt' | 'startStep' | 'startDue'>,
  reviews: readonly LearningReview[]
): RecallScheduleState {
  const sorted = [...reviews].sort(compareReviews)
  const effectiveResults = resolveEffectiveResults(sorted)
  const startMs = Date.parse(item.startAt)

  let step: RecallStep = item.startStep
  let dueDate = item.startDue
  let missStreak = 0
  let lastMissDay: string | null = null
  let sureMiss = false
  let lastCountedDay: string | null = null
  let lastCountedAt: string | null = null
  let impliedSinceDirect = false

  for (const r of sorted) {
    if (r.kind === 'regrade' || r.kind === 'retry') continue
    const atMs = Date.parse(r.at)
    if (Number.isFinite(startMs) && Number.isFinite(atMs) && atMs < startMs) continue

    const isLaterDay = lastCountedDay === null || r.day > lastCountedDay
    const windowStart = shiftDate(dueDate, -windowForStep(step))
    const inWindow = r.day >= windowStart

    if (r.kind === 'direct') {
      const result = effectiveResults.get(r.id)
      if (result === 'pass') {
        if (isLaterDay && inWindow) {
          step = Math.min(5, step + 1) as RecallStep
          dueDate = shiftDate(r.day, waitForStep(step))
          missStreak = 0
          lastMissDay = null
          sureMiss = false
          lastCountedDay = r.day
          lastCountedAt = r.at
          impliedSinceDirect = false
        }
      } else if (result === 'miss') {
        step = 1
        dueDate = shiftDate(r.day, 1)
        if (lastMissDay !== r.day) {
          missStreak += 1
          lastMissDay = r.day
        }
        sureMiss = r.sure === true
        lastCountedDay = r.day
        lastCountedAt = r.at
        impliedSinceDirect = false
      }
    } else if (r.kind === 'implied') {
      const hasOpenMiss = missStreak > 0 || sureMiss
      if (isLaterDay && inWindow && !hasOpenMiss && !impliedSinceDirect) {
        const postponed = shiftDate(r.day, waitForStep(step))
        dueDate = postponed > dueDate ? postponed : dueDate
        impliedSinceDirect = true
        lastCountedDay = r.day
        lastCountedAt = r.at
      }
    } else if (r.kind === 'taught') {
      step = 1
      dueDate = shiftDate(r.day, 1)
      missStreak = 0
      lastMissDay = null
      sureMiss = false
      lastCountedDay = r.day
      lastCountedAt = r.at
      impliedSinceDirect = false
    }
  }

  return {
    step,
    dueDate,
    missStreak,
    lastMissDay,
    sureMiss,
    needsFix: missStreak >= 2 || sureMiss,
    lastCountedDay,
    lastCountedAt
  }
}

/**
 * Computes the minutes budgeted per recall item: 1 min until 20 timed typed recalls exist,
 * then the median of the last 50 (clamped to [0.5, 5] minutes so budgets remain sane).
 */
export function computeMinutesPerRecall(reviews: readonly LearningReview[]): {
  minutesPerItem: number
  timedCount: number
} {
  const timed = reviews
    .filter(
      (r) =>
        r.kind === 'direct' &&
        r.mode === 'type' &&
        typeof r.seconds === 'number' &&
        Number.isFinite(r.seconds) &&
        r.seconds > 0
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  if (timed.length < 20) {
    return { minutesPerItem: 1, timedCount: timed.length }
  }
  const sample = timed
    .slice(0, 50)
    .map((r) => Math.min(300, r.seconds!))
    .sort((a, b) => a - b)
  const mid = Math.floor(sample.length / 2)
  const medianSec = sample.length % 2 === 0 ? (sample[mid - 1] + sample[mid]) / 2 : sample[mid]
  return { minutesPerItem: Math.max(0.5, medianSec / 60), timedCount: timed.length }
}

/** Minutes an item costs toward the daily recall budget. */
export function itemRecallMinutes(
  minutesPerItem: number,
  nextQuestionMode?: 'type' | 'do',
  nextQuestionSeconds?: number
): number {
  if (nextQuestionMode === 'do' && typeof nextQuestionSeconds === 'number') {
    return Math.max(minutesPerItem, nextQuestionSeconds / 60)
  }
  return minutesPerItem
}
