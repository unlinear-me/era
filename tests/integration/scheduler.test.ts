import { powerMonitor } from 'electron'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ReminderScheduler } from '../../src/main/scheduler/scheduler'
import * as prompt from '../../src/main/windows/prompt'
import { isOtherAppFullScreen } from '../../src/main/windows/fullScreenDetector'
import { showNativeNotification } from '../../src/main/platform/notifications'
import type { LogEntry } from '@shared/types/log'
import { getCheckInStart } from '@shared/sessionWork'
import { openData } from '../support/device'
import { wasAsleep } from '../../src/main/platform/sleepWitness'
import { HOUR, MIN, at, makeSession } from '../support/factories'

vi.mock('../../src/main/windows/widget', () => ({ getWidgetWindow: () => null }))
vi.mock('../../src/main/platform/sleepWitness', () => ({ wasAsleep: vi.fn(() => true) }))
vi.mock('../../src/main/windows/fullScreenDetector', () => ({
  loadFullScreenDetector: () => Promise.resolve(),
  isOtherAppFullScreen: vi.fn(() => false)
}))
vi.mock('../../src/main/platform/notifications', () => ({ showNativeNotification: vi.fn() }))
vi.mock('../../src/main/windows/prompt', () => ({
  isPromptVisible: vi.fn(() => false),
  showPromptWindow: vi.fn(),
  hidePromptWindow: vi.fn(),
  onPromptDismiss: () => () => undefined,
  setPromptSnoozeHandler: vi.fn(),
  getPromptWindow: () => null
}))

const start = at('2026-03-10T09:00:00')

