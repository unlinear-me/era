export const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false
  const [year, month, day] = date.split('-').map(Number)
  const d = new Date(year, month - 1, day, 12, 0, 0, 0)
  return (
    !isNaN(d.getTime()) &&
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  )
}

export function assertValidDate(date: string, label = 'date'): void {
  if (!DATE_RE.test(date)) {
    throw new Error(`Invalid ${label}: "${date}" — expected YYYY-MM-DD`)
  }
}

export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function todayNoon(): Date {
  const fallback = new Date()
  fallback.setHours(12, 0, 0, 0)
  return fallback
}

export function parseLocalDate(dateStr?: string): Date {
  if (!dateStr || !DATE_RE.test(dateStr.trim())) {
    return todayNoon()
  }
  const [year, month, day] = dateStr.trim().split('-').map(Number)
  const d = new Date(year, month - 1, day, 12, 0, 0, 0)
  if (
    isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return todayNoon()
  }
  return d
}

export function shiftDate(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr)
  d.setDate(d.getDate() + days)
  return localDateStr(d)
}
