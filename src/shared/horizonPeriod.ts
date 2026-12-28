import { parseLocalDate } from './date'
import { HORIZONS, HORIZON_RANK, type Horizon } from './types/horizonGoal'

const WEEK_RE = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/
const QUARTER_RE = /^(\d{4})-Q([1-4])$/
const HALF_YEAR_RE = /^(\d{4})-H([1-2])$/
const YEAR_RE = /^(\d{4})$/
const DECADE_RE = /^(\d{3}0)-(\d{3}9)$/
const THIRTY_YEAR_RE = /^(\d{4})-(\d{4})$/
const LIFE_RE = /^life$/

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

export function isHorizon(value: unknown): value is Horizon {
  return typeof value === 'string' && (HORIZONS as readonly string[]).includes(value)
}

export function compareHorizons(a: Horizon, b: Horizon): number {
  return HORIZON_RANK[a] - HORIZON_RANK[b]
}

export function canBeParentHorizon(child: Horizon, parent: Horizon): boolean {
  return HORIZON_RANK[parent] > HORIZON_RANK[child]
}

/** Number of ISO-8601 weeks (52 or 53) in a given ISO week-year. */
function isoWeeksInYear(year: number): number {
  const jan1Day = new Date(Date.UTC(year, 0, 1)).getUTCDay()
  const dec31Day = new Date(Date.UTC(year, 11, 31)).getUTCDay()
  return jan1Day === 4 || dec31Day === 4 ? 53 : 52
}

/** Converts a local calendar date (year, month 0-based, day) to ISO week-year & week number. */
function toIsoWeek(date: Date): { weekYear: number; week: number } {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNr = (target.getUTCDay() + 6) % 7 // Monday = 0 .. Sunday = 6
  target.setUTCDate(target.getUTCDate() - dayNr + 3) // Nearest Thursday
  const weekYear = target.getUTCFullYear()
  const firstThursday = new Date(Date.UTC(weekYear, 0, 4))
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3)
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000))
  return { weekYear, week }
}

/** Returns the UTC Monday Date of a given ISO week-year and week number. */
function isoWeekStartUtc(weekYear: number, week: number): Date {
  const jan4 = new Date(Date.UTC(weekYear, 0, 4))
  const jan4DayNr = (jan4.getUTCDay() + 6) % 7
  const week1Monday = new Date(jan4)
  week1Monday.setUTCDate(jan4.getUTCDate() - jan4DayNr)
  const monday = new Date(week1Monday)
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7)
  return monday
}

function formatWeekKey(weekYear: number, week: number): string {
  return `${String(weekYear).padStart(4, '0')}-W${String(week).padStart(2, '0')}`
}

