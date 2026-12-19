import { describe, expect, it } from 'vitest'
import {
  getCheckInStart,
  getFinishedSessionWork,
  getPausedSessionWork,
  getRunningSessionWork,
  roundWorkedMinutes
} from '@shared/sessionWork'
import type { ReminderStatus } from '@shared/types/session'
import { MIN, at, makeSession } from '../support/factories'

const start = at('2026-03-10T09:00:00')

describe('work credited when a check-in is answered', () => {
  it('a paused session ends at its pause', () => {
    const session = makeSession({
      isPaused: true,
      secondsRemaining: 25 * 60,
      pauseStartEpoch: start + 20 * MIN
    })
    expect(getPausedSessionWork(session)).toEqual({
      startMs: start,
      endMs: start + 20 * MIN,
      workMs: 20 * MIN
    })
  })

  it('a running session is credited up to the answer, not up to now', () => {
    const session = makeSession({ secondsRemaining: 15 * 60 })
    const answered = start + 28 * MIN
    expect(getRunningSessionWork(session, answered, start + 30 * MIN)).toEqual({
      startMs: start,
      endMs: answered,
      workMs: 28 * MIN
    })
  })

  describe('a finished session', () => {
    const ranOut = start + 45 * MIN
    const finished = makeSession({ isPaused: true, secondsRemaining: 0, pauseStartEpoch: ranOut })

    it('counts up to two more minutes of work', () => {
      expect(getFinishedSessionWork(finished, ranOut + 2 * MIN)?.workMs).toBe(47 * MIN)
    })

    it('counts nothing extra for a prompt left open', () => {
      expect(getFinishedSessionWork(finished, ranOut + 2 * MIN + 1)).toEqual({
        startMs: start,
        endMs: ranOut,
        workMs: 45 * MIN
      })
    })
  })

  it('time on a break is never credited as work', () => {
    for (const flags of [{ isBreak: true }, { isAfk: true }])
      for (const isPaused of [true, false])
        for (const secondsRemaining of [600, 0]) {
          const session = makeSession({
            ...flags,
            isPaused,
            secondsRemaining,
            pauseStartEpoch: start + 40 * MIN
          })
          const now = start + 41 * MIN
          expect(getPausedSessionWork(session)).toBeNull()
          expect(getRunningSessionWork(session, now, now)).toBeNull()
          expect(getFinishedSessionWork(session, now)).toBeNull()
        }
  })
})

describe('the time a check-in asks about', () => {
  const status = (snoozeCount = 0): ReminderStatus => ({
    intervalMinutes: 45,
    currentBlockStartedAt: new Date(start).toISOString(),
    nextPromptTime: new Date(start).toISOString(),
    isPendingPrompt: false,
    snoozeCount
  })

  it('starts where the block did, also after snoozing again and again', () => {
    expect(getCheckInStart(status(), start + 45 * MIN)).toBe(start)
    expect(getCheckInStart(status(4), start + 65 * MIN)).toBe(start)
    expect(getCheckInStart(status(4), start + 85 * MIN)).toBe(start)
  })

  it('is unknown when nobody was asked for far too long', () => {
    expect(getCheckInStart(status(), start + 61 * MIN)).toBeNull()
    expect(getCheckInStart(status(1), start + 8 * 60 * MIN)).toBeNull()
    expect(getCheckInStart(null, start)).toBeNull()
  })

  it('keeps the work before an absence that was recorded as a break', () => {
    // 30 min of work, 20 min asleep: the prompt comes 65 min after the block started
    const away = { ...status(), awayMs: 20 * MIN }
    expect(getCheckInStart(away, start + 65 * MIN)).toBe(start)
    expect(getCheckInStart(away, start + 81 * MIN)).toBeNull()
  })
})

describe('rounding the stretches of one session', () => {
  it('adds up to the time worked, not to each stretch rounded on its own', () => {
    // Four stretches of 1m 40s: rounded alone they log 8 minutes for 6m 40s of work
    let carry = 0
    let logged = 0
    for (let i = 0; i < 4; i++) {
      const r = roundWorkedMinutes(100, carry)
      logged += r.minutes
      carry = r.carrySec
    }
    expect(logged).toBe(7)
    expect(Math.abs(carry)).toBeLessThanOrEqual(30)
  })

  it('also makes up for minutes lost', () => {
    // 1m 20s three times: 3 minutes alone, 4 minutes for the 4 worked
    let carry = 0
    const minutes = [80, 80, 80].map((sec) => {
      const r = roundWorkedMinutes(sec, carry)
      carry = r.carrySec
      return r.minutes
    })
    expect(minutes).toEqual([1, 2, 1])
  })
})