beforeEach(() => {
  vi.useFakeTimers({ now: start })
  vi.mocked(prompt.showPromptWindow).mockClear()
  vi.mocked(showNativeNotification).mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

function open(): { scheduler: ReminderScheduler; breaks: { date: string; entry: LogEntry }[] } {
  const scheduler = new ReminderScheduler(openData().settingsRepo)
  onTestFinished(() => scheduler.destroy())
  const breaks: { date: string; entry: LogEntry }[] = []
  scheduler.setOnLogBreak((entry, date) => void breaks.push({ date, entry }))
  return { scheduler, breaks }
}

function sleep(ms: number): void {
  powerMonitor.emit('suspend')
  vi.setSystemTime(Date.now() + ms)
  powerMonitor.emit('resume')
}

describe('check-ins', () => {
  it('appear once per interval, also after being snoozed', () => {
    const { scheduler } = open()
    vi.advanceTimersByTime(45 * MIN)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
    scheduler.snooze(5)
    vi.advanceTimersByTime(4 * MIN)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(MIN + 15_000)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(2)
  })

  it('do not interrupt a running session', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(makeSession())
    vi.advanceTimersByTime(3 * HOUR)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
  })

  it('wait while another app is full screen', () => {
    open()
    vi.mocked(isOtherAppFullScreen).mockReturnValue(true)
    onTestFinished(() => void vi.mocked(isOtherAppFullScreen).mockReturnValue(false))
    vi.advanceTimersByTime(2 * HOUR)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
    vi.mocked(isOtherAppFullScreen).mockReturnValue(false)
    vi.advanceTimersByTime(MIN + 15_000)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
  })

  it('that are closed do not come back when the screen is unlocked', () => {
    const { scheduler } = open()
    scheduler.notifyPromptTriggered()
    scheduler.notifyPromptHidden()
    powerMonitor.emit('lock-screen')
    vi.setSystemTime(Date.now() + MIN)
    powerMonitor.emit('unlock-screen')
    vi.advanceTimersByTime(MIN)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
  })

  it('wait while the screen is locked', () => {
    open()
    vi.spyOn(powerMonitor, 'getSystemIdleState').mockReturnValue('locked')
    onTestFinished(() => void vi.mocked(powerMonitor.getSystemIdleState).mockRestore())
    powerMonitor.emit('lock-screen')
    vi.advanceTimersByTime(2 * HOUR)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
  })

  it('start again when the OS never reports the unlock', () => {
    open()
    const idle = vi.spyOn(powerMonitor, 'getSystemIdleState').mockReturnValue('locked')
    onTestFinished(() => void idle.mockRestore())
    powerMonitor.emit('lock-screen')
    sleep(HOUR)
    vi.advanceTimersByTime(MIN)
    idle.mockReturnValue('active')
    vi.advanceTimersByTime(30_000 + 30_000 + 45 * MIN)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
  })

  it('never claim time inside a focus session', () => {
    const { scheduler } = open()
    vi.setSystemTime(start + 30 * MIN)
    scheduler.updateFocusSession(makeSession({ startedAt: new Date().toISOString() }))
    vi.setSystemTime(start + 90 * MIN)
    scheduler.updateFocusSession(makeSession({ isActive: false }))
    vi.setSystemTime(start + 95 * MIN)
    const entry = scheduler.enrichLogWithCurrentBlock({ id: 'a', timestamp: '', text: 'Work' })
    expect(Date.parse(entry.startedAt!)).toBe(start + 90 * MIN)
    expect(entry.productiveMinutes).toBe(5)
  })

  it('go on over a session too short to be recorded', () => {
    const { scheduler } = open()
    vi.setSystemTime(start + 30 * MIN)
    scheduler.updateFocusSession(makeSession({ startedAt: new Date().toISOString() }))
    vi.setSystemTime(start + 30 * MIN + 20_000)
    scheduler.updateFocusSession(makeSession({ isActive: false }))
    expect(Date.parse(scheduler.getStatus().currentBlockStartedAt)).toBe(start)
  })

  it('leave out time the prompt stayed on screen', () => {
    const { scheduler } = open()
    vi.advanceTimersByTime(30 * MIN)
    scheduler.notifyPromptTriggered()
    vi.advanceTimersByTime(10 * MIN)
    const entry = scheduler.enrichLogWithCurrentBlock({ id: 'a', timestamp: '', text: 'Work' })
    expect(entry.productiveMinutes).toBe(32)
  })
})

describe('the check-in for a session that ran out', () => {
  const atZero = (): ReturnType<typeof makeSession> =>
    makeSession({ isPaused: true, secondsRemaining: 0, pauseStartEpoch: Date.now() })

  it('opens without taking focus', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(atZero())
    scheduler.promptSessionEnd()
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
    expect(prompt.showPromptWindow).toHaveBeenCalledWith()
  })

  it('waits while another app is full screen', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(atZero())
    vi.mocked(isOtherAppFullScreen).mockReturnValue(true)
    onTestFinished(() => void vi.mocked(isOtherAppFullScreen).mockReturnValue(false))
    scheduler.promptSessionEnd()
    vi.advanceTimersByTime(10 * MIN)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
    vi.mocked(isOtherAppFullScreen).mockReturnValue(false)
    vi.advanceTimersByTime(15_000)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
  })

  it('is dropped once the session ends some other way', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(atZero())
    vi.mocked(isOtherAppFullScreen).mockReturnValue(true)
    onTestFinished(() => void vi.mocked(isOtherAppFullScreen).mockReturnValue(false))
    scheduler.promptSessionEnd()
    scheduler.updateFocusSession(makeSession({ isActive: false }))
    vi.mocked(isOtherAppFullScreen).mockReturnValue(false)
    vi.advanceTimersByTime(MIN)
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
  })

  it('comes back after the computer slept while it was open', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(atZero())
    scheduler.promptSessionEnd()
    vi.mocked(prompt.isPromptVisible).mockReturnValueOnce(true)
    sleep(20 * MIN)
    expect(prompt.hidePromptWindow).toHaveBeenCalled()
    vi.advanceTimersByTime(31_000)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(2)
  })
})

