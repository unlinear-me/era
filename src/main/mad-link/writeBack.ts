import path from 'path'
import type { MadRejectedLine } from '@shared/types/madLink'
import { shiftDate } from '@shared/date'
import { atomicWriteText } from '../platform/atomicWrite'
import type { LearningRepository } from '../repositories/LearningRepository'
import type { LearningOffersRepository } from '../repositories/LearningOffersRepository'
import type { LearningService } from '../services/LearningService'

const ANSWERS_RETENTION_DAYS = 90

interface ScheduleConcept {
  topic: string
  concept: string
  box: number
  due: string
  misses: number
  needsFix: boolean
  noQuestion: boolean
  fresh: number
  paused?: true
}

export interface MadWriteBackInput {
  folderPath: string
  linked: boolean
  today: string
  rejected: MadRejectedLine[]
  learningRepo: LearningRepository
  offersRepo: LearningOffersRepository
  learningService: LearningService
}

function topicSlugOf(topicId: string): string {
  return topicId.startsWith('mad:') ? topicId.slice(4) : topicId
}

export function buildSchedulePayload(input: MadWriteBackInput): Record<string, unknown> {
  const { linked, rejected, learningRepo, learningService } = input
  const allReviews = learningRepo.getAllReviews()
  const madItems = learningRepo
    .getAllItems()
    .filter((i) => i.source === 'mad' && Boolean(i.conceptRef))
    .sort((a, b) => a.topicId.localeCompare(b.topicId) || a.id.localeCompare(b.id))

  const concepts: ScheduleConcept[] = madItems.map((item) => {
    const fresh = learningService.getFreshQuestionCount(item.id, allReviews)
    const noQuestion = !learningService.hasUsableQuestion(item.id)
    const entry: ScheduleConcept = {
      topic: topicSlugOf(item.topicId),
      concept: item.conceptRef!,
      box: item.step,
      due: item.dueDate,
      misses: item.missStreak,
      needsFix: item.missStreak >= 2 || item.sureMiss,
      noQuestion,
      fresh
    }
    if (item.status === 'paused') entry.paused = true
    return entry
  })

  return {
    v: 1,
    linked,
    writtenAt: new Date().toISOString(),
    acceptNew: linked ? learningService.getBudgetInfo().acceptNew : true,
    concepts,
    rejected
  }
}

export function buildAnswersJsonl(input: MadWriteBackInput): string {
  const { today, learningRepo, offersRepo } = input
  const cutoff = shiftDate(today, -ANSWERS_RETENTION_DAYS)
  const madItems = new Map(
    learningRepo
      .getAllItems()
      .filter((i) => i.source === 'mad')
      .map((i) => [i.id, i])
  )
  const allReviews = learningRepo
    .getAllReviews()
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))

  // Apply only era-originated regrades (MAD's own regrade lines never alter answers.jsonl)
  const eraRegrades = new Map<string, 'pass' | 'miss'>()
  for (const r of allReviews) {
    if (r.kind === 'regrade' && r.source === 'era' && r.regradeOf && r.result) {
      eraRegrades.set(r.regradeOf, r.result)
    }
  }

  const lines: string[] = []
  for (const r of allReviews) {
    if (r.source !== 'era' || r.day < cutoff) continue
    if (r.kind !== 'direct' && r.kind !== 'retry') continue
    const item = madItems.get(r.itemId)
    if (!item || !item.conceptRef) continue
    const entry: Record<string, unknown> = {
      v: 1,
      id: r.id,
      at: r.at,
      topic: topicSlugOf(item.topicId),
      concept: item.conceptRef,
      question: r.question ?? '',
      key: r.answerKey ?? '',
      result: eraRegrades.get(r.id) ?? r.result,
      flagged: false
    }
    if (r.mode === 'do') {
      entry.mode = 'do'
    } else {
      entry.said = r.said ?? ''
      if (r.sure !== undefined) entry.sure = r.sure
    }
    if (r.kind === 'retry') entry.retry = true
    lines.push(JSON.stringify(entry))
  }

  // Flagged questions
  for (const q of learningRepo.getAllQuestions()) {
    if (!q.flaggedAt) continue
    const day = q.flaggedAt.slice(0, 10)
    if (day < cutoff) continue
    const item = madItems.get(q.itemId)
    if (!item || !item.conceptRef) continue
    lines.push(
      JSON.stringify({
        v: 1,
        id: `flag-${q.id}`,
        at: q.flaggedAt,
        topic: topicSlugOf(item.topicId),
        concept: item.conceptRef,
        question: q.question,
        key: q.answerKey,
        flagged: true
      })
    )
  }

  // Completed missions with reports (MAD topics only)
  for (const offer of offersRepo.getCompletedMissionsWithReports()) {
    if (!offer.topicId.startsWith('mad:')) continue
    const day = (offer.doneAt ?? offer.updatedAt).slice(0, 10)
    if (day < cutoff) continue
    lines.push(
      JSON.stringify({
        v: 1,
        id: `mission-${offer.id}`,
        type: 'mission',
        at: offer.doneAt ?? offer.updatedAt,
        topic: topicSlugOf(offer.topicId),
        title: offer.title,
        said: offer.report ?? '',
        done: true
      })
    )
  }

  return lines.length > 0 ? `${lines.join('\n')}\n` : ''
}

export async function writeMadBackFiles(input: MadWriteBackInput): Promise<void> {
  const eraDir = path.join(input.folderPath, 'era')
  const schedulePath = path.join(eraDir, 'schedule.json')
  const answersPath = path.join(eraDir, 'answers.jsonl')
  const scheduleBody = JSON.stringify(buildSchedulePayload(input), null, 2)
  await atomicWriteText(schedulePath, scheduleBody)
  if (input.linked) {
    await atomicWriteText(answersPath, buildAnswersJsonl(input))
  }
}
