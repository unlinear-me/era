import { parseLocalDate } from './date'
import { resolveEffectiveResults } from './recallSchedule'
import type {
  LearningItem,
  LearningReview,
  StillKnownEvidence,
  StillKnownIdea
} from './types/learning'

export const STILL_KNOWN_MIN_GAP_DAYS = 14
export const STILL_KNOWN_MIN_RECALLS = 10

function daysBetween(fromDay: string, toDay: string): number {
  const from = parseLocalDate(fromDay)
  const to = parseLocalDate(toDay)
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

function compareReviews(a: LearningReview, b: LearningReview): number {
  const ta = Date.parse(a.at)
  const tb = Date.parse(b.at)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  if (a.at !== b.at) return a.at.localeCompare(b.at)
  return a.id.localeCompare(b.id)
}

export interface ItemStillKnownEval {
  idea: StillKnownIdea | null
  evidence: StillKnownEvidence | null
  recall14Count: number
  recall14Pass: number
  sureCount: number
  surePass: number
}

/**
 * Pure calculation for SPEC-006 "What you still know" per item.
 * Counts only `source === 'era'` direct recalls, with MAD regrades applied first.
 */
export function evaluateItemStillKnown(
  item: Pick<LearningItem, 'id' | 'title' | 'topicTitle' | 'conceptRef' | 'startAt'>,
  reviews: readonly LearningReview[]
): ItemStillKnownEval {
  const sorted = [...reviews].sort(compareReviews)
  const effectiveResults = resolveEffectiveResults(sorted)

  let lastTouchedDay: string | null = item.startAt ? item.startAt.slice(0, 10) : null
  let recall14Count = 0
  let recall14Pass = 0
  let sureCount = 0
  let surePass = 0
  let latestEraDirect: {
    review: LearningReview
    result: 'pass' | 'miss'
    gapDays: number
  } | null = null

  for (const r of sorted) {
    if (r.kind === 'regrade' || r.kind === 'retry') continue
    if (r.kind === 'implied' || r.kind === 'taught') {
      lastTouchedDay = r.day
      continue
    }
    const result = effectiveResults.get(r.id)
    if (!result) continue

    const gapDays = lastTouchedDay ? Math.max(0, daysBetween(lastTouchedDay, r.day)) : 0
    if (r.source === 'era') {
      if (gapDays >= STILL_KNOWN_MIN_GAP_DAYS) {
        recall14Count += 1
        if (result === 'pass') recall14Pass += 1
      }
      if (r.sure === true) {
        sureCount += 1
        if (result === 'pass') surePass += 1
      }
      latestEraDirect = { review: r, result, gapDays }
    }
    lastTouchedDay = r.day
  }

  const qualifies =
    latestEraDirect !== null &&
    latestEraDirect.result === 'pass' &&
    latestEraDirect.gapDays >= STILL_KNOWN_MIN_GAP_DAYS

  if (!qualifies || !latestEraDirect) {
    return { idea: null, evidence: null, recall14Count, recall14Pass, sureCount, surePass }
  }

  const { review, gapDays, result } = latestEraDirect
  return {
    idea: {
      itemId: item.id,
      title: item.title,
      conceptRef: item.conceptRef,
      day: review.day,
      gapDays,
      mode: review.mode
    },
    evidence: {
      itemId: item.id,
      title: item.title,
      topicTitle: item.topicTitle,
      at: review.at,
      day: review.day,
      gapDays,
      question: review.question ?? '',
      answerKey: review.answerKey ?? '',
      said: review.said,
      mode: review.mode,
      result
    },
    recall14Count,
    recall14Pass,
    sureCount,
    surePass
  }
}

export function computeRecallRate(pass: number, total: number): number | null {
  if (total < STILL_KNOWN_MIN_RECALLS) return null
  return Math.round((pass / total) * 100)
}
