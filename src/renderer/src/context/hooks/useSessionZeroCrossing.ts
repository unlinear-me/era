import type React from 'react'
import { useCallback } from 'react'
import { type Task } from '@shared/types/task'
import { type useToast } from '../../lib/useToast'
import { useFocusSessionStore } from '../focusSessionStore'

export interface UseSessionZeroCrossingOptions {
  targetSecondsRef: React.MutableRefObject<number>
  defaultIntervalMinutesRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  isOvertimeRef: React.MutableRefObject<boolean>
  pauseStartEpochRef: React.MutableRefObject<number>
  playChime: (type: 'start' | 'break' | 'complete') => void
  broadcastTaskbarTimer: (
    isActive: boolean,
    isPaused: boolean,
    isBreak: boolean,
    secondsRemaining: number,
    totalSeconds: number,
    activeGoal: Task | null
  ) => void
  toast: ReturnType<typeof useToast>
}

/**
 * Ends a focus session whose timer ran out: it waits, paused at zero, for its check-in. The timer
 * only gets here once the time worked in the segment has reached its length.
 */
export function useSessionZeroCrossing({
  targetSecondsRef,
  defaultIntervalMinutesRef,
  secondsElapsedRef,
  secondsRemainingRef,
  isOvertimeRef,
  pauseStartEpochRef,
  playChime,
  broadcastTaskbarTimer,
  toast
}: UseSessionZeroCrossingOptions): { handleZeroReached: () => void } {
  const handleZeroReached = useCallback(() => {
    const { activeGoal } = useFocusSessionStore.getState()
    const target = targetSecondsRef.current || (defaultIntervalMinutesRef.current || 45) * 60
    const now = Date.now()

    playChime('complete')
    secondsRemainingRef.current = 0
    secondsElapsedRef.current = target
    isOvertimeRef.current = false
    pauseStartEpochRef.current = now

    useFocusSessionStore.setState({
      secondsRemaining: 0,
      secondsElapsed: target,
      isPaused: true,
      isOvertime: false,
      pauseStartEpoch: now
    })
    useFocusSessionStore.getState().setTimer(0, target, target)

    broadcastTaskbarTimer(true, true, false, 0, target, activeGoal)

    // Waits while another app is full screen
    window.api.scheduler.promptSessionEnd()
    toast.success('The timer ran out. What did you actually do?', 'Time is up')
  }, [
    targetSecondsRef,
    defaultIntervalMinutesRef,
    secondsElapsedRef,
    secondsRemainingRef,
    isOvertimeRef,
    pauseStartEpochRef,
    playChime,
    broadcastTaskbarTimer,
    toast
  ])

  return { handleZeroReached }
}
