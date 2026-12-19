import { randomUUID } from 'crypto'
import type { LogEntry } from '@shared/types/log'
import type { SessionTimerPayload } from '@shared/types/session'
import type { Task } from '@shared/types/task'

export const MIN = 60_000
export const HOUR = 60 * MIN
export const DAY = 24 * HOUR

/** Local wall-clock time, so tests read like the user's day. */
export const at = (local: string): number => new Date(local).getTime()
export const iso = (local: string): string => new Date(local).toISOString()

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: randomUUID(),
    date: '2026-03-10',
    title: 'Write report',
    status: 'planned',
    createdAt: iso('2026-03-10T08:00:00'),
    updatedAt: iso('2026-03-10T08:00:00'),
    ...overrides
  }
}

/** A focus log between two local times; all minutes count unless overridden. */
export function makeLog(start: string, end: string, overrides: Partial<LogEntry> = {}): LogEntry {
  const minutes = Math.round((at(end) - at(start)) / MIN)
  return {
    id: randomUUID(),
    timestamp: iso(end),
    startedAt: iso(start),
    endedAt: iso(end),
    text: 'Write report',
    activityType: 'productive',
    durationMinutes: minutes,
    productiveMinutes: minutes,
    ...overrides
  }
}

export function makeBreak(start: string, end: string, overrides: Partial<LogEntry> = {}): LogEntry {
  return makeLog(start, end, {
    text: 'Break',
    activityType: 'break',
    productiveMinutes: 0,
    ...overrides
  })
}

export function makeSession(overrides: Partial<SessionTimerPayload> = {}): SessionTimerPayload {
  return {
    isActive: true,
    isPaused: false,
    isBreak: false,
    isOvertime: false,
    totalSeconds: 45 * 60,
    secondsRemaining: 45 * 60,
    startedAt: iso('2026-03-10T09:00:00'),
    ...overrides
  }
}
