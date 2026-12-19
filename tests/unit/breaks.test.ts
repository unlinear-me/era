import { describe, expect, it } from 'vitest'
import { MIN_BREAK_MS, OFF_TIME_MS, capProductiveMinutes, splitBreak } from '@shared/breaks'
import { at, iso, makeBreak, makeLog } from '../support/factories'

describe('splitBreak', () => {
  const start = at('2026-03-10T10:00:00')

  it('records only absences longer than a minute and no longer than off time', () => {
    expect(splitBreak(start, start + MIN_BREAK_MS)).toEqual([])
    expect(splitBreak(start, start + MIN_BREAK_MS + 1)).toHaveLength(1)
    expect(splitBreak(start, start + OFF_TIME_MS)).toHaveLength(1)
    expect(splitBreak(start, start + OFF_TIME_MS + 1)).toEqual([])
  })

  it('ignores a clock that ran backwards or an unknown start', () => {
    expect(splitBreak(start, start - 10 * 60_000)).toEqual([])
    expect(splitBreak(NaN, start)).toEqual([])
  })

  it('splits at local midnight without losing or repeating time', () => {
    const parts = splitBreak(at('2026-03-10T23:40:00'), at('2026-03-11T00:30:00'))

    expect(parts.map((p) => p.date)).toEqual(['2026-03-10', '2026-03-11'])
    expect(parts.map((p) => p.entry.durationMinutes)).toEqual([20, 30])
    expect(parts[0].entry.endedAt).toBe(iso('2026-03-11T00:00:00'))
    expect(parts[1].entry.startedAt).toBe(parts[0].entry.endedAt)
    expect(parts[0].entry.id).not.toBe(parts[1].entry.id)
  })

  it('splits at the right midnight on the day the clocks change', () => {
    // 2026-03-08 has 23 hours in New York
    const parts = splitBreak(at('2026-03-08T23:00:00'), at('2026-03-09T00:10:00'))
    expect(parts.map((p) => [p.date, p.entry.durationMinutes])).toEqual([
      ['2026-03-08', 60],
      ['2026-03-09', 10]
    ])
  })
})

describe('capProductiveMinutes', () => {
  const focus = makeLog('2026-03-10T09:00:00', '2026-03-10T10:00:00')

  it('counts overlapping breaks once', () => {
    const breaks = [
      makeBreak('2026-03-10T09:10:00', '2026-03-10T09:30:00'),
      makeBreak('2026-03-10T09:20:00', '2026-03-10T09:40:00'),
      makeBreak('2026-03-10T09:15:00', '2026-03-10T09:20:00')
    ]
    expect(capProductiveMinutes(focus, breaks).productiveMinutes).toBe(30)
  })

  it('counts only the part of a break inside the session', () => {
    const early = makeBreak('2026-03-10T08:30:00', '2026-03-10T09:15:00')
    expect(capProductiveMinutes(focus, [early]).productiveMinutes).toBe(45)
  })

  it('never raises the time', () => {
    const shortWork = { ...focus, productiveMinutes: 10 }
    const coffee = makeBreak('2026-03-10T09:00:00', '2026-03-10T09:05:00')
    expect(capProductiveMinutes(shortWork, [coffee]).productiveMinutes).toBe(10)
  })
})
