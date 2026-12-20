import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { SessionService } from '../../src/main/services/SessionService'
import { SettingsRepository } from '../../src/main/repositories/SettingsRepository'
import type { DataManager } from '../../src/main/db/dataManager'
import { openData } from '../support/device'
import { wasAsleep } from '../../src/main/platform/sleepWitness'
import { getPauseClockStart } from '@shared/sessionWork'
import { HOUR, MIN, at, makeSession } from '../support/factories'

// Every long gap is sleep unless a test has the witness see a busy main process instead
vi.mock('../../src/main/platform/sleepWitness', () => ({ wasAsleep: vi.fn(() => true) }))

const start = at('2026-03-10T09:00:00')

beforeEach(() => {
  vi.useFakeTimers({ now: start })
})
afterEach(() => {
  vi.useRealTimers()
})

function open(data: DataManager, onBreakEnded?: (s: number, e: number) => void): SessionService {
  const service = new SessionService({ settingsRepo: data.settingsRepo, onBreakEnded })
  onTestFinished(() => service.destroy())
  return service
}

/** What the app does when it quits, then time passes, then it is opened again. */
function restart(data: DataManager, service: SessionService, closedMs: number): SessionService {
  data.settingsRepo.setActiveSession(service.getState(), true)
  service.destroy()
  vi.setSystemTime(Date.now() + closedMs)
  return open(data)
}

describe('a running session', () => {
  it('counts down in real time and goes into overtime at zero', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(20 * MIN)
    expect(service.getState().secondsRemaining).toBe(25 * 60)
    vi.advanceTimersByTime(26 * MIN)
    expect(service.getState()).toMatchObject({ secondsRemaining: -60, isOvertime: true })
  })

  it('stops counting while the computer sleeps', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    service.handleSuspend()
    vi.setSystemTime(Date.now() + 3 * HOUR)
    service.handleResume()
    expect(service.getState().secondsRemaining).toBe(35 * 60)
  })

  it('notices sleep even when the system does not report it', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    vi.setSystemTime(Date.now() + 3 * HOUR)
    vi.advanceTimersByTime(1000)
    expect(service.getState().secondsRemaining).toBe(35 * 60)
  })

  it('keeps counting through a main process that was only busy', () => {
    vi.mocked(wasAsleep).mockReturnValue(false)
    onTestFinished(() => void vi.mocked(wasAsleep).mockReturnValue(true))
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    // Stuck in synchronous work for half a minute, as the witness saw it
    vi.setSystemTime(Date.now() + 30_000)
    vi.advanceTimersByTime(1000)
    expect(service.getState().accumulatedPausedMs ?? 0).toBe(0)
  })

  it('leaves out a sleep when asked right after waking, before its own tick', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    vi.setSystemTime(Date.now() + 3 * HOUR)
    expect(service.getState()).toMatchObject({ secondsRemaining: 35 * 60 })
    expect(service.getState().accumulatedPausedMs).toBeGreaterThanOrEqual(3 * HOUR)
  })

  it('leaves out a sleep when asked after a suspend with no resume event yet', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    service.handleSuspend()
    vi.setSystemTime(Date.now() + 3 * HOUR)
    expect(service.getState().accumulatedPausedMs).toBeGreaterThanOrEqual(3 * HOUR)
    service.handleResume()
    expect(service.getState().secondsRemaining).toBe(35 * 60)
  })

  it('counts a sleep even when the window pauses right after waking', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    vi.setSystemTime(Date.now() + 3 * HOUR)
    service.updateTimer(makeSession({ secondsRemaining: 35 * 60 }))
    expect(service.getState().accumulatedPausedMs).toBeGreaterThanOrEqual(3 * HOUR)
    expect(service.getState().secondsRemaining).toBe(35 * 60)
  })

  // The audit's race: a sleep longer than the time left, then the window, still on its old pause
  // total, runs the timer out and reports the session paused at zero
  it.each([
    ['with a suspend event', true],
    ['on Modern Standby, with no suspend event', false]
  ])('a sleep longer than the time left is not taken for work (%s)', (_, announced) => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(40 * MIN)
    if (announced) service.handleSuspend()
    vi.setSystemTime(Date.now() + 2 * HOUR)
    service.updateTimer(
      makeSession({ isPaused: true, pauseStartEpoch: Date.now(), secondsRemaining: 0 })
    )
    expect(service.getState().accumulatedPausedMs).toBeGreaterThanOrEqual(2 * HOUR)
    expect(service.getState()).toMatchObject({ secondsRemaining: 5 * 60, isOvertime: false })
  })

  it('does not give sleep back when the window reports an older pause total', () => {
    const service = open(openData())
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    service.handleSuspend()
    vi.setSystemTime(Date.now() + HOUR)
    service.handleResume()
    service.updateTimer(makeSession({ accumulatedPausedMs: 0, secondsRemaining: 35 * 60 }))
    expect(service.getState().secondsRemaining).toBe(35 * 60)
  })
})

it('a late report from the window cannot revive a session that was stopped', () => {
  const data = openData()
  const service = open(data)
  service.updateTimer(makeSession({ revision: 5 }))
  service.stop()
  service.updateTimer(makeSession({ revision: 5 }))
  expect(service.getState().isActive).toBe(false)
  expect(data.settingsRepo.getActiveSession()).toBeNull()

  service.updateTimer(makeSession({ revision: 6 }))
  expect(service.getState().isActive).toBe(true)
})

