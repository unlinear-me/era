import { expect, it, onTestFinished } from 'vitest'
import {
  startSleepWitness,
  stopSleepWitness,
  wasAsleep
} from '../../src/main/platform/sleepWitness'

it('tells a main thread stuck in synchronous work from a computer that slept', async () => {
  startSleepWitness()
  onTestFinished(() => stopSleepWitness())
  // Its first tick
  await new Promise((resolve) => setTimeout(resolve, 1500))

  const before = Date.now()
  while (Date.now() - before < 3500) {
    // As VACUUM or an integrity check on a large database would
  }
  expect(wasAsleep(before, Date.now())).toBe(false)
})

it('takes every long gap for sleep while it is not running', () => {
  expect(wasAsleep(Date.now() - 60_000, Date.now())).toBe(true)
})
