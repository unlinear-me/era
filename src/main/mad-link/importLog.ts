import type {
  LearningItem,
  LearningOffer,
  LearningQuestion,
  LearningReview
} from '@shared/types/learning'
import type { MadRejectedLine } from '@shared/types/madLink'
import { shiftDate } from '@shared/date'
import { OUTLIVE_DELETION_MS } from '../sync/syncUtils'
import type { LearningRepository } from '../repositories/LearningRepository'
import type { LearningOffersRepository } from '../repositories/LearningOffersRepository'
import { madTopicId, type ParsedMadRecord } from './parseLog'

export interface ImportSummary {
  conceptsAdded: number
  questionsAdded: number
  reviewsAdded: number
  offersAdded: number
  affectedItemIds: string[]
  heldBack: MadRejectedLine[]
}

export function importMadRecords(
  learningRepo: LearningRepository,
  offersRepo: LearningOffersRepository,
  records: ParsedMadRecord[],
  options: { reviveDeletedOnConcept?: boolean; sourceFile?: string } = {}
): ImportSummary {
  let conceptsAdded = 0
  let questionsAdded = 0
  let reviewsAdded = 0
  let offersAdded = 0
  const affectedItemIds = new Set<string>()
  const heldBack: MadRejectedLine[] = []
  const file = options.sourceFile ?? 'paste'

  // Process concepts first so subsequent questions/reviews resolve cleanly
  const concepts = records.filter(
    (r): r is Extract<ParsedMadRecord, { kind: 'concept' }> => r.kind === 'concept'
  )
  const rest = records.filter((r) => r.kind !== 'concept')
  const now = new Date().toISOString()

  for (const c of concepts) {
    const existing = learningRepo.getItemByIdIncludingDeleted(c.itemId)
    if (c.retired) {
      if (existing && !existing.deletedAt) {
        learningRepo.upsertItem({ ...existing, deletedAt: c.at, updatedAt: c.at }, true)
        affectedItemIds.add(c.itemId)
      }
      continue
    }

    if (!existing) {
      const startStep = c.box ?? 1
      const startDue = c.due ?? shiftDate(c.day, 1)
      const item: LearningItem = {
        id: c.itemId,
        source: 'mad',
        topicId: madTopicId(c.topicSlug),
        topicTitle: c.topicTitle,
        conceptRef: c.conceptRef,
        title: c.name,
        startAt: c.at,
        startStep,
        startDue,
        status: 'active',
        step: startStep,
        dueDate: startDue,
        missStreak: 0,
        sureMiss: false,
        createdAt: c.at,
        updatedAt: c.at
      }
      learningRepo.upsertItem(item, true)
      conceptsAdded++
      affectedItemIds.add(c.itemId)
      continue
    }

    const canRevive =
      Boolean(existing.deletedAt) &&
      (options.reviveDeletedOnConcept || Date.parse(c.at) > Date.parse(existing.deletedAt!))
    if (existing.deletedAt && !canRevive) continue

    const updatedAt = canRevive
      ? new Date(
          Math.max(Date.now(), Date.parse(existing.deletedAt!) + OUTLIVE_DELETION_MS)
        ).toISOString()
      : existing.updatedAt
    const changed = canRevive || existing.title !== c.name || existing.topicTitle !== c.topicTitle
    if (changed) {
      learningRepo.upsertItem(
        {
          ...existing,
          title: c.name,
          topicTitle: c.topicTitle,
          deletedAt: undefined,
          updatedAt: canRevive ? updatedAt : c.at >= existing.updatedAt ? c.at : existing.updatedAt
        },
        true
      )
      if (canRevive) conceptsAdded++
      affectedItemIds.add(c.itemId)
    }
  }

  for (const r of rest) {
    if (r.kind === 'next' || r.kind === 'mission') {
      const topicId = madTopicId(r.topicSlug)
      const existing = offersRepo.getById(r.id)
      if (existing) continue
      const offer: LearningOffer =
        r.kind === 'next'
          ? {
              id: r.id,
              topicId,
              kind: 'lesson',
              title: r.title,
              minutes: r.minutes,
              createdAt: r.at,
              updatedAt: r.at
            }
          : {
              id: r.id,
              topicId,
              kind: 'mission',
              title: r.title,
              task: r.task,
              ask: r.ask,
              createdAt: r.at,
              updatedAt: r.at
            }
      offersRepo.upsertOffer(offer, true)
      offersAdded++
      continue
    }

    const item = learningRepo.getItemById(r.itemId)
    if (!item) {
      heldBack.push({ file, line: 0, reason: `unknown concept ${r.conceptRef}` })
      continue
    }

    if (r.kind === 'question') {
      const existingQ = learningRepo.getQuestionById(r.id)
      if (existingQ) {
        if (r.why && r.why !== existingQ.why && r.at >= existingQ.updatedAt) {
          learningRepo.upsertQuestion({ ...existingQ, why: r.why, updatedAt: r.at }, true)
        }
        continue
      }
      const q: LearningQuestion = {
        id: r.id,
        itemId: r.itemId,
        question: r.question,
        answerKey: r.answerKey,
        why: r.why,
        mode: r.mode,
        seconds: r.seconds,
        createdAt: r.at,
        updatedAt: r.at
      }
      learningRepo.upsertQuestion(q, true)
      questionsAdded++
      affectedItemIds.add(r.itemId)
      continue
    }

    const review: LearningReview =
      r.kind === 'review'
        ? {
            id: r.id,
            itemId: r.itemId,
            question: r.question,
            answerKey: r.answerKey,
            said: r.said,
            hints: r.hints,
            at: r.at,
            day: r.day,
            kind: 'direct',
            result: r.result,
            mode: 'type',
            source: 'mad'
          }
        : r.kind === 'regrade'
          ? {
              id: r.id,
              itemId: r.itemId,
              at: r.at,
              day: r.day,
              kind: 'regrade',
              result: r.result,
              regradeOf: r.regradeOf,
              mode: 'type',
              source: 'mad'
            }
          : {
              id: r.id,
              itemId: r.itemId,
              at: r.at,
              day: r.day,
              kind: r.kind,
              mode: 'type',
              source: 'mad'
            }
    if (learningRepo.insertReview(review, true)) {
      reviewsAdded++
      affectedItemIds.add(r.itemId)
    }
  }

  learningRepo.recomputeItems(affectedItemIds)
  void now
  return {
    conceptsAdded,
    questionsAdded,
    reviewsAdded,
    offersAdded,
    affectedItemIds: [...affectedItemIds],
    heldBack
  }
}
