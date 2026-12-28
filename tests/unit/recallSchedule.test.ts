import { describe, expect, it } from 'vitest'
import {
  computeMinutesPerRecall,
  itemRecallMinutes,
  replayRecallSchedule
} from '@shared/recallSchedule'
import type { LearningReview } from '@shared/types/learning'

function review(overrides: Partial<LearningReview>): LearningReview {
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    itemId: 'item-1',
    at: `${overrides.day ?? '2026-01-02'}T09:00:00Z`,
    day: '2026-01-02',
    kind: 'direct',
    result: 'pass',
    mode: 'type',
    source: 'era',
    ...overrides
  }
}

describe('replayRecallSchedule (SPEC-001)', () => {
  const base = {
    startAt: '2026-01-01T10:00:00Z',
    startStep: 1 as const,
    startDue: '2026-01-02'
  }

  it('AC-1: steps progress 1 -> 4 -> 14 -> 45 -> 180 days on due dates', () => {
    const r1 = review({ id: 'r1', day: '2026-01-02', result: 'pass' })
    expect(replayRecallSchedule(base, [r1])).toMatchObject({ step: 2, dueDate: '2026-01-06' })

    const r2 = review({ id: 'r2', day: '2026-01-06', result: 'pass' })
    expect(replayRecallSchedule(base, [r1, r2])).toMatchObject({ step: 3, dueDate: '2026-01-20' })

    const r3 = review({ id: 'r3', day: '2026-01-20', result: 'pass' })
    expect(replayRecallSchedule(base, [r1, r2, r3])).toMatchObject({
      step: 4,
      dueDate: '2026-03-06'
    })

    const r4 = review({ id: 'r4', day: '2026-03-06', result: 'pass' })
    expect(replayRecallSchedule(base, [r1, r2, r3, r4])).toMatchObject({
      step: 5,
      dueDate: '2026-09-02'
    })
  })

  it('AC-2: miss on step 4 resets to step 1 due tomorrow', () => {
    const state = replayRecallSchedule({ ...base, startStep: 4, startDue: '2026-03-06' }, [
      review({ id: 'm1', day: '2026-03-06', result: 'miss' })
    ])
    expect(state).toMatchObject({ step: 1, dueDate: '2026-03-07', missStreak: 1, needsFix: false })
  })

  it('AC-3: second pass on the same day or a retry changes nothing', () => {
    const state = replayRecallSchedule(base, [
      review({ id: 'r1', day: '2026-01-02', at: '2026-01-02T09:00:00Z', result: 'pass' }),
      review({ id: 'r2', day: '2026-01-02', at: '2026-01-02T10:00:00Z', result: 'pass' }),
      review({ id: 'r3', day: '2026-01-03', kind: 'retry', result: 'pass' })
    ])
    expect(state).toMatchObject({ step: 2, dueDate: '2026-01-06' })
  })

  it('AC-4: implied never raises step, and two implied in a row only postpones once', () => {
    const state = replayRecallSchedule(
      { startAt: '2026-12-10T00:00:00Z', startStep: 2, startDue: '2026-12-21' },
      [
        review({ id: 'i1', day: '2026-12-20', kind: 'implied', result: undefined }),
        review({ id: 'i2', day: '2026-12-23', kind: 'implied', result: undefined })
      ]
    )
    expect(state).toMatchObject({ step: 2, dueDate: '2026-12-24' })
  })

  it('AC-16: one miss marked Sure sets needsFix; Not sure does not', () => {
    const sure = replayRecallSchedule(base, [
      review({ id: 'm1', day: '2026-01-02', result: 'miss', sure: true })
    ])
    const unsure = replayRecallSchedule(base, [
      review({ id: 'm2', day: '2026-01-02', result: 'miss', sure: false })
    ])
    expect(sure.needsFix).toBe(true)
    expect(unsure.needsFix).toBe(false)
    expect(sure.step).toBe(unsure.step)
    expect(sure.dueDate).toBe(unsure.dueDate)
  })

  it('regrade to miss moves item back to step 1', () => {
    const state = replayRecallSchedule(base, [
      review({ id: 'r1', day: '2026-01-02', result: 'pass' }),
      review({
        id: 'rg1',
        day: '2026-01-03',
        kind: 'regrade',
        regradeOf: 'r1',
        result: 'miss'
      })
    ])
    expect(state).toMatchObject({ step: 1, dueDate: '2026-01-03' })
  })

  it('handles taught resets, ignored pre-start events, and recall minute budgets', () => {
    const state = replayRecallSchedule(
      { startAt: '2026-01-10T10:00:00Z', startStep: 3, startDue: '2026-01-24' },
      [
        review({ id: 'old', day: '2026-01-05', at: '2026-01-05T10:00:00Z', result: 'miss' }),
        review({ id: 'm1', day: '2026-01-24', result: 'miss', sure: true }),
        review({ id: 't1', day: '2026-01-25', kind: 'taught', result: undefined })
      ]
    )
    expect(state).toMatchObject({ step: 1, dueDate: '2026-01-26', missStreak: 0, needsFix: false })

    // Below 20 timed reviews defaults to 1 minute
    expect(computeMinutesPerRecall([review({ seconds: 120 })])).toEqual({
      minutesPerItem: 1,
      timedCount: 1
    })
    const twenty = Array.from({ length: 20 }, (_, i) =>
      review({
        id: `s-${i}`,
        seconds: 120,
        day: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`
      })
    )
    expect(computeMinutesPerRecall(twenty)).toEqual({ minutesPerItem: 2, timedCount: 20 })
    expect(itemRecallMinutes(1, 'do', 180)).toBe(3)
    expect(itemRecallMinutes(2, 'do', 60)).toBe(2)
    expect(itemRecallMinutes(1.5, 'type', 60)).toBe(1.5)
  })
})