describe('reopening the app', () => {
  it('a quick restart carries on without counting the time it was closed', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer(makeSession({ goalId: 'g1', sessionNote: 'draft' }))
    vi.advanceTimersByTime(10 * MIN)
    expect(restart(data, service, 4 * MIN).getState()).toMatchObject({
      isActive: true,
      isPaused: false,
      secondsRemaining: 35 * 60,
      goalId: 'g1',
      sessionNote: 'draft'
    })
  })

  it('after a longer absence the session is paused from when the app closed', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    const reopened = restart(data, service, 8 * HOUR)
    expect(reopened.getState()).toMatchObject({
      isPaused: true,
      secondsRemaining: 35 * 60,
      pauseStartEpoch: start + 10 * MIN
    })
    vi.advanceTimersByTime(5 * MIN)
    expect(reopened.getState().secondsRemaining).toBe(35 * 60)
  })

  it('the pause clock leaves out the time the app was closed', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)

    // Closed while running: the pause shows as beginning now
    const reopened = restart(data, service, 15 * HOUR)
    expect(getPauseClockStart(reopened.getState())).toBe(Date.now())

    // Closed again during that pause: only the time it was open counts
    vi.advanceTimersByTime(3 * MIN)
    const again = restart(data, reopened, 2 * HOUR)
    expect(getPauseClockStart(again.getState())).toBe(Date.now() - 3 * MIN)

    // The window reports the same pause without knowing about it
    const reported = { ...again.getState(), pauseClosedMs: undefined }
    again.updateTimer(reported)
    expect(getPauseClockStart(again.getState())).toBe(Date.now() - 3 * MIN)

    // A new pause starts from scratch
    again.updateTimer({ ...reported, pauseStartEpoch: Date.now() })
    expect(getPauseClockStart(again.getState())).toBe(Date.now())
  })

  it('a restored session that is ended does not come back', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer(makeSession({ isPaused: true, pauseStartEpoch: start }))
    service.destroy()

    // Settings are read by a new process, which has not saved a session itself
    const settingsRepo = new SettingsRepository(data.getDb())
    const reopened = new SessionService({ settingsRepo })
    onTestFinished(() => reopened.destroy())
    expect(reopened.getState().isActive).toBe(true)
    reopened.updateTimer(makeSession({ isActive: false }))
    expect(settingsRepo.getActiveSession()).toBeNull()
  })

  it('a break that was running ends when the app was last open', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer(
      makeSession({ isBreak: true, isAfk: true, afkBreakStartEpoch: start, totalSeconds: 0 })
    )
    vi.advanceTimersByTime(15 * MIN)
    data.settingsRepo.setActiveSession(service.getState(), true)
    service.destroy()
    vi.setSystemTime(Date.now() + 12 * HOUR)

    const onBreakEnded = vi.fn()
    expect(open(data, onBreakEnded).getState().isActive).toBe(false)
    expect(onBreakEnded).toHaveBeenCalledExactlyOnceWith(start, start + 15 * MIN)
    expect(data.settingsRepo.getActiveSession()).toBeNull()
  })

  it('time with no task in progress is kept when the app crashes', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer({ ...makeSession(), isActive: false, emptyInProgressStartEpoch: start })
    vi.advanceTimersByTime(20 * MIN)
    service.destroy() // a crash: nothing is logged on the way out
    vi.setSystemTime(Date.now() + 5 * HOUR)

    const onBreakEnded = vi.fn()
    open(data, onBreakEnded)
    expect(onBreakEnded).toHaveBeenCalledExactlyOnceWith(start, start + 20 * MIN)
    expect(data.settingsRepo.getIdleSince()).toBeNull()
  })

  it('time with no task that was logged at a clean quit is not logged again', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer({ ...makeSession(), isActive: false, emptyInProgressStartEpoch: start })
    vi.advanceTimersByTime(20 * MIN)
    service.endIdle()
    // The window still reports while it closes
    service.updateTimer({ ...makeSession(), isActive: false, emptyInProgressStartEpoch: start })
    service.destroy()

    const onBreakEnded = vi.fn()
    open(data, onBreakEnded)
    expect(onBreakEnded).not.toHaveBeenCalled()
  })

  it('time with no task from before deleting all data is not logged into the new data', async () => {
    const data = openData()
    const service = open(data)
    service.updateTimer({ ...makeSession(), isActive: false, emptyInProgressStartEpoch: start })
    vi.advanceTimersByTime(20 * MIN)
    await data.deleteAllData()
    const wipedAt = Date.now()
    expect(service.restartIdle()).toBe(true)
    expect(service.getState().emptyInProgressStartEpoch).toBe(wipedAt)
    vi.advanceTimersByTime(10 * MIN)
    service.destroy() // a crash

    const onBreakEnded = vi.fn()
    open(data, onBreakEnded)
    expect(onBreakEnded).toHaveBeenCalledExactlyOnceWith(wipedAt, expect.any(Number))
  })

  it('starting a task ends the stored time with no task', () => {
    const data = openData()
    const service = open(data)
    service.updateTimer({ ...makeSession(), isActive: false, emptyInProgressStartEpoch: start })
    service.updateTimer(makeSession())
    expect(data.settingsRepo.getIdleSince()).toBeNull()
  })
})
