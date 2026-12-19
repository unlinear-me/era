import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getAwayStart,
  getPromptInactivity
} from '../../src/renderer/src/components/prompt/inactivity'
import {
  cancelStart,
  requestContinueAfter,
  requestStart,
  takeContinueRequest,
  takeStartRequests
} from '../../src/renderer/src/context/startRequests'
import {
  calculateStreakStats,
  formatDeadlineBadge,
  formatMinutes,
  formatOverdueBadge,
  formatTime12h,
  isDeadlineOverdue,
  isScheduledLater
} from '../../src/renderer/src/lib/utils'
import {
  checkShortcutConflict,
  DEFAULT_SHORTCUTS,
  formatAcceleratorForDisplay,
  keyboardEventToAccelerator
} from '@shared/shortcuts'
import { calculateTaskbarProgress, formatTaskbarTitle, formatTrayTooltip } from '@shared/taskbar'
import { makeSession } from '../support/factories'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-03-10T14:00:00'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('deadlines', () => {
  it('a date is overdue from the next day, a time from that minute', () => {
    expect(isDeadlineOverdue('2026-03-10')).toBe(false)
    expect(isDeadlineOverdue('2026-03-09')).toBe(true)
    expect(isDeadlineOverdue('2026-03-10T13:59:00')).toBe(true)
    expect(isDeadlineOverdue('2026-03-10T14:01:00')).toBe(false)
    expect(isDeadlineOverdue('2026-03-09', true)).toBe(false)
  })

  it('are named relative to today, also across the clock change', () => {
    expect(formatDeadlineBadge('2026-03-10')).toBe('Today')
    expect(formatDeadlineBadge('2026-03-11T17:30:00')).toBe('Tomorrow, 5:30 PM')
    expect(formatOverdueBadge('2026-03-09')).toBe('Overdue since yesterday')
    vi.setSystemTime(new Date('2026-03-07T23:00:00'))
    expect(formatDeadlineBadge('2026-03-08')).toBe('Tomorrow')
    vi.setSystemTime(new Date('2026-03-09T01:00:00'))
    expect(formatDeadlineBadge('2026-03-08')).toBe('Yesterday')
  })

  it('only planned tasks can be scheduled for later', () => {
    const deadline = '2026-03-11'
    expect(isScheduledLater({ status: 'planned', deadline }, '2026-03-10')).toBe(true)
    expect(isScheduledLater({ status: 'in_progress', deadline }, '2026-03-10')).toBe(false)
    expect(isScheduledLater({ status: 'planned', deadline }, '2026-03-11')).toBe(false)
  })
})

describe('streaks', () => {
  const days = (...dates: string[]): Record<string, { focusMinutes: number }> =>
    Object.fromEntries(dates.map((d) => [d, { focusMinutes: 60 }]))

  it('today does not break a streak until it is over', () => {
    const data = days('2026-03-07', '2026-03-08', '2026-03-09')
    expect(calculateStreakStats(data, '2026-03-10', 25).currentStreak).toBe(3)
    expect(calculateStreakStats(data, '2026-03-11', 25).currentStreak).toBe(0)
  })

  it('days under the minimum do not count', () => {
    const data = { ...days('2026-03-08', '2026-03-10'), '2026-03-09': { focusMinutes: 24 } }
    expect(calculateStreakStats(data, '2026-03-10', 25)).toEqual({
      activeDays: 2,
      currentStreak: 1,
      longestStreak: 1
    })
  })

  it('runs across months and years', () => {
    const data = days('2025-12-30', '2025-12-31', '2026-01-01')
    expect(calculateStreakStats(data, '2026-01-01', 25).longestStreak).toBe(3)
  })
})

describe('taskbar and tray', () => {
  it.each([
    ['running', {}, 'normal', 0.5],
    ['paused', { isPaused: true }, 'paused', 0.5],
    ['a break', { isBreak: true }, 'error', 0.5],
    ['overtime', { isOvertime: true, secondsRemaining: -30 }, 'error', 1],
    ['none', { isActive: false }, 'none', -1]
  ])('progress of %s', (_, overrides, mode, progress) => {
    const session = makeSession({ totalSeconds: 600, secondsRemaining: 300, ...overrides })
    expect(calculateTaskbarProgress(session)).toEqual({ mode, progress })
  })

  it('names the task and the time left, or over', () => {
    const session = makeSession({ goalTitle: 'Report', secondsRemaining: 3725 })
    expect(formatTaskbarTitle(session)).toBe('1:02:05 - Report | era')
    expect(formatTrayTooltip({ ...session, isOvertime: true, secondsRemaining: -65 })).toBe(
      'Focus Overtime: +01:05 - Report'
    )
    expect(formatTrayTooltip(makeSession({ isActive: false }), 'Next check-in 3 PM')).toBe(
      'era - Next check-in 3 PM'
    )
  })
})

