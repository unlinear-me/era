import { describe, expect, it } from 'vitest'
import {
  dayVerdict,
  focusByHour,
  postponedLabel,
  unrecordedMinutes
} from '../../src/renderer/src/lib/dayTruth'
import {
  buildTimelineCards,
  buildTimelineSegments,
  getLogTime,
  isUnrecordedGap
} from '../../src/renderer/src/lib/timelineUtils'
import { focusSessionStats } from '../../src/renderer/src/lib/utils'
import type { LogEntry } from '@shared/types/log'
import { makeBreak, makeLog, makeTask } from '../support/factories'

const d = (time: string): string =>
  time.length === 5 ? `2026-03-10T${time}:00` : `2026-03-10T${time}`
const focus = (from: string, to: string, o: Partial<LogEntry> = {}): LogEntry =>
  makeLog(d(from), d(to), { goalId: 'g1', goalTitle: 'Report', ...o })
const pause = (from: string, to: string): LogEntry => makeBreak(d(from), d(to))
const minutes = (logs: LogEntry[]): number =>
  logs.reduce((sum, l) => sum + (l.productiveMinutes ?? 0), 0)

describe('timeline segments', () => {
  it('cuts a session around a break inside it and keeps its focus time', () => {
    const segments = buildTimelineSegments([
      focus('09:00', '10:00', { productiveMinutes: 45 }),
      pause('09:20', '09:35')
    ])
    expect(segments.map((s) => s.activityType)).toEqual(['productive', 'break', 'productive'])
    expect(minutes(segments)).toBe(45)
  })

  it('draws no break for pauses too short to be breaks', () => {
    // 44m29s worked in a 45m09s span: 40 s of short pauses, rounded to 44 focus minutes
    const segments = buildTimelineSegments([
      focus('09:00:00', '09:45:09', { productiveMinutes: 44 })
    ])
    expect(segments.map((s) => s.activityType)).toEqual(['productive'])
    expect(minutes(segments)).toBe(44)
  })

  it('shows time between entries as having no record, not as a break', () => {
    const segments = buildTimelineSegments([
      focus('09:00', '09:30'),
      focus('10:00', '10:30', { goalId: 'g2' })
    ])
    expect(segments.map((s) => s.text)).toContain('No record')
    expect(segments.filter(isUnrecordedGap)).toHaveLength(1)
    expect(isUnrecordedGap(pause('09:30', '10:00'))).toBe(false)
  })

  it('never overlaps, whatever was recorded', () => {
    const segments = buildTimelineSegments([
      focus('09:00', '11:00'),
      focus('09:30', '09:45', { goalId: 'g2' }),
      pause('10:00', '10:20'),
      pause('10:10', '10:30'),
      focus('10:50', '11:20', { goalId: 'g3' })
    ])
    expect(segments.length).toBeGreaterThan(4)
    for (let i = 1; i < segments.length; i++) {
      expect(getLogTime(segments[i]).start).toBeGreaterThanOrEqual(getLogTime(segments[i - 1]).end)
    }
  })

  it('joins neighbours of one task', () => {
    const a = focus('09:00', '09:25')
    const b = focus('09:26', '09:50')
    const [joined, ...rest] = buildTimelineSegments([b, a])
    expect(rest).toEqual([])
    expect(minutes([joined])).toBe(49)
  })
})

it('timeline cards show all breaks >= 1 min as distinct cards', () => {
  const cards = (breakEnd: string): unknown[] =>
    buildTimelineCards(
      buildTimelineSegments([focus('09:00', '10:00'), pause('09:20', breakEnd)])
    ).map((c) => [c.log.activityType, c.shortBreaks])

  // Both 3m (09:23) and 10m (09:30) breaks are >= 1 min, so each gets its own distinct break card
  expect(cards('09:23')).toEqual([
    ['productive', 0],
    ['break', 0],
    ['productive', 0]
  ])
  expect(cards('09:30')).toEqual([
    ['productive', 0],
    ['break', 0],
    ['productive', 0]
  ])
})

describe('day review facts', () => {
  it('spreads focus over the hours it happened in, without the breaks', () => {
    const hours = focusByHour([
      focus('09:30', '11:00', { productiveMinutes: 60 }),
      pause('10:00', '10:30')
    ])
    expect(hours[9]).toBeCloseTo(30)
    expect(hours[10]).toBeCloseTo(30)
    expect(hours.reduce((a, b) => a + b)).toBeCloseTo(60)
  })

  it('counts unrecorded gaps but not a long absence', () => {
    expect(
      unrecordedMinutes([
        focus('06:00', '07:00'),
        focus('07:20', '08:00'),
        focus('14:00', '15:00'),
        pause('15:00', '15:10')
      ])
    ).toBe(20)
  })

  it.each([
    [150, true, '2h 30m focused so far, 30m over the 2h target.'],
    [120, false, '2h focused. 2h target reached.'],
    [90, true, '1h 30m focused so far. 30m left to reach 2h.'],
    [90, false, '1h 30m focused. Missed the 2h target by 30m.']
  ])('%i of 120 minutes, today: %s', (total, isToday, expected) => {
    const review = {
      date: '2026-03-10',
      goals: [],
      logs: [],
      totalProductiveMinutes: total,
      goalBreakdown: [],
      otherProductiveMinutes: 0,
      unclassifiedLogs: []
    }
    expect(dayVerdict(review, 120, isToday)[0]).toBe(expected)
  })

  it('labels put-off tasks only while they are open', () => {
    const old = makeTask({ date: '2026-03-07' })
    expect(postponedLabel(old, '2026-03-10')).toBe('Not started for 3 days')
    expect(postponedLabel(old, '2026-03-09')).toBeNull()
    expect(postponedLabel({ ...old, status: 'done' }, '2026-03-10')).toBeNull()
    expect(postponedLabel({ ...old, postponedCount: 2 }, '2026-03-10')).toBe('Postponed 2 times')
  })
})

describe('session stats', () => {
  it('count only entries with focus time in them', () => {
    const stats = focusSessionStats([
      focus('09:00', '09:40', { productiveMinutes: 40 }),
      focus('10:00', '10:01', { productiveMinutes: 0 }),
      focus('11:00', '11:20', { productiveMinutes: 20 }),
      pause('11:20', '11:30')
    ])
    expect(stats).toEqual({ count: 2, avg: 30, longest: 40 })
  })

  it('make one session plus a break a single session', () => {
    const stats = focusSessionStats([focus('09:00', '09:40'), pause('09:40', '09:50')])
    expect(stats.count).toBe(1)
  })
})

it('an entry without an activity type counts only the focus it states, as the day total does', () => {
  const unclassified = focus('11:00', '11:30')
  delete unclassified.activityType
  delete unclassified.productiveMinutes
  const stated = { ...unclassified, id: 'stated', productiveMinutes: 10 }
  expect(minutes(buildTimelineSegments([unclassified]))).toBe(0)
  expect(focusByHour([unclassified]).reduce((a, b) => a + b, 0)).toBe(0)
  expect(focusSessionStats([unclassified, stated])).toMatchObject({ count: 1, longest: 10 })
})
