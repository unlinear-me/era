import { describe, expect, it } from 'vitest'
import { computeRecallRate, evaluateItemStillKnown } from '@shared/stillKnown'
import type { LearningReview } from '@shared/types/learning'

function rev(overrides: Partial<LearningReview>): LearningReview {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    itemId: 'i1',
    at: `${overrides.day ?? '2026-01-15'}T09:00:00Z`,
    day: '2026-01-15',
    kind: 'direct',
    result: 'pass',
    mode: 'type',
    source: 'era',
    ...overrides
  }
}

describe('stillKnown (SPEC-006)', () => {
  const item = {
    id: 'i1',
    title: 'LEFT JOIN',
    topicTitle: 'SQL',
    conceptRef: 'C4',
    startAt: '2026-01-01T00:00:00Z'
  }

  it('AC-8: excludes 13-day gap, includes 14-day gap, removes on later miss', () => {
    expect(
      evaluateItemStillKnown(item, [rev({ id: 'r1', day: '2026-01-14', result: 'pass' })]).idea
    ).toBeNull()

    const included = evaluateItemStillKnown(item, [
      rev({ id: 'r1', day: '2026-01-15', result: 'pass', said: 'keeps left rows' })
    ])
    expect(included.idea).toMatchObject({ gapDays: 14, day: '2026-01-15' })
    expect(included.evidence?.said).toBe('keeps left rows')

    const afterMiss = evaluateItemStillKnown(item, [
      rev({ id: 'r1', day: '2026-01-15', result: 'pass' }),
      rev({ id: 'r2', day: '2026-02-01', result: 'miss' })
    ])
    expect(afterMiss.idea).toBeNull()
  })

  it('AC-9: rate requires at least 10 recalls', () => {
    expect(computeRecallRate(7, 9)).toBeNull()
    expect(computeRecallRate(7, 10)).toBe(70)
  })
})