describe('shortcuts', () => {
  const press = (key: string, mods: Partial<KeyboardEvent> = {}): string | null =>
    keyboardEventToAccelerator({ key, ...mods } as KeyboardEvent)

  it('are recorded once a key besides the modifiers is pressed', () => {
    expect(press('Control', { ctrlKey: true })).toBeNull()
    expect(press('l', { ctrlKey: true, shiftKey: true })).toBe('CommandOrControl+Shift+L')
    expect(press(' ', { ctrlKey: true, altKey: true })).toBe('CommandOrControl+Alt+Space')
  })

  it('cannot take a key away from every other app', () => {
    expect(press('a')).toBeNull()
    expect(press('A', { shiftKey: true })).toBeNull()
    expect(press('Enter')).toBeNull()
    expect(press('F9')).toBe('F9')
  })

  it('use the names Electron knows the keys by', () => {
    expect(press('ArrowUp', { ctrlKey: true })).toBe('CommandOrControl+Up')
    expect(press('+', { ctrlKey: true, shiftKey: true })).toBe('CommandOrControl+Shift+Plus')
    expect(press('Dead', { ctrlKey: true })).toBeNull()
  })

  it('conflict with another one, not with themselves or a disabled one', () => {
    const taken = DEFAULT_SHORTCUTS['global-log']
    const check = (id: string, all = {}): boolean =>
      checkShortcutConflict(taken.toLowerCase(), id, all, false).hasConflict
    expect(check('global-front')).toBe(true)
    expect(check('global-log')).toBe(false)
    expect(check('global-front', { 'global-log': 'none' })).toBe(false)
  })

  it('conflict with the keys era uses itself', () => {
    expect(checkShortcutConflict('CommandOrControl+N', 'global-log', {}, false)).toMatchObject({
      hasConflict: true,
      conflictingLabel: 'Quick Add Task'
    })
  })

  it('are shown as keys', () => {
    expect(formatAcceleratorForDisplay('CommandOrControl+Shift+l')).toEqual(['Ctrl', 'Shift', 'L'])
    expect(formatAcceleratorForDisplay('none')).toEqual(['Disabled'])
  })
})

describe('starting the timer from the board', () => {
  it('a request waits for its task and counts once', () => {
    requestStart('a')
    expect(takeStartRequests(['b'])).toEqual(new Set())
    expect(takeStartRequests(['a', 'b'])).toEqual(new Set(['a']))
    expect(takeStartRequests(['a'])).toEqual(new Set())
    requestStart('a')
    cancelStart('a')
    expect(takeStartRequests(['a'])).toEqual(new Set())
  })

  it('the next task starts only after the finished one left the column', () => {
    requestContinueAfter('a')
    expect(takeContinueRequest(['a', 'b'])).toBeNull()
    expect(takeContinueRequest(['b'])).toBe('a')
    expect(takeContinueRequest(['b'])).toBeNull()
  })
})

it('an unanswered check-in alerts after 3 minutes and ends after 5, if it is visible', () => {
  const state = (seconds: number): string => getPromptInactivity(1, 1 + seconds * 1000).state
  expect([179, 180, 299, 300].map(state)).toEqual(['idle', 'alert', 'alert', 'timeout'])
  expect(getPromptInactivity(0, Date.now()).state).toBe('idle')
})

it('an unanswered prompt starts a break only once the whole computer is idle', () => {
  const shown = Date.parse('2026-03-10T09:00:00')
  const now = shown + 10 * 60_000
  // Working in another app: the prompt is ignored, the user is not away
  expect(getAwayStart(shown, now, 30)).toBeNull()
  // Left four minutes after the prompt appeared: the break starts then, not when it appeared
  expect(getAwayStart(shown, now, 6 * 60)).toBe(now - 6 * 60_000)
  // Idle since before the prompt: the break starts no earlier than the prompt
  expect(getAwayStart(shown, now, 60 * 60)).toBe(shown)
})

it('formats durations and times', () => {
  expect([0, 59, 60, 125].map(formatMinutes)).toEqual(['0m', '59m', '1h', '2h 5m'])
  expect(['00:05', '12:00', '23:59'].map(formatTime12h)).toEqual([
    '12:05 AM',
    '12:00 PM',
    '11:59 PM'
  ])
})
