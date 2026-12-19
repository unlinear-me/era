import { useEffect, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { useFocusSessionStore } from '../focusSessionStore'

export interface UseSessionIntervalSyncOptions {
  defaultIntervalMinutes?: number
  defaultIntervalMinutesRef: React.MutableRefObject<number>
  targetSecondsRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  isOvertimeRef: React.MutableRefObject<boolean>
  broadcastTaskbarTimer: (
    active: boolean,
    paused: boolean,
    isBreakSession: boolean,
    remainingSec: number,
    totalSec: number,
    goal?: Task | null
  ) => void
}

/**
 * Handles initial loading of default session duration from SQLite settings
 * and dynamically adapts the running timer when interval settings change.
 */
export function useSessionIntervalSync({
  defaultIntervalMinutes,
  defaultIntervalMinutesRef,
  targetSecondsRef,
  secondsRemainingRef,
  secondsElapsedRef,
  isOvertimeRef,
  broadcastTaskbarTimer
}: UseSessionIntervalSyncOptions): void {
  const prevIntervalRef = useRef<number | null>(null)

  useEffect(() => {
    window.api.settings
      .get()
      .then((s) => {
        if (typeof s?.sessionDurationMinutes === 'number' && s.sessionDurationMinutes > 0) {
          defaultIntervalMinutesRef.current = s.sessionDurationMinutes
          prevIntervalRef.current = s.sessionDurationMinutes
          const state = useFocusSessionStore.getState()
          if (!state.isActive) {
            const sec = s.sessionDurationMinutes * 60
            targetSecondsRef.current = sec
            secondsRemainingRef.current = sec
            useFocusSessionStore.setState({
              totalSeconds: sec,
              secondsRemaining: sec,
              targetSeconds: sec
            })
            useFocusSessionStore.getState().setTimer(sec, 0, sec)
          }
        }
      })
      .catch((err) =>
        console.warn('useSessionIntervalSync: Failed to load default session duration:', err)
      )
  }, [defaultIntervalMinutesRef, targetSecondsRef, secondsRemainingRef])

  useEffect(() => {
    if (defaultIntervalMinutes && defaultIntervalMinutes > 0) {
      const prevInterval = prevIntervalRef.current
      // Loading the stored setting is not a change, and a restored session keeps its length
      if (prevInterval !== null) prevIntervalRef.current = defaultIntervalMinutes
      defaultIntervalMinutesRef.current = defaultIntervalMinutes
      const state = useFocusSessionStore.getState()
      if (!state.isActive) {
        const sec = defaultIntervalMinutes * 60
        targetSecondsRef.current = sec
        secondsRemainingRef.current = sec
        useFocusSessionStore.setState({
          totalSeconds: sec,
          secondsRemaining: sec,
          targetSeconds: sec
        })
        useFocusSessionStore.getState().setTimer(sec, 0, sec)
      } else if (
        !state.isBreak &&
        // A finished session waits for its check-in
        !(state.isPaused && state.secondsRemaining <= 0) &&
        prevInterval !== null &&
        prevInterval !== defaultIntervalMinutes
      ) {
        const elapsed = secondsElapsedRef.current
        // Splits (task switch, long pause, check-in) restart the segment with what was left, so the
        // change in length applies to what is left: the time worked since the session began stays.
        // A length that has already passed ends the session now and keeps the time worked.
        const deltaSec = (defaultIntervalMinutes - prevInterval) * 60
        const newRemaining = Math.max(0, secondsRemainingRef.current + deltaSec)
        const newTotalSec = elapsed + newRemaining
        targetSecondsRef.current = newTotalSec
        secondsRemainingRef.current = newRemaining
        const ot = newRemaining <= 0
        isOvertimeRef.current = ot

        useFocusSessionStore.setState({
          totalSeconds: newTotalSec,
          secondsRemaining: newRemaining,
          targetSeconds: newTotalSec,
          isOvertime: ot
        })
        useFocusSessionStore.getState().setTimer(newRemaining, elapsed, newTotalSec)
        broadcastTaskbarTimer(
          true,
          state.isPaused,
          false,
          newRemaining,
          newTotalSec,
          state.activeGoal
        )
      }
    }
  }, [
    defaultIntervalMinutes,
    broadcastTaskbarTimer,
    defaultIntervalMinutesRef,
    targetSecondsRef,
    secondsRemainingRef,
    secondsElapsedRef,
    isOvertimeRef
  ])
}