function formatMonthKey(year: number, monthIndex: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}`
}

function formatQuarterKey(year: number, quarter: number): string {
  return `${String(year).padStart(4, '0')}-Q${quarter}`
}

function formatHalfYearKey(year: number, half: number): string {
  return `${String(year).padStart(4, '0')}-H${half}`
}

function formatDecadeKey(startYear: number): string {
  const decadeStart = Math.floor(startYear / 10) * 10
  return `${String(decadeStart).padStart(4, '0')}-${String(decadeStart + 9).padStart(4, '0')}`
}

function formatThirtyYearKey(startYear: number): string {
  const blockStart = Math.floor(startYear / 30) * 30
  return `${String(blockStart).padStart(4, '0')}-${String(blockStart + 29).padStart(4, '0')}`
}

export function isValidPeriodKey(horizon: Horizon, key: string): boolean {
  if (typeof key !== 'string') return false
  switch (horizon) {
    case 'week': {
      const m = WEEK_RE.exec(key)
      if (!m) return false
      const year = Number(m[1])
      const week = Number(m[2])
      return week >= 1 && week <= isoWeeksInYear(year)
    }
    case 'month':
      return MONTH_RE.test(key)
    case 'quarter':
      return QUARTER_RE.test(key)
    case 'half_year':
      return HALF_YEAR_RE.test(key)
    case 'year':
      return YEAR_RE.test(key)
    case 'decade': {
      const m = DECADE_RE.exec(key)
      if (!m) return false
      return Number(m[2]) === Number(m[1]) + 9
    }
    case 'thirty_years': {
      const m = THIRTY_YEAR_RE.exec(key)
      if (!m) return false
      const start = Number(m[1])
      return start % 30 === 0 && Number(m[2]) === start + 29
    }
    case 'life':
      return LIFE_RE.test(key)
  }
}

export function currentPeriodKey(horizon: Horizon, date: Date = new Date()): string {
  switch (horizon) {
    case 'week': {
      const { weekYear, week } = toIsoWeek(date)
      return formatWeekKey(weekYear, week)
    }
    case 'month':
      return formatMonthKey(date.getFullYear(), date.getMonth())
    case 'quarter':
      return formatQuarterKey(date.getFullYear(), Math.floor(date.getMonth() / 3) + 1)
    case 'half_year':
      return formatHalfYearKey(date.getFullYear(), date.getMonth() < 6 ? 1 : 2)
    case 'year':
      return String(date.getFullYear()).padStart(4, '0')
    case 'decade':
      return formatDecadeKey(date.getFullYear())
    case 'thirty_years':
      return formatThirtyYearKey(date.getFullYear())
    case 'life':
      return 'life'
  }
}

export function periodKeyForDate(horizon: Horizon, dateStr: string): string {
  return currentPeriodKey(horizon, parseLocalDate(dateStr))
}

export function shiftPeriodKey(horizon: Horizon, key: string, delta: number): string {
  if (!isValidPeriodKey(horizon, key)) {
    throw new Error(`Invalid ${horizon} period key: "${key}"`)
  }
  if (delta === 0 || horizon === 'life') return key

  switch (horizon) {
    case 'week': {
      const [, yStr, wStr] = WEEK_RE.exec(key)!
      const monday = isoWeekStartUtc(Number(yStr), Number(wStr))
      monday.setUTCDate(monday.getUTCDate() + delta * 7)
      // Use noon local representation matching the UTC calendar date to avoid TZ shifts
      const localDate = new Date(
        monday.getUTCFullYear(),
        monday.getUTCMonth(),
        monday.getUTCDate(),
        12
      )
      const next = toIsoWeek(localDate)
      return formatWeekKey(next.weekYear, next.week)
    }
    case 'month': {
      const [, yStr, mStr] = MONTH_RE.exec(key)!
      const totalMonths = Number(yStr) * 12 + (Number(mStr) - 1) + delta
      const nextYear = Math.floor(totalMonths / 12)
      const nextMonth = ((totalMonths % 12) + 12) % 12
      return formatMonthKey(nextYear, nextMonth)
    }
    case 'quarter': {
      const [, yStr, qStr] = QUARTER_RE.exec(key)!
      const totalQuarters = Number(yStr) * 4 + (Number(qStr) - 1) + delta
      const nextYear = Math.floor(totalQuarters / 4)
      const nextQuarter = ((totalQuarters % 4) + 4) % 4
      return formatQuarterKey(nextYear, nextQuarter + 1)
    }
    case 'half_year': {
      const [, yStr, hStr] = HALF_YEAR_RE.exec(key)!
      const totalHalves = Number(yStr) * 2 + (Number(hStr) - 1) + delta
      const nextYear = Math.floor(totalHalves / 2)
      const nextHalf = ((totalHalves % 2) + 2) % 2
      return formatHalfYearKey(nextYear, nextHalf + 1)
    }
    case 'year': {
      return String(Number(key) + delta).padStart(4, '0')
    }
    case 'decade': {
      const [, startStr] = DECADE_RE.exec(key)!
      return formatDecadeKey(Number(startStr) + delta * 10)
    }
    case 'thirty_years': {
      const [, startStr] = THIRTY_YEAR_RE.exec(key)!
      return formatThirtyYearKey(Number(startStr) + delta * 30)
    }
  }
}

export function comparePeriodKeys(horizon: Horizon, a: string, b: string): number {
  if (!isValidPeriodKey(horizon, a)) throw new Error(`Invalid ${horizon} period key: "${a}"`)
  if (!isValidPeriodKey(horizon, b)) throw new Error(`Invalid ${horizon} period key: "${b}"`)
  if (a === b) return 0
  return a < b ? -1 : 1
}

export function formatPeriodLabel(horizon: Horizon, key: string): string {
  if (!isValidPeriodKey(horizon, key)) return key

  switch (horizon) {
    case 'week': {
      const [, yStr, wStr] = WEEK_RE.exec(key)!
      const start = isoWeekStartUtc(Number(yStr), Number(wStr))
      const end = new Date(start)
      end.setUTCDate(start.getUTCDate() + 6)
      const sm = MONTH_SHORT[start.getUTCMonth()]
      const em = MONTH_SHORT[end.getUTCMonth()]
      const sd = start.getUTCDate()
      const ed = end.getUTCDate()
      const sy = start.getUTCFullYear()
      const ey = end.getUTCFullYear()
      if (sy !== ey) return `${sm} ${sd}, ${sy}–${em} ${ed}, ${ey}`
      if (sm !== em) return `${sm} ${sd}–${em} ${ed}, ${ey}`
      return `${sm} ${sd}–${ed}, ${ey}`
    }
    case 'month': {
      const [, yStr, mStr] = MONTH_RE.exec(key)!
      return `${MONTH_NAMES[Number(mStr) - 1]} ${yStr}`
    }
    case 'quarter': {
      const [, yStr, qStr] = QUARTER_RE.exec(key)!
      return `Q${qStr} ${yStr}`
    }
    case 'half_year': {
      const [, yStr, hStr] = HALF_YEAR_RE.exec(key)!
      return `H${hStr} ${yStr}`
    }
    case 'year':
      return key
    case 'decade': {
      const [, startStr, endStr] = DECADE_RE.exec(key)!
      return `${startStr}–${endStr}`
    }
    case 'thirty_years': {
      const [, startStr, endStr] = THIRTY_YEAR_RE.exec(key)!
      return `${startStr}–${endStr}`
    }
    case 'life':
      return 'Life'
  }
}

/**
 * Returns the target higher-horizon period key that contains the given source period key
 * (for weeks, uses the week's Thursday per ISO-8601). Returns null if target is not strictly higher.
 */
export function getContainingPeriodKey(
  sourceHorizon: Horizon,
  sourceKey: string,
  targetHorizon: Horizon
): string | null {
  if (!isValidPeriodKey(sourceHorizon, sourceKey)) return null
  if (!canBeParentHorizon(sourceHorizon, targetHorizon)) return null
  if (targetHorizon === 'life') return 'life'

  let repDate: Date
  switch (sourceHorizon) {
    case 'week': {
      const [, yStr, wStr] = WEEK_RE.exec(sourceKey)!
      const monday = isoWeekStartUtc(Number(yStr), Number(wStr))
      // Thursday determines the owning ISO week-year & dominant month
      monday.setUTCDate(monday.getUTCDate() + 3)
      repDate = new Date(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate(), 12)
      break
    }
    case 'month': {
      const [, yStr, mStr] = MONTH_RE.exec(sourceKey)!
      repDate = new Date(Number(yStr), Number(mStr) - 1, 15, 12)
      break
    }
    case 'quarter': {
      const [, yStr, qStr] = QUARTER_RE.exec(sourceKey)!
      // Middle month of the quarter (Feb, May, Aug, Nov)
      repDate = new Date(Number(yStr), (Number(qStr) - 1) * 3 + 1, 15, 12)
      break
    }
    case 'half_year': {
      const [, yStr, hStr] = HALF_YEAR_RE.exec(sourceKey)!
      // Middle month of the half-year (Apr, Oct)
      repDate = new Date(Number(yStr), Number(hStr) === 1 ? 3 : 9, 1, 12)
      break
    }
    case 'year': {
      repDate = new Date(Number(sourceKey), 6, 1, 12)
      break
    }
    case 'decade': {
      const [, startStr] = DECADE_RE.exec(sourceKey)!
      repDate = new Date(Number(startStr), 0, 1, 12)
      break
    }
    case 'thirty_years': {
      const [, startStr] = THIRTY_YEAR_RE.exec(sourceKey)!
      repDate = new Date(Number(startStr), 0, 1, 12)
      break
    }
    case 'life':
      return null
  }

  return currentPeriodKey(targetHorizon, repDate)
}
