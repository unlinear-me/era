import type { LearningItem, LearningReview } from '@shared/types/learning'
import type { LearningRepository } from '../repositories/LearningRepository'

function conceptState(item: LearningItem, reviews: readonly LearningReview[]): string {
  if (item.missStreak > 0 || item.sureMiss) return 'Gap'
  const hasLaterPass = reviews.some(
    (r) =>
      r.itemId === item.id && r.kind === 'direct' && r.result === 'pass' && r.day > item.startDue
  )
  return hasLaterPass ? 'Proven' : 'Exposed'
}

function escapePipe(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()
}

/** Builds the SPEC-005 copy-back text for a single MAD topic. Never leaks other topics or logs. */
export function buildMadCopyText(
  learningRepo: LearningRepository,
  topicId: string,
  today: string
): string {
  const items = learningRepo
    .getItemsByTopicIncludingDeleted(topicId)
    .filter((i) => i.source === 'mad' && !i.deletedAt)
  if (items.length === 0) return ''

  const slug = topicId.startsWith('mad:') ? topicId.slice(4) : topicId
  const title = items[0].topicTitle
  const itemIds = new Set(items.map((i) => i.id))
  const reviews = learningRepo
    .getAllReviews()
    .filter((r) => itemIds.has(r.itemId))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id))

  const lines: string[] = [
    'Resume my MAD topic. Start with the newest miss.',
    `MAD v1 | ${slug} | ${escapePipe(title)} | ${today}`,
    '| ID | Concept | Uses | State | Box | Next Review | Gap |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  ]

  const needsNewQuestion: string[] = []
  for (const item of items) {
    const itemReviews = reviews.filter((r) => r.itemId === item.id)
    const state = conceptState(item, itemReviews)
    const ref = item.conceptRef ?? item.id
    lines.push(
      `| ${ref} | ${escapePipe(item.title)} | — | ${state} | ${item.step} | ${item.dueDate} | — |`
    )
    const asked = new Set(itemReviews.filter((r) => r.questionId).map((r) => r.questionId!))
    const fresh = learningRepo
      .getQuestionsForItem(item.id)
      .filter((q) => !q.flaggedAt && !asked.has(q.id)).length
    if (fresh === 0) needsNewQuestion.push(ref)
  }

  const itemById = new Map(items.map((i) => [i.id, i]))
  const recentMisses = [...reviews]
    .filter((r) => r.kind === 'direct' && r.result === 'miss')
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 5)

  for (const miss of recentMisses) {
    const item = itemById.get(miss.itemId)
    if (!item) continue
    const ref = item.conceptRef ?? item.id
    const q = escapePipe(miss.question ?? item.title)
    const k = escapePipe(miss.answerKey ?? '')
    const s = escapePipe(miss.said ?? '')
    const surePart = miss.sure ? ' | sure' : ''
    lines.push(`Miss | ${ref} | ${q} | Key: ${k} | I wrote: ${s}${surePart}`)
  }

  if (needsNewQuestion.length > 0) {
    lines.push(`Please write 1 new question each for: ${needsNewQuestion.join(', ')}`)
  }

  return lines.join('\n')
}
