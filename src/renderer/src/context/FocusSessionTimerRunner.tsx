import type React from 'react'
import { type Task } from '@shared/types/task'
import { type TaskbarTimerMetadata, useFocusSessionTimerEngine } from './hooks'
import {
  useSessionIsActive,
  useSessionIsPaused,
  useSessionIsAfk,
  useSessionActiveGoal
} from './focusSessionStore'

export interface FocusSessionTimerRunnerProps {
  sessionStartEpochRef: React.MutableRefObject<number>
  afkBreakStartEpochRef: React.MutableRefObject<number>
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
    goal?: Task | null,
    metaOverride?: TaskbarTimerMetadata
  ) => void
  onZeroReached: () => void
}

export function FocusSessionTimerRunner({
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
}: FocusSessionTimerRunnerProps): null {
  const isActive = useSessionIsActive()
  const isPaused = useSessionIsPaused()
  const isAfk = useSessionIsAfk()
  const activeGoal = useSessionActiveGoal()

  useFocusSessionTimerEngine({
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
  })

  return null
}
