export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseLocalDate(dateStr?: string): Date {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    const fallback = new Date()
    fallback.setHours(12, 0, 0, 0)
    return fallback
  }
  const [year, month, day] = dateStr.trim().split('-').map(Number)
  const d = new Date(year, month - 1, day, 12, 0, 0, 0)
  if (
    isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    const fallback = new Date()
    fallback.setHours(12, 0, 0, 0)
    return fallback
  }
  return d
}

export function shiftDate(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr)
  d.setDate(d.getDate() + days)
  return localDateStr(d)
}