describe('long-break reminders', () => {
  function withWindow(): {
    scheduler: ReminderScheduler
    flash: ReturnType<typeof vi.fn>
    focus: ReturnType<typeof vi.fn>
  } {
    const focus = vi.fn()
    const flash = vi.fn()
    const win = {
      isDestroyed: () => false,
      isMinimized: () => false,
      isFocused: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus,
      flashFrame: flash,
      once: vi.fn(),
      webContents: { send: vi.fn() }
    }
    const scheduler = new ReminderScheduler(
      openData().settingsRepo,
      () => win as unknown as Electron.BrowserWindow
    )
    onTestFinished(() => scheduler.destroy())
    return { scheduler, flash, focus }
  }
  const idle = makeSession({ isActive: false, emptyInProgressStartEpoch: start })
  const reminders = (): number => vi.mocked(showNativeNotification).mock.calls.length

  it('flash the taskbar button from the second one on a break nobody chose', () => {
    const { scheduler, flash, focus } = withWindow()
    scheduler.updateFocusSession(idle)
    vi.advanceTimersByTime(91 * MIN)
    expect(reminders()).toBe(1)
    expect(flash).not.toHaveBeenCalled()
    vi.advanceTimersByTime(45 * MIN)
    expect(reminders()).toBe(2)
    expect(flash).toHaveBeenCalledTimes(1)
    expect(flash).toHaveBeenCalledWith(true)
    expect(focus).not.toHaveBeenCalled()
  })

  it('never flash over a full-screen app', () => {
    const { scheduler, flash } = withWindow()
    vi.mocked(isOtherAppFullScreen).mockReturnValue(true)
    onTestFinished(() => void vi.mocked(isOtherAppFullScreen).mockReturnValue(false))
    scheduler.updateFocusSession(idle)
    vi.advanceTimersByTime(140 * MIN)
    expect(reminders()).toBe(2)
    expect(flash).not.toHaveBeenCalled()
  })

  it('only notify during a pause the user made or a check-in that is waiting', () => {
    for (const session of [
      makeSession({ isPaused: true, pauseStartEpoch: start }),
      makeSession({ isPaused: true, pauseStartEpoch: start, secondsRemaining: 0 })
    ]) {
      const { scheduler, flash } = withWindow()
      scheduler.updateFocusSession(session)
      vi.advanceTimersByTime(140 * MIN)
      expect(flash).not.toHaveBeenCalled()
      scheduler.destroy()
    }
    expect(reminders()).toBe(4)
  })

  it('that fell due while the user was away are not shown when they are back', () => {
    const { scheduler, flash } = withWindow()
    scheduler.updateFocusSession(makeSession({ isPaused: true, pauseStartEpoch: start }))
    sleep(3 * HOUR)
    vi.advanceTimersByTime(30 * MIN)
    expect(reminders()).toBe(0)
    expect(flash).not.toHaveBeenCalled()
  })

  it('do not count the time the app was closed during a pause', () => {
    const { scheduler } = withWindow()
    const closed = 15 * HOUR
    scheduler.updateFocusSession(
      makeSession({ isPaused: true, pauseStartEpoch: start - closed, pauseClosedMs: closed })
    )
    vi.advanceTimersByTime(30 * MIN)
    expect(reminders()).toBe(0)
  })

  it('come one at a time, never in a burst', () => {
    const { scheduler } = withWindow()
    // Already long on break when the app hears of it
    scheduler.updateFocusSession(
      makeSession({ isActive: false, emptyInProgressStartEpoch: start - 3 * HOUR })
    )
    vi.advanceTimersByTime(5 * MIN)
    expect(reminders()).toBe(1)
    expect(vi.mocked(showNativeNotification).mock.calls[0][0]).toMatchObject({
      title: 'Extended break'
    })
  })
})

