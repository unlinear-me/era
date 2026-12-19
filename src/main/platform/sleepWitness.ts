import { Worker } from 'worker_threads'
import { logger } from './logger'

/**
 * Tells a computer that slept from a main process that was only busy. Both stop the main
 * thread's timers, so a long gap between its ticks looks the same either way. This worker ticks
 * on a thread of its own: it keeps going while the main thread is stuck in synchronous work, but
 * stops with everything else while the computer sleeps, and notes when that happened.
 */

const TICK_MS = 1000
/** A gap this long between the witness's own ticks is sleep. */
const WITNESS_GAP_MS = 5000
/** Its last tick older than this means the witness was stopped too, so the computer slept. */
const STALE_MS = 3 * TICK_MS

// Slots of the shared state, in milliseconds since the epoch
const LAST_TICK = 0
const SLEEP_START = 1
const SLEEP_END = 2

// Plain JavaScript run as the worker, so it needs no file of its own next to the bundle
const WITNESS_SOURCE = `
const { workerData } = require('node:worker_threads')
const state = new BigInt64Array(workerData.buffer)
let previous = Date.now()
Atomics.store(state, ${LAST_TICK}, BigInt(previous))
setInterval(() => {
  const now = Date.now()
  if (now - previous > ${WITNESS_GAP_MS}) {
    Atomics.store(state, ${SLEEP_START}, BigInt(previous))
    Atomics.store(state, ${SLEEP_END}, BigInt(now))
  }
  previous = now
  Atomics.store(state, ${LAST_TICK}, BigInt(now))
}, ${TICK_MS})
`

export interface WitnessReading {
  lastTick: number
  /** The last sleep the witness saw; both 0 when it has seen none. */
  sleepStart: number
  sleepEnd: number
}

/** Whether the main thread's gap from `from` to `to` was the computer sleeping. */
export function judgeGap(reading: WitnessReading, from: number, to: number): boolean {
  // Not ticked lately: it was stopped as well and has not caught up since the wake
  if (reading.lastTick < to - STALE_MS) return true
  return reading.sleepEnd > from && reading.sleepStart < to
}

let state: BigInt64Array | null = null
let worker: Worker | null = null

export function startSleepWitness(): void {
  if (worker) return
  const buffer = new SharedArrayBuffer(3 * BigInt64Array.BYTES_PER_ELEMENT)
  const shared = new BigInt64Array(buffer)
  shared[LAST_TICK] = BigInt(Date.now())
  try {
    worker = new Worker(WITNESS_SOURCE, { eval: true, workerData: { buffer } })
  } catch (err) {
    logger.warn('sleep', 'Could not start the sleep witness; every long gap counts as sleep:', err)
    return
  }
  // Never what keeps the app from quitting
  worker.unref()
  worker.on('error', (err) => {
    logger.warn('sleep', 'The sleep witness failed; every long gap counts as sleep:', err)
  })
  worker.on('exit', () => {
    state = null
    worker = null
  })
  state = shared
}

export async function stopSleepWitness(): Promise<void> {
  const running = worker
  state = null
  worker = null
  if (running) await running.terminate()
}

/**
 * Whether the main thread's timers stopped from `from` to `to` because the computer slept. Without
 * a witness nothing tells a stall from sleep, so every long gap counts as sleep, as it always did.
 */
export function wasAsleep(from: number, to: number): boolean {
  if (!state) return true
  return judgeGap(
    {
      lastTick: Number(Atomics.load(state, LAST_TICK)),
      sleepStart: Number(Atomics.load(state, SLEEP_START)),
      sleepEnd: Number(Atomics.load(state, SLEEP_END))
    },
    from,
    to
  )
}
