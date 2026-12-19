import { describe, expect, it } from 'vitest'
import { selectExpiredBackups } from '../../src/main/backup/retention'
import { localDateStr } from '@shared/date'
import { DAY, HOUR } from '../support/factories'

const now = Date.UTC(2026, 2, 10, 12)
const kept = (backups: { time: number }[]): number[] => {
  const expired = new Set(selectExpiredBackups(backups))
  return backups.filter((b) => !expired.has(b)).map((b) => b.time)
}

describe('backup retention', () => {
  it('thins out old backups but keeps the last week and a year of months', () => {
    const daily = Array.from({ length: 400 }, (_, i) => ({ time: now - i * DAY }))
    const result = kept(daily)
    expect(result.slice(0, 7)).toEqual(daily.slice(0, 7).map((b) => b.time))
    expect(result.length).toBeLessThanOrEqual(7 + 4 + 12)
    const months = new Set(result.map((t) => localDateStr(new Date(t)).slice(0, 7)))
    expect(months.size).toBe(12)
  })

  it('keeps the newest of several backups on one earlier day', () => {
    const earlier = [1, 2, 3].map((h) => ({ time: now - 3 * DAY + h * HOUR }))
    const recent = [1, 2, 3].map((h) => ({ time: now - h * HOUR }))
    const result = kept([...earlier, ...recent])
    expect(result).toContain(earlier[2].time)
    expect(result).not.toContain(earlier[0].time)
  })

  it('counts days in local time', () => {
    // The tests run in New York: 18:00 and 20:00 there fall on two UTC days, but one local day
    const lateEvening = new Date(2026, 2, 5, 20).getTime()
    const sameEvening = new Date(2026, 2, 5, 18).getTime()
    const recent = [1, 2, 3].map((h) => ({ time: now - h * HOUR }))
    const result = kept([...recent, { time: sameEvening }, { time: lateEvening }])
    expect(result).toContain(lateEvening)
    expect(result).not.toContain(sameEvening)
  })

  it('a device that was off for a year loses nothing', () => {
    const sparse = [0, 365, 372, 400].map((days) => ({ time: now - days * DAY }))
    expect(selectExpiredBackups(sparse)).toEqual([])
  })
})
