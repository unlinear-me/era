import { describe, expect, it } from 'vitest'
import type { SessionTimerPayload } from '@shared/types/session'
import { isFinishedSession } from '../../src/renderer/src/components/prompt/finishLine'

function session(overrides: Partial<SessionTimerPayload> = {}): SessionTimerPayload {
  return {
    isActive: true,
    isPaused: true,
    isBreak: false,
    isOvertime: false,
    secondsRemaining: 0,
    totalSeconds: 45 * 60,
    ...overrides
  }
}

describe('a finished session', () => {
  it('is one whose timer ran out and waits for its check-in', () => {
    expect(isFinishedSession(session())).toBe(true)
    expect(isFinishedSession(session({ secondsRemaining: 30 }))).toBe(false)
    expect(isFinishedSession(session({ isPaused: false }))).toBe(false)
    expect(isFinishedSession(session({ isBreak: true }))).toBe(false)
    expect(isFinishedSession(null)).toBe(false)
  })
})
