import { localDateStr } from '@shared/date'
import { type LogEntry } from '@shared/types/log'

/** Pauses longer than this are breaks: recorded with their real times and drawn on the timeline. */
export const MIN_BREAK_MS = 60_000

/** Longer absences are time away from the day's work, such as sleep, and are not recorded. */
export const OFF_TIME_MS = 4 * 60 * 60_000

function createBreakEntry(startMs: number, endMs: number): LogEntry {
  const endIso = new Date(endMs).toISOString()
  return {
    id: crypto.randomUUID(),
    timestamp: endIso,
    startedAt: new Date(startMs).toISOString(),
    endedAt: endIso,
    text: 'Break',
    activityType: 'break',
    durationMinutes: Math.max(1, Math.round((endMs - startMs) / 60_000)),
    productiveMinutes: 0
  }
}

/** The entries that record a break, one per day it touches. Empty when it is not recorded. */
export function splitBreak(startMs: number, endMs: number): { date: string; entry: LogEntry }[] {
  const durationMs = endMs - startMs
  if (!(durationMs > MIN_BREAK_MS) || durationMs > OFF_TIME_MS) return []
  const parts: { date: string; entry: LogEntry }[] = []
  for (let from = startMs; from < endMs;) {
    const to = Math.min(endMs, new Date(from).setHours(24, 0, 0, 0))
    parts.push({ date: localDateStr(new Date(from)), entry: createBreakEntry(from, to) })
    from = to
  }
  return parts
}

/** Caps a focus log's productive time at its clock span minus the recorded breaks inside it. */
export function capProductiveMinutes(entry: LogEntry, logs: LogEntry[]): LogEntry {
  if (entry.activityType !== 'productive' || typeof entry.productiveMinutes !== 'number') {
    return entry
  }
  const start = Date.parse(entry.startedAt ?? '')
  const end = Date.parse(entry.endedAt ?? '')
  if (!(end > start)) return entry

  const breaks = logs
    .filter((l) => l.activityType === 'break')
    .map((l) => ({
      from: Math.max(start, Date.parse(l.startedAt ?? '')),
      to: Math.min(end, Date.parse(l.endedAt ?? ''))
    }))
    .filter((b) => b.to > b.from)
    .sort((a, b) => a.from - b.from)
  if (breaks.length === 0) return entry

  let breakMs = 0
  let cursor = start
  for (const { from, to } of breaks) {
    breakMs += Math.max(0, to - Math.max(from, cursor))
    cursor = Math.max(cursor, to)
  }
  const available = Math.max(0, Math.round((end - start - breakMs) / 60_000))
  return {
    ...entry,
    productiveMinutes: Math.min(entry.productiveMinutes, available),
    durationMinutes:
      entry.durationMinutes && Math.min(entry.durationMinutes, Math.max(1, available))
  }
}
