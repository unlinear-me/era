import { expect, it } from 'vitest'
import { judgeGap } from '../../src/main/platform/sleepWitness'

const from = 1_000_000
const to = from + 60_000

it('a gap the witness ticked through, seeing no sleep, was a busy main process', () => {
  expect(judgeGap({ lastTick: to - 500, sleepStart: 0, sleepEnd: 0 }, from, to)).toBe(false)
  // A sleep it saw before the gap is another one
  expect(judgeGap({ lastTick: to - 500, sleepStart: 0, sleepEnd: from - 1 }, from, to)).toBe(false)
})

it('a gap the witness saw a sleep in was sleep', () => {
  expect(
    judgeGap({ lastTick: to - 500, sleepStart: from + 1000, sleepEnd: to - 1000 }, from, to)
  ).toBe(true)
})

it('a gap the witness stopped in too, and has not caught up on since the wake, was sleep', () => {
  expect(judgeGap({ lastTick: from, sleepStart: 0, sleepEnd: 0 }, from, to)).toBe(true)
})
