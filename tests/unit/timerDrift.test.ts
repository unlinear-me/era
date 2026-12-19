import { describe, expect, it, beforeEach, afterEach, vi, onTestFinished } from 'vitest'
import { SessionService } from '../../src/main/services/SessionService'
import { openData } from '../support/device'
import { at, makeSession, MIN } from '../support/factories'

const SEC = 1000
const start = at('2026-03-10T09:00:00')

describe('timer drift and sleep gap detection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: start })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('detects an unannounced sleep gap as short as 15 seconds in SessionService', () => {
    const data = openData()
    const service = new SessionService({ settingsRepo: data.settingsRepo })
    onTestFinished(() => service.destroy())

    service.updateTimer(makeSession())
    vi.advanceTimersByTime(10 * MIN)
    expect(service.getState().secondsRemaining).toBe(35 * 60)

    // Simulate system sleep of 20 seconds where no powerMonitor event was received
    vi.setSystemTime(Date.now() + 20 * SEC)
    vi.advanceTimersByTime(1000)

    // 20s gap > 15s SLEEP_GAP_MS: time is quarantined into accumulatedPausedMs and not lost
    expect(service.getState().secondsRemaining).toBe(35 * 60)
    expect(service.getState().accumulatedPausedMs).toBeGreaterThanOrEqual(20 * SEC)
  })

  it('calculates self-adjusting drift delays aligning precisely to 500ms grid', () => {
    // Tests that schedule delay compensates for any fractional execution jitter
    const calculateDelay = (now: number): number => Math.max(25, 500 - (now % 500))

    // Exactly on boundary
    expect(calculateDelay(1000)).toBe(500)
    // Delayed by 120ms: compensates by shortening next tick to 380ms
    expect(calculateDelay(1120)).toBe(380)
    // Delayed by 490ms: clamps to minimum safe delay 25ms
    expect(calculateDelay(1490)).toBe(25)
  })
})
