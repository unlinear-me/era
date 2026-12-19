import { describe, expect, it } from 'vitest'
import {
  assertSenderIsAppWindow,
  assertSenderIsMainWindow,
  isValidDateString,
  isValidSessionTimerPayload
} from '../../src/main/platform/ipcSecurity'
import { sanitizeSettings } from '../../src/main/platform/settingsSanitizer'
import type { AppSettings } from '@shared/types/settings'
import { makeSession } from '../support/factories'

type Event = Parameters<typeof assertSenderIsMainWindow>[0]
type GetWindow = Parameters<typeof assertSenderIsMainWindow>[1]
const win = (id: number, destroyed = false): GetWindow =>
  (() => ({ isDestroyed: () => destroyed, webContents: { id } })) as unknown as GetWindow
const from = (id: number, parent: unknown = null): Event =>
  ({ sender: { id }, senderFrame: { parent } }) as unknown as Event

describe('who may send a request', () => {
  it('only a window with the required role', () => {
    expect(() => assertSenderIsMainWindow(from(1), win(1))).not.toThrow()
    expect(() => assertSenderIsMainWindow(from(2), win(1))).toThrow('Unauthorized')
    expect(() => assertSenderIsAppWindow(from(3), win(1), win(2), win(3))).not.toThrow()
    expect(() => assertSenderIsAppWindow(from(4), win(1), win(2), win(3))).toThrow('Unauthorized')
  })

  it('not a frame inside the window, nor a window that is gone', () => {
    expect(() => assertSenderIsMainWindow(from(1, {}), win(1))).toThrow('non-main frame')
    expect(() => assertSenderIsMainWindow(from(1), win(1, true))).toThrow('Unauthorized')
    expect(() => assertSenderIsMainWindow(from(1), () => null)).toThrow('Unauthorized')
  })
})

describe('session payloads', () => {
  it('accepts a normal one', () => {
    expect(isValidSessionTimerPayload(makeSession())).toBe(true)
  })

  it.each([
    ['not an object', null],
    ['a missing flag', { ...makeSession(), isPaused: undefined }],
    ['an infinite time', makeSession({ secondsRemaining: Infinity })],
    ['an unsafe revision', makeSession({ revision: 2 ** 60 })],
    ['a huge note', makeSession({ sessionNote: 'x'.repeat(10_001) })]
  ])('rejects %s', (_, payload) => {
    expect(isValidSessionTimerPayload(payload)).toBe(false)
  })
})

it('rejects dates that do not exist', () => {
  expect(isValidDateString('2026-02-28')).toBe(true)
  expect(isValidDateString('2026-02-30')).toBe(false)
  expect(isValidDateString("2026-01-01' OR 1=1")).toBe(false)
})

it('settings from outside are limited to known keys and sane values', () => {
  const untrusted = {
    sessionDurationMinutes: -5,
    customShortcuts: { log: ' Ctrl+L ', bad: 4 },
    unknownKey: true
  }
  expect(sanitizeSettings(untrusted as unknown as Partial<AppSettings>)).toEqual({
    sessionDurationMinutes: 45,
    customShortcuts: { log: 'Ctrl+L' }
  })
})

it('settings from another device keep only values of the right kind', () => {
  const untrusted = {
    theme: 'neon',
    sortOption: 'random',
    dailyFocusTargetMinutes: '480',
    collapsedColumns: { done: true, planned: 'yes' },
    groupColors: { work: 'blue', home: 'javascript:alert(1)' },
    groupByTag: 'true'
  }
  expect(sanitizeSettings(untrusted as unknown as Partial<AppSettings>)).toEqual({
    collapsedColumns: { done: true },
    groupColors: { work: 'blue' }
  })
})
