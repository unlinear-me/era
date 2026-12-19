import { localDateStr } from '@shared/date'

interface DateInputResult {
  date: string // YYYY-MM-DD
  time: string | null // HH:mm
  /**
   * For an hour typed without am/pm ("at 7"): the other half of the day, offered next to `time`
   * so the user can pick it. Left out when that time has already passed today.
   */
  altTime?: string
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december'
]

/** Index of the name that starts with the given word, so "sat", "satur" and "saturday" all match. */
function matchName(names: string[], word: string): number {
  return word.length >= 3 ? names.findIndex((n) => n.startsWith(word)) : -1
}

const addDays = (d: Date, n: number): Date =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** A real calendar date, or null for something like 31 February. */
function makeDate(year: number, month: number, day: number): Date | null {
  const d = new Date(year, month, day)
  return d.getMonth() === month && d.getDate() === day ? d : null
}

function addMonths(d: Date, n: number): Date {
  const lastDay = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), lastDay))
}

/** The coming occurrence of a weekday; today does not count. */
export function nextWeekday(from: Date, weekday: number): Date {
  return addDays(from, (weekday - from.getDay() + 7) % 7 || 7)
}

function isDayFirst(): boolean {
  const parts = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'numeric' })
    .formatToParts(new Date(2000, 0, 2))
    .map((p) => p.type)
  return parts.indexOf('day') < parts.indexOf('month')
}

const toTime = (h: number, m: number): string | null =>
  h >= 0 && h < 24 && m >= 0 && m < 60
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    : null

/** Reads "5pm", "17:00", "1730" or "noon". A bare small hour such as "5" is in the afternoon. */
export function parseTimeInput(text: string): string | null {
  const t = text.trim().toLowerCase()
  if (t === 'noon') return '12:00'
  if (t === 'midnight') return '00:00'
  const m = t.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am?|pm?)?$/)
  if (!m) return null
  let hour = Number(m[1])
  if (m[3]) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (m[3].startsWith('p') ? 12 : 0)
  } else if (/^[1-6]$/.test(m[1])) {
    hour += 12
  }
  return toTime(hour, Number(m[2] ?? 0))
}

function parseDatePhrase(text: string, today: Date, dayFirst: boolean): Date | null {
  const t = text.replace(/,/g, ' ').replace(/\s+/g, ' ').trim()

  if (/^(tod|today)$/.test(t)) return today
  if (/^(tom|tmr|tmrw|tomorrow)$/.test(t)) return addDays(today, 1)
  // On the weekend itself, today: the weekend has started
  if (/^(this )?weekend$/.test(t)) {
    return today.getDay() === 6 || today.getDay() === 0 ? today : nextWeekday(today, 6)
  }
  if (t === 'next week') return nextWeekday(today, 1)
  if (t === 'next month') return new Date(today.getFullYear(), today.getMonth() + 1, 1)
  if (/^(eom|end of month)$/.test(t)) return new Date(today.getFullYear(), today.getMonth() + 1, 0)

  let m = t.match(/^(?:in )?(\d{1,3}) ?(d|days?|w|wks?|weeks?|months?)$/)
  if (m) {
    const n = Number(m[1])
    if (m[2].startsWith('mo')) return addMonths(today, n)
    return addDays(today, m[2].startsWith('w') ? n * 7 : n)
  }

  m = t.match(/^(next |this )?([a-z]+)$/)
  if (m) {
    const weekday = matchName(WEEKDAYS, m[2])
    if (weekday >= 0) {
      // Today's own name means a week from now: "today" already names today
      const coming = nextWeekday(today, weekday)
      if (m[1] !== 'next ') return coming
      // "next fri" means the Friday of next week, not the one a few days away
      const nextMonday = nextWeekday(today, 1)
      return coming < nextMonday ? addDays(coming, 7) : coming
    }
  }

  m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]))

  const upcoming = (month: number, day: number, yearText?: string): Date | null => {
    if (yearText) {
      const y = Number(yearText)
      return makeDate(y < 100 ? 2000 + y : y, month, day)
    }
    const thisYear = makeDate(today.getFullYear(), month, day)
    return thisYear && thisYear >= today ? thisYear : makeDate(today.getFullYear() + 1, month, day)
  }

  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$/)
  if (m && matchName(MONTHS, m[2]) >= 0)
    return upcoming(matchName(MONTHS, m[2]), Number(m[1]), m[3])
  m = t.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/)
  if (m && matchName(MONTHS, m[1]) >= 0)
    return upcoming(matchName(MONTHS, m[1]), Number(m[2]), m[3])

  m = t.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?$/)
  if (m) {
    const [day, month] = dayFirst ? [m[1], m[2]] : [m[2], m[1]]
    return upcoming(Number(month) - 1, Number(day), m[3])
  }

  // A bare day of the month: the next time that day comes around
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?$/)
  if (m) {
    const day = Number(m[1])
    for (let i = 0; i < 3; i++) {
      // Through the first of the month, so a month past December rolls into the next year
      const month = new Date(today.getFullYear(), today.getMonth() + i, 1)
      const d = makeDate(month.getFullYear(), month.getMonth(), day)
      if (d && d >= today) return d
    }
  }
  return null
}