describe('being away', () => {
  it('is recorded as a break', () => {
    const { breaks } = open()
    sleep(20 * MIN)
    expect(breaks.map((b) => b.entry.durationMinutes)).toEqual([20])
  })

  it('is recorded once when the screen locks before the computer sleeps', () => {
    const { breaks } = open()
    powerMonitor.emit('lock-screen')
    vi.setSystemTime(Date.now() + 5 * MIN)
    sleep(20 * MIN)
    vi.setSystemTime(Date.now() + MIN)
    powerMonitor.emit('unlock-screen')
    expect(breaks.map((b) => b.entry.durationMinutes)).toEqual([26])
  })

  it('is not recorded twice when the session already counts it', () => {
    const { scheduler, breaks } = open()
    scheduler.updateFocusSession(makeSession({ isPaused: true, pauseStartEpoch: start }))
    sleep(20 * MIN)
    expect(breaks).toEqual([])
  })

  it('still counts the paused time before it toward long-break reminders', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(makeSession({ isPaused: true, pauseStartEpoch: start }))
    vi.advanceTimersByTime(60 * MIN)
    sleep(20 * MIN)
    vi.advanceTimersByTime(15 * MIN)
    expect(showNativeNotification).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Break running long' })
    )
  })

  it('during a running session is left to the session, which keeps it off its clock', () => {
    // Recorded here too, it would land inside the session's work and shrink its focus time
    const { scheduler, breaks } = open()
    scheduler.updateFocusSession(makeSession({ startedAt: new Date().toISOString() }))
    sleep(20 * MIN)
    expect(breaks).toEqual([])
  })

  it('keeps the work before it in the next check-in', () => {
    const { scheduler, breaks } = open()
    vi.advanceTimersByTime(40 * MIN)
    powerMonitor.emit('lock-screen')
    vi.setSystemTime(Date.now() + 3 * MIN)
    powerMonitor.emit('unlock-screen')
    expect(breaks.map((b) => b.entry.durationMinutes)).toEqual([3])
    const status = scheduler.getStatus()
    expect(Date.parse(status.currentBlockStartedAt)).toBe(start)
    expect(Date.parse(status.nextPromptTime)).toBe(start + 48 * MIN)
    expect(status.awayMs).toBe(3 * MIN)
  })

  it('still lets the next check-in reach back to the work before a long absence', () => {
    const { scheduler } = open()
    vi.advanceTimersByTime(30 * MIN)
    sleep(20 * MIN)
    const status = scheduler.getStatus()
    expect(Date.parse(status.currentBlockStartedAt)).toBe(start)
    expect(getCheckInStart(status, Date.parse(status.nextPromptTime))).toBe(start)
    scheduler.resetBlockAndTimer()
    expect(scheduler.getStatus().awayMs).toBe(0)
  })

  it('shows an open check-in again once the user is back', () => {
    const { scheduler } = open()
    scheduler.notifyPromptTriggered()
    vi.mocked(prompt.isPromptVisible).mockReturnValueOnce(true)
    powerMonitor.emit('lock-screen')
    vi.setSystemTime(Date.now() + 3 * MIN)
    powerMonitor.emit('unlock-screen')
    expect(prompt.hidePromptWindow).toHaveBeenCalled()
    expect(prompt.showPromptWindow).not.toHaveBeenCalled()
    vi.advanceTimersByTime(31_000)
    expect(prompt.showPromptWindow).toHaveBeenCalledTimes(1)
    expect(Date.parse(scheduler.getStatus().currentBlockStartedAt)).toBe(start)
  })

  it('that the session records starts a new block', () => {
    const { scheduler } = open()
    scheduler.updateFocusSession(makeSession({ isPaused: true, pauseStartEpoch: start }))
    sleep(20 * MIN)
    expect(Date.parse(scheduler.getStatus().currentBlockStartedAt)).toBe(Date.now())
  })

  it('is not taken from a main process that was only busy', () => {
    vi.mocked(wasAsleep).mockReturnValue(false)
    onTestFinished(() => void vi.mocked(wasAsleep).mockReturnValue(true))
    const { scheduler, breaks } = open()
    vi.advanceTimersByTime(15_000)
    // The next tick comes two minutes late, but the witness ticked all along
    vi.setSystemTime(Date.now() + 2 * MIN)
    vi.advanceTimersByTime(15_000)
    expect(breaks).toEqual([])
    expect(Date.parse(scheduler.getStatus().currentBlockStartedAt)).toBe(start)
  })

  it('without a suspend event is still recorded when the witness saw the sleep', () => {
    const { breaks } = open()
    vi.advanceTimersByTime(15_000)
    vi.setSystemTime(Date.now() + 20 * MIN)
    vi.advanceTimersByTime(15_000)
    expect(breaks).toHaveLength(1)
  })

  it('overnight is not a break', () => {
    const { breaks } = open()
    sleep(9 * HOUR)
    expect(breaks).toEqual([])
  })
})

it('a long break is pointed out, but only three times', () => {
  const { scheduler } = open()
  scheduler.updateFocusSession(
    makeSession({ isActive: false, emptyInProgressStartEpoch: start, startedAt: undefined })
  )
  vi.advanceTimersByTime(89 * MIN)
  expect(showNativeNotification).not.toHaveBeenCalled()
  vi.advanceTimersByTime(2 * MIN)
  expect(showNativeNotification).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(10 * HOUR)
  expect(showNativeNotification).toHaveBeenCalledTimes(3)
})
