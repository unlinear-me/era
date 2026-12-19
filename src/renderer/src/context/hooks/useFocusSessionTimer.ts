import type React from 'react'
import { useRef, useEffect, useLayoutEffect } from 'react'
import { MAX_FOCUS_OVERTIME_SECONDS } from '@shared/types/session'
import { type Task } from '@shared/types/task'
import { useFocusSessionStore, applyAuthoritativeSession } from '../focusSessionStore'

/** After a gap this long (sleep), sync with the main process to ensure sleep duration is accounted for. */
const SLEEP_GAP_MS = 15_000
/** How long the timer waits for the main process after a gap before going on without it. */
const WAKE_SYNC_TIMEOUT_MS = 3_000

export interface UseFocusSessionTimerEngineProps {
  isActive: boolean
  isPaused: boolean
  isAfk?: boolean
  activeGoal: Task | null
  sessionStartEpochRef: React.MutableRefObject<number>
  afkBreakStartEpochRef?: React.MutableRefObject<number>
  pauseStartEpochRef: React.MutableRefObject<number>
  accumulatedPausedMsRef: React.MutableRefObject<number>
  targetSecondsRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  isOvertimeRef: React.MutableRefObject<boolean>
  broadcastTick: (
    active: boolean,
    paused: boolean,
    isBreakSession: boolean,
    remainingSec: number,
    totalSec: number,
    goal?: Task | null
  ) => void
  onZeroReached?: () => void
}

