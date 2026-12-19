import { describe, expect, it } from 'vitest'
import {
  canBeParentHorizon,
  compareHorizons,
  comparePeriodKeys,
  currentPeriodKey,
  formatPeriodLabel,
  getContainingPeriodKey,
  isHorizon,
  isValidPeriodKey,
  periodKeyForDate,
  shiftPeriodKey
} from '@shared/horizonPeriod'

describe('horizon helpers', () => {
  it('validates horizons and upward parent ordering', () => {
    expect(isHorizon('week')).toBe(true)
    expect(isHorizon('life')).toBe(true)
    expect(isHorizon('day')).toBe(false)
    expect(isHorizon(null)).toBe(false)

    expect(compareHorizons('week', 'month')).toBeLessThan(0)
    expect(compareHorizons('life', 'decade')).toBeGreaterThan(0)

    expect(canBeParentHorizon('week', 'month')).toBe(true)
    expect(canBeParentHorizon('week', 'life')).toBe(true)
    expect(canBeParentHorizon('month', 'month')).toBe(false)
    expect(canBeParentHorizon('year', 'week')).toBe(false)
    expect(canBeParentHorizon('life', 'life')).toBe(false)
  })
})

describe('period key validation', () => {
  it('accepts valid keys and rejects malformed or out-of-range keys', () => {
    expect(isValidPeriodKey('week', '2026-W53')).toBe(true) // 2026 has 53 ISO weeks
    expect(isValidPeriodKey('week', '2025-W53')).toBe(false) // 2025 has 52 ISO weeks
    expect(isValidPeriodKey('week', '2026-W00')).toBe(false)
    expect(isValidPeriodKey('week', '2026-W54')).toBe(false)

    expect(isValidPeriodKey('month', '2026-01')).toBe(true)
    expect(isValidPeriodKey('month', '2026-12')).toBe(true)
    expect(isValidPeriodKey('month', '2026-13')).toBe(false)
    expect(isValidPeriodKey('month', '2026-1')).toBe(false)

    expect(isValidPeriodKey('year', '2026')).toBe(true)
    expect(isValidPeriodKey('year', '26')).toBe(false)

    expect(isValidPeriodKey('decade', '2020-2029')).toBe(true)
    expect(isValidPeriodKey('decade', '2021-2030')).toBe(false)
    expect(isValidPeriodKey('decade', '2020-2039')).toBe(false)

    expect(isValidPeriodKey('life', 'life')).toBe(true)
    expect(isValidPeriodKey('life', '2026')).toBe(false)
  })
})

describe('current and date-mapped period keys', () => {
  it('handles ISO year-boundary weeks accurately', () => {
    // 2026-12-31 is Thursday of 2026-W53
    expect(periodKeyForDate('week', '2026-12-31')).toBe('2026-W53')
    // 2027-01-01 is Friday of 2026-W53
    expect(periodKeyForDate('week', '2027-01-01')).toBe('2026-W53')
    // 2027-01-04 is Monday of 2027-W01
    expect(periodKeyForDate('week', '2027-01-04')).toBe('2027-W01')
    // 2024-12-30 is Monday of 2025-W01
    expect(periodKeyForDate('week', '2024-12-30')).toBe('2025-W01')
  })

  it('handles leap-year months and decade boundaries', () => {
    expect(periodKeyForDate('month', '2024-02-29')).toBe('2024-02')
    expect(periodKeyForDate('decade', '2019-12-31')).toBe('2010-2019')
    expect(periodKeyForDate('decade', '2020-01-01')).toBe('2020-2029')
    expect(periodKeyForDate('decade', '2029-12-31')).toBe('2020-2029')
    expect(periodKeyForDate('decade', '2030-01-01')).toBe('2030-2039')
    expect(currentPeriodKey('life', new Date(2026, 11, 19))).toBe('life')
  })
})

describe('shifting, comparing, formatting, and containment', () => {
  it('shifts period keys forward and backward across boundaries', () => {
    expect(shiftPeriodKey('week', '2026-W52', 1)).toBe('2026-W53')
    expect(shiftPeriodKey('week', '2026-W53', 1)).toBe('2027-W01')
    expect(shiftPeriodKey('week', '2027-W01', -1)).toBe('2026-W53')

    expect(shiftPeriodKey('month', '2026-12', 1)).toBe('2027-01')
    expect(shiftPeriodKey('month', '2027-01', -1)).toBe('2026-12')

    expect(shiftPeriodKey('year', '2026', 2)).toBe('2028')
    expect(shiftPeriodKey('year', '2026', -1)).toBe('2025')

    expect(shiftPeriodKey('decade', '2020-2029', 1)).toBe('2030-2039')
    expect(shiftPeriodKey('decade', '2020-2029', -1)).toBe('2010-2019')

    expect(shiftPeriodKey('life', 'life', 5)).toBe('life')
    expect(() => shiftPeriodKey('month', '2026-13', 1)).toThrow('Invalid')
  })

  it('compares and formats period keys cleanly', () => {
    expect(comparePeriodKeys('week', '2026-W51', '2026-W52')).toBe(-1)
    expect(comparePeriodKeys('month', '2026-12', '2026-12')).toBe(0)
    expect(comparePeriodKeys('decade', '2030-2039', '2020-2029')).toBe(1)

    expect(formatPeriodLabel('week', '2026-W51')).toBe('Dec 14–20, 2026')
    expect(formatPeriodLabel('week', '2026-W53')).toBe('Dec 28, 2026–Jan 3, 2027')
    expect(formatPeriodLabel('month', '2026-12')).toBe('December 2026')
    expect(formatPeriodLabel('year', '2026')).toBe('2026')
    expect(formatPeriodLabel('decade', '2020-2029')).toBe('2020–2029')
    expect(formatPeriodLabel('life', 'life')).toBe('Life')
  })

  it('maps lower period keys to containing higher periods', () => {
    expect(getContainingPeriodKey('week', '2026-W51', 'month')).toBe('2026-12')
    expect(getContainingPeriodKey('week', '2026-W53', 'year')).toBe('2026')
    expect(getContainingPeriodKey('week', '2026-W53', 'decade')).toBe('2020-2029')
    expect(getContainingPeriodKey('month', '2026-12', 'life')).toBe('life')
    expect(getContainingPeriodKey('year', '2026', 'month')).toBeNull()
    expect(getContainingPeriodKey('month', '2026-12', 'month')).toBeNull()
  })
})
