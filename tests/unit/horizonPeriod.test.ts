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
    expect(isHorizon('quarter')).toBe(true)
    expect(isHorizon('half_year')).toBe(true)
    expect(isHorizon('thirty_years')).toBe(true)
    expect(isHorizon('life')).toBe(true)
    expect(isHorizon('day')).toBe(false)
    expect(isHorizon(null)).toBe(false)

    expect(compareHorizons('week', 'month')).toBeLessThan(0)
    expect(compareHorizons('month', 'quarter')).toBeLessThan(0)
    expect(compareHorizons('quarter', 'half_year')).toBeLessThan(0)
    expect(compareHorizons('half_year', 'year')).toBeLessThan(0)
    expect(compareHorizons('decade', 'thirty_years')).toBeLessThan(0)
    expect(compareHorizons('life', 'thirty_years')).toBeGreaterThan(0)

    expect(canBeParentHorizon('week', 'month')).toBe(true)
    expect(canBeParentHorizon('quarter', 'half_year')).toBe(true)
    expect(canBeParentHorizon('half_year', 'quarter')).toBe(false)
    expect(canBeParentHorizon('decade', 'thirty_years')).toBe(true)
    expect(canBeParentHorizon('thirty_years', 'decade')).toBe(false)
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

    expect(isValidPeriodKey('quarter', '2026-Q1')).toBe(true)
    expect(isValidPeriodKey('quarter', '2026-Q4')).toBe(true)
    expect(isValidPeriodKey('quarter', '2026-Q0')).toBe(false)
    expect(isValidPeriodKey('quarter', '2026-Q5')).toBe(false)

    expect(isValidPeriodKey('half_year', '2026-H1')).toBe(true)
    expect(isValidPeriodKey('half_year', '2026-H2')).toBe(true)
    expect(isValidPeriodKey('half_year', '2026-H0')).toBe(false)
    expect(isValidPeriodKey('half_year', '2026-H3')).toBe(false)

    expect(isValidPeriodKey('year', '2026')).toBe(true)
    expect(isValidPeriodKey('year', '26')).toBe(false)

    expect(isValidPeriodKey('decade', '2020-2029')).toBe(true)
    expect(isValidPeriodKey('decade', '2021-2030')).toBe(false)
    expect(isValidPeriodKey('decade', '2020-2039')).toBe(false)

    expect(isValidPeriodKey('thirty_years', '2010-2039')).toBe(true)
    expect(isValidPeriodKey('thirty_years', '1980-2009')).toBe(true)
    expect(isValidPeriodKey('thirty_years', '2020-2049')).toBe(false)
    expect(isValidPeriodKey('thirty_years', '2010-2040')).toBe(false)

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

  it('handles leap-year months, quarters, half-years, and decade/30-year boundaries', () => {
    expect(periodKeyForDate('month', '2024-02-29')).toBe('2024-02')
    expect(periodKeyForDate('quarter', '2026-01-01')).toBe('2026-Q1')
    expect(periodKeyForDate('quarter', '2026-03-31')).toBe('2026-Q1')
    expect(periodKeyForDate('quarter', '2026-04-01')).toBe('2026-Q2')
    expect(periodKeyForDate('quarter', '2026-07-01')).toBe('2026-Q3')
    expect(periodKeyForDate('quarter', '2026-12-31')).toBe('2026-Q4')
    expect(periodKeyForDate('half_year', '2026-06-30')).toBe('2026-H1')
    expect(periodKeyForDate('half_year', '2026-07-01')).toBe('2026-H2')
    expect(periodKeyForDate('decade', '2019-12-31')).toBe('2010-2019')
    expect(periodKeyForDate('decade', '2020-01-01')).toBe('2020-2029')
    expect(periodKeyForDate('decade', '2029-12-31')).toBe('2020-2029')
    expect(periodKeyForDate('decade', '2030-01-01')).toBe('2030-2039')
    expect(periodKeyForDate('thirty_years', '2009-12-31')).toBe('1980-2009')
    expect(periodKeyForDate('thirty_years', '2010-01-01')).toBe('2010-2039')
    expect(periodKeyForDate('thirty_years', '2039-12-31')).toBe('2010-2039')
    expect(periodKeyForDate('thirty_years', '2040-01-01')).toBe('2040-2069')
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

    expect(shiftPeriodKey('quarter', '2026-Q4', 1)).toBe('2027-Q1')
    expect(shiftPeriodKey('quarter', '2027-Q1', -1)).toBe('2026-Q4')

    expect(shiftPeriodKey('half_year', '2026-H2', 1)).toBe('2027-H1')
    expect(shiftPeriodKey('half_year', '2027-H1', -1)).toBe('2026-H2')

    expect(shiftPeriodKey('year', '2026', 2)).toBe('2028')
    expect(shiftPeriodKey('year', '2026', -1)).toBe('2025')

    expect(shiftPeriodKey('decade', '2020-2029', 1)).toBe('2030-2039')
    expect(shiftPeriodKey('decade', '2020-2029', -1)).toBe('2010-2019')

    expect(shiftPeriodKey('thirty_years', '2010-2039', 1)).toBe('2040-2069')
    expect(shiftPeriodKey('thirty_years', '2010-2039', -1)).toBe('1980-2009')

    expect(shiftPeriodKey('life', 'life', 5)).toBe('life')
    expect(() => shiftPeriodKey('month', '2026-13', 1)).toThrow('Invalid')
  })

  it('compares and formats period keys cleanly', () => {
    expect(comparePeriodKeys('week', '2026-W51', '2026-W52')).toBe(-1)
    expect(comparePeriodKeys('month', '2026-12', '2026-12')).toBe(0)
    expect(comparePeriodKeys('quarter', '2026-Q2', '2026-Q4')).toBe(-1)
    expect(comparePeriodKeys('half_year', '2026-H2', '2026-H1')).toBe(1)
    expect(comparePeriodKeys('decade', '2030-2039', '2020-2029')).toBe(1)
    expect(comparePeriodKeys('thirty_years', '2040-2069', '2010-2039')).toBe(1)

    expect(formatPeriodLabel('week', '2026-W51')).toBe('Dec 14–20, 2026')
    expect(formatPeriodLabel('week', '2026-W53')).toBe('Dec 28, 2026–Jan 3, 2027')
    expect(formatPeriodLabel('month', '2026-12')).toBe('December 2026')
    expect(formatPeriodLabel('quarter', '2026-Q3')).toBe('Q3 2026')
    expect(formatPeriodLabel('half_year', '2026-H2')).toBe('H2 2026')
    expect(formatPeriodLabel('year', '2026')).toBe('2026')
    expect(formatPeriodLabel('decade', '2020-2029')).toBe('2020–2029')
    expect(formatPeriodLabel('thirty_years', '2010-2039')).toBe('2010–2039')
    expect(formatPeriodLabel('life', 'life')).toBe('Life')
  })

  it('maps lower period keys to containing higher periods', () => {
    expect(getContainingPeriodKey('week', '2026-W51', 'month')).toBe('2026-12')
    expect(getContainingPeriodKey('week', '2026-W51', 'quarter')).toBe('2026-Q4')
    expect(getContainingPeriodKey('week', '2026-W51', 'half_year')).toBe('2026-H2')
    expect(getContainingPeriodKey('week', '2026-W53', 'year')).toBe('2026')
    expect(getContainingPeriodKey('week', '2026-W53', 'decade')).toBe('2020-2029')
    expect(getContainingPeriodKey('week', '2026-W53', 'thirty_years')).toBe('2010-2039')
    expect(getContainingPeriodKey('month', '2026-04', 'quarter')).toBe('2026-Q2')
    expect(getContainingPeriodKey('month', '2026-04', 'half_year')).toBe('2026-H1')
    expect(getContainingPeriodKey('quarter', '2026-Q2', 'half_year')).toBe('2026-H1')
    expect(getContainingPeriodKey('quarter', '2026-Q3', 'half_year')).toBe('2026-H2')
    expect(getContainingPeriodKey('half_year', '2026-H2', 'year')).toBe('2026')
    expect(getContainingPeriodKey('decade', '2020-2029', 'thirty_years')).toBe('2010-2039')
    expect(getContainingPeriodKey('month', '2026-12', 'life')).toBe('life')
    expect(getContainingPeriodKey('year', '2026', 'month')).toBeNull()
    expect(getContainingPeriodKey('year', '2026', 'half_year')).toBeNull()
    expect(getContainingPeriodKey('month', '2026-12', 'month')).toBeNull()
  })
})