export function useFocusSessionTimerEngine({
  isActive,
  isPaused,
  isAfk,
  activeGoal,
  sessionStartEpochRef,
  afkBreakStartEpochRef,
  pauseStartEpochRef,
  accumulatedPausedMsRef,
  targetSecondsRef,
  secondsRemainingRef,
  secondsElapsedRef,
  isOvertimeRef,
  broadcastTick,
  onZeroReached
}: UseFocusSessionTimerEngineProps): void {
  const chimePlayedForZeroRef = useRef(false)
  const lastBroadcastSecRef = useRef<number | null>(null)
  const onZeroReachedRef = useRef(onZeroReached)
  useLayoutEffect(() => {
    onZeroReachedRef.current = onZeroReached
  })

  // Wall-clock delta timer — immune to Chromium background throttling and OS sleep
  useEffect(() => {
    if (!isActive || isPaused) return

    let lastTickAt = Date.now()
    let timerId: number | null = null
    let active = true
    let isSyncing = false
    // Set after a gap (sleep): ticks wait for main, which knows how long the computer slept.
    // Ticking on the old pause total would count the sleep as focus and could end the timer.
    let awaitingMain = false

    const syncWithMain = async (): Promise<void> => {
      if (isSyncing) return
      isSyncing = true
      let timeoutId: number | undefined
      try {
        const timeout = new Promise<undefined>((resolve) => {
          timeoutId = window.setTimeout(() => resolve(undefined), WAKE_SYNC_TIMEOUT_MS)
        })
        const state = await Promise.race([window.api?.session?.getState?.(), timeout])
        if (state && active) applyAuthoritativeSession(state)
      } catch (err) {
        console.warn('useFocusSessionTimer: failed to sync state from main process:', err)
      } finally {
        window.clearTimeout(timeoutId)
        isSyncing = false
        awaitingMain = false
      }
      // Without an answer (timeout or error) the timer goes on with what it has
      if (active) tick()
    }

    const tick = (): void => {
      if (!sessionStartEpochRef.current) return
      if (useFocusSessionStore.getState().isPaused) return
      const now = Date.now()
      const gap = now - lastTickAt
      lastTickAt = now

      if (awaitingMain) return
      // A long gap means the computer slept (or a hidden window was throttled): ask main first
      if (gap > SLEEP_GAP_MS) {
        awaitingMain = true
        void syncWithMain()
        return
      }

      if (isAfk) {
        const afkStart =
          (afkBreakStartEpochRef && afkBreakStartEpochRef.current > 0
            ? afkBreakStartEpochRef.current
            : sessionStartEpochRef.current) || now
        const elapsedSec = Math.max(0, Math.floor((now - afkStart) / 1000))

        if (elapsedSec !== secondsElapsedRef.current) {
          secondsElapsedRef.current = elapsedSec
        }
        if (elapsedSec !== secondsRemainingRef.current) {
          secondsRemainingRef.current = elapsedSec
        }
        useFocusSessionStore.getState().setTimer(elapsedSec, elapsedSec, 0)

        const isSecChange =
          lastBroadcastSecRef.current === null ||
          Math.floor(lastBroadcastSecRef.current) !== Math.floor(elapsedSec)

        if (isSecChange) {
          lastBroadcastSecRef.current = elapsedSec
          broadcastTick(true, false, true, elapsedSec, 0, null)
        }
        return
      }

      const totalPausedMs =
        accumulatedPausedMsRef.current +
        (pauseStartEpochRef.current > 0 ? now - pauseStartEpochRef.current : 0)

      let elapsedSec = Math.max(
        0,
        Math.floor((now - sessionStartEpochRef.current - totalPausedMs) / 1000)
      )

      const maxAllowedElapsed = targetSecondsRef.current + MAX_FOCUS_OVERTIME_SECONDS
      if (elapsedSec > maxAllowedElapsed) {
        elapsedSec = maxAllowedElapsed
      }

      // Allow signed remaining seconds during overtime to prevent ping-pong oscillation with Main SessionService
      const remainingSec = targetSecondsRef.current - elapsedSec

      if (elapsedSec !== secondsElapsedRef.current) {
        secondsElapsedRef.current = elapsedSec
      }
      if (remainingSec !== secondsRemainingRef.current) {
        secondsRemainingRef.current = remainingSec
      }

      useFocusSessionStore.getState().setTimer(remainingSec, elapsedSec, targetSecondsRef.current)

      const ot = remainingSec <= 0
      const isOvertimeChange = ot !== isOvertimeRef.current
      if (isOvertimeChange) {
        isOvertimeRef.current = ot
        useFocusSessionStore.getState().setIsOvertime(ot)
      }

      const isMinuteChange =
        lastBroadcastSecRef.current === null ||
        Math.floor(lastBroadcastSecRef.current / 60) !== Math.floor(remainingSec / 60)

      if (isMinuteChange || isOvertimeChange) {
        lastBroadcastSecRef.current = remainingSec
        broadcastTick(true, false, false, remainingSec, targetSecondsRef.current, activeGoal)
      }

      if (remainingSec <= 0 && !chimePlayedForZeroRef.current) {
        chimePlayedForZeroRef.current = true
        onZeroReachedRef.current?.()
      } else if (remainingSec > 0 && chimePlayedForZeroRef.current) {
        chimePlayedForZeroRef.current = false
      }
    }

    // Drift-free self-adjusting timer loop aligned to system wall-clock sub-seconds
    const scheduleNext = (): void => {
      if (!active) return
      const now = Date.now()
      // Align ticks to 500ms wall-clock boundaries (0ms or 500ms within each second)
      const delay = Math.max(25, 500 - (now % 500))
      timerId = window.setTimeout(() => {
        tick()
        scheduleNext()
      }, delay)
    }

    tick()
    scheduleNext()

    // Immediate re-synchronization when window is un-minimized, tab becomes visible, or window gains focus
    const onVisibilityOrFocus = (): void => {
      if (typeof document !== 'undefined' && document.hidden) return
      // tick() itself notices a gap since the last tick and waits for main
      tick()
      void syncWithMain()
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityOrFocus)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibilityOrFocus)
      window.addEventListener('pageshow', onVisibilityOrFocus)
    }

    return () => {
      active = false
      if (timerId !== null) {
        window.clearTimeout(timerId)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityOrFocus)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisibilityOrFocus)
        window.removeEventListener('pageshow', onVisibilityOrFocus)
      }
    }
  }, [
    isActive,
    isPaused,
    isAfk,
    activeGoal,
    broadcastTick,
    sessionStartEpochRef,
    afkBreakStartEpochRef,
    pauseStartEpochRef,
    accumulatedPausedMsRef,
    targetSecondsRef,
    secondsRemainingRef,
    secondsElapsedRef,
    isOvertimeRef
  ])
}