/**
 * Reads a date typed in plain words, with an optional time: "tomorrow", "fri 5pm", "12 dec at 9:30",
 * "in 3 days". A time alone keeps the date already chosen, otherwise it means its next occurrence.
 */
export function parseDateInput(
  text: string,
  options: { now?: Date; currentDate?: string | null; dayFirst?: boolean } = {}
): DateInputResult | null {
  const now = options.now ?? new Date()
  const dayFirst = options.dayFirst ?? isDayFirst()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let rest = text.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!rest) return null

  if (rest === 'tonight') return { date: localDateStr(today), time: '20:00' }

  let time: string | null = null
  // Set for a time such as "at 7" that names neither morning nor afternoon
  let nextToday: string | null = null
  let isBareHour = false
  // A bare number is a day of the month, so a time needs am/pm, a colon, "at", or a name
  const timeMatch = rest.match(
    /(?:^|\s)(?:(?:at |@ ?)(\d{1,2}(?::\d{2})?(?: ?[ap]m?)?|noon|midnight)|(\d{1,2}(?::\d{2})? ?[ap]m?|\d{1,2}:\d{2}|noon|midnight))$/
  )
  if (timeMatch) {
    const timeText = timeMatch[1] ?? timeMatch[2]
    time = parseTimeInput(timeText)
    if (!time) return null
    nextToday = nextOccurrenceToday(timeText, now)
    isBareHour = BARE_HOUR_REGEX.test(timeText.trim())
    rest = rest.slice(0, timeMatch.index).trim()
  }

  const todayStr = localDateStr(today)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const withAlt = (result: DateInputResult): DateInputResult => {
    if (!isBareHour || !result.time) return result
    const [h, min] = result.time.split(':').map(Number)
    const alt = (h + 12) % 24
    if (result.date === todayStr && alt * 60 + min <= nowMin) return result
    const altTime = toTime(alt, min)
    return altTime ? { ...result, altTime } : result
  }

  if (!rest) {
    if (options.currentDate && options.currentDate !== todayStr) {
      return withAlt({ date: options.currentDate, time })
    }
    if (nextToday) return withAlt({ date: todayStr, time: nextToday })
    if (options.currentDate) return withAlt({ date: options.currentDate, time })
    const [h, min] = (time as string).split(':').map(Number)
    const passed = h * 60 + min <= nowMin
    return withAlt({ date: localDateStr(passed ? addDays(today, 1) : today), time })
  }

  const date = parseDatePhrase(rest, today, dayFirst)
  if (!date) return null
  const dateStr = localDateStr(date)
  return withAlt({ date: dateStr, time: dateStr === todayStr && nextToday ? nextToday : time })
}

/** An hour from 1 to 12 with no am/pm, which could mean morning or evening. */
const BARE_HOUR_REGEX = /^([1-9]|1[0-2])(?::([0-5]\d))?$/

/**
 * For an hour typed without am/pm ("7", "6:30") on today's date: the next time the clock shows it,
 * morning or evening. Null when it is not such an hour, or both have passed. On other days the
 * working-hours reading of `parseTimeInput` applies.
 */
function nextOccurrenceToday(timeText: string, now: Date): string | null {
  const m = timeText.trim().match(BARE_HOUR_REGEX)
  if (!m) return null
  const hour = Number(m[1]) % 12
  const minute = Number(m[2] ?? 0)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  for (const h of [hour, hour + 12]) {
    if (h * 60 + minute > nowMin) return toTime(h, minute)
  }
  return null
}
