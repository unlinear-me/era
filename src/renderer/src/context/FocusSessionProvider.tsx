import React, { useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react'
import { DEFAULT_SESSION_MINUTES } from '@shared/types/settings'
import { useToast } from '../lib/useToast'
import { playFocusChime } from '../lib/audio/chimes'
import {
  useTaskbarBadge,
  type TaskbarTimerMetadata,
  useSessionGoalSync,
  useSessionIntervalSync,
  useSessionHydration,
  useSessionInProgressSync,
  useSessionQuickActions,
  useSessionZeroCrossing,
  useSessionTaskActions,
  useSessionPauseResume,
  useSessionStartRestart
} from './hooks'
import { FocusSessionTimerRunner } from './FocusSessionTimerRunner'
import { sessionRef, useFocusSessionStore } from './focusSessionStore'
import {
  type FocusSessionActions,
  FocusSessionActionsContext,
  type FocusSessionProviderProps
} from './FocusSessionContext'

// The store holds the session; these read and write its fields
const isOvertimeRef = sessionRef('isOvertime')
const startedAtRef = sessionRef('startedAt')
const sessionNoteRef = sessionRef('sessionNote')
const sessionStartEpochRef = sessionRef('sessionStartEpoch')
const afkBreakStartEpochRef = sessionRef('afkBreakStartEpoch')
const pauseStartEpochRef = sessionRef('pauseStartEpoch')
const emptyInProgressStartEpochRef = sessionRef('emptyInProgressStartEpoch')
const accumulatedPausedMsRef = sessionRef('accumulatedPausedMs')
const targetSecondsRef = sessionRef('targetSeconds')
const secondsRemainingRef = sessionRef('secondsRemaining')
const secondsElapsedRef = sessionRef('secondsElapsed')

export function FocusSessionProvider({
  children,
  onUpdateDailyGoal,
  onDataRefresh,
  availableGoals,
  defaultIntervalMinutes
}: FocusSessionProviderProps): React.JSX.Element {
  const toast = useToast()
  const playChime = playFocusChime
  const defaultIntervalMinutesRef = useRef<number>(
    defaultIntervalMinutes || DEFAULT_SESSION_MINUTES
  )
  const [isSessionHydrated, setIsSessionHydrated] = React.useState<boolean>(
    () => !window.api.session.getState
  )
  const hasSessionHydratedRef = useRef(!window.api.session.getState)

  const onUpdateDailyGoalRef = useRef(onUpdateDailyGoal)
  const onDataRefreshRef = useRef(onDataRefresh)
  const availableGoalsRef = useRef(availableGoals)
  useLayoutEffect(() => {
    onUpdateDailyGoalRef.current = onUpdateDailyGoal
    onDataRefreshRef.current = onDataRefresh
    availableGoalsRef.current = availableGoals
  })

  const pendingRestoredGoalRef = useRef<{ id?: string; title?: string } | null>(null)
  const restartSessionRef = useRef<() => Promise<void>>(() => Promise.resolve())

  // Reset store on unmount to prevent test bleed
  useEffect(() => {
    return () => {
      useFocusSessionStore.getState().resetSession()
      emptyInProgressStartEpochRef.current = 0
    }
  }, [])

  const getMetadata = useCallback((): TaskbarTimerMetadata => {
    const state = useFocusSessionStore.getState()
    return {
      startedAt: state.startedAt || startedAtRef.current,
      sessionStartEpoch: sessionStartEpochRef.current,
      accumulatedPausedMs: accumulatedPausedMsRef.current,
      pauseStartEpoch: pauseStartEpochRef.current,
      sessionNote: state.sessionNote || sessionNoteRef.current,
      emptyInProgressStartEpoch: emptyInProgressStartEpochRef.current,
      isAfk: state.isAfk,
      afkBreakStartEpoch: afkBreakStartEpochRef.current,
      roundingCarrySeconds: state.roundingCarrySeconds
    }
  }, [])

  const { broadcastTaskbarTimer, broadcastTick } = useTaskbarBadge(getMetadata)

  // A renamed task reaches the widget and taskbar at once, also while the session is paused
  useEffect(
    () =>
      useFocusSessionStore.subscribe((state, prev) => {
        const goal = state.activeGoal
        if (!state.isActive || state.isBreak || !goal || goal.id !== prev.activeGoal?.id) return
        if (goal.title === prev.activeGoal.title) return
        broadcastTick(
          true,
          state.isPaused,
          false,
          secondsRemainingRef.current,
          targetSecondsRef.current,
          goal
        )
      }),
    [broadcastTick]
  )

  useSessionIntervalSync({
    defaultIntervalMinutes,
    defaultIntervalMinutesRef,
    targetSecondsRef,
    secondsRemainingRef,
    secondsElapsedRef,
    isOvertimeRef,
    broadcastTaskbarTimer
  })

  useSessionHydration({
    defaultIntervalMinutesRef,
    availableGoalsRef,
    pendingRestoredGoalRef,
    hasSessionHydratedRef,
    setIsSessionHydrated
  })

  useSessionGoalSync({ availableGoals, pendingRestoredGoalRef })

  const resetSession = useCallback(() => {
    sessionStartEpochRef.current = 0
    pauseStartEpochRef.current = 0
    accumulatedPausedMsRef.current = 0
    const defaultSec = (defaultIntervalMinutesRef.current || DEFAULT_SESSION_MINUTES) * 60
    targetSecondsRef.current = defaultSec
    secondsRemainingRef.current = 0
    secondsElapsedRef.current = 0
    sessionNoteRef.current = ''
    isOvertimeRef.current = false
    useFocusSessionStore.getState().resetSession(defaultSec)
    broadcastTaskbarTimer(false, false, false, 0, 0, null)
  }, [broadcastTaskbarTimer])

  const { logEmptyInProgressBreak, logActiveTaskElapsed, completeTask } = useSessionTaskActions({
    emptyInProgressStartEpochRef,
    secondsElapsedRef,
    pauseStartEpochRef,
    onUpdateDailyGoalRef,
    onDataRefreshRef,
    resetSession,
    playChime,
    toast
  })

  const { logRunningBreak, pauseFocus, resumeFocus, noteWorkOnPause, noteIdleWork, togglePause } =
    useSessionPauseResume({
      availableGoalsRef,
      startedAtRef,
      sessionStartEpochRef,
      afkBreakStartEpochRef,
      pauseStartEpochRef,
      emptyInProgressStartEpochRef,
      accumulatedPausedMsRef,
      targetSecondsRef,
      secondsRemainingRef,
      secondsElapsedRef,
      restartSessionRef,
      broadcastTaskbarTimer,
      toast
    })

  const { startFocus, startAfkBreak, addMinutes, snoozeSession, restartSession } =
    useSessionStartRestart({
      defaultIntervalMinutesRef,
      availableGoalsRef,
      onUpdateDailyGoalRef,
      onDataRefreshRef,
      isOvertimeRef,
      startedAtRef,
      sessionNoteRef,
      sessionStartEpochRef,
      afkBreakStartEpochRef,
      pauseStartEpochRef,
      emptyInProgressStartEpochRef,
      accumulatedPausedMsRef,
      targetSecondsRef,
      secondsRemainingRef,
      secondsElapsedRef,
      broadcastTaskbarTimer,
      playChime,
      resetSession,
      resumeFocus,
      logEmptyInProgressBreak,
      logRunningBreak,
      logActiveTaskElapsed,
      toast
    })
  useLayoutEffect(() => {
    restartSessionRef.current = restartSession
  })

  useSessionQuickActions({
    startAfkBreak,
    restartSession,
    snoozeSession,
    togglePause,
    pauseFocus,
    resumeFocus,
    noteWorkOnPause,
    noteIdleWork,
    startFocus,
    availableGoalsRef,
    onDataRefreshRef,
    toast
  })

  useSessionInProgressSync({
    availableGoals,
    isSessionHydrated,
    emptyInProgressStartEpochRef,
    secondsRemainingRef,
    targetSecondsRef,
    startFocus,
    logActiveTaskElapsed,
    resetSession,
    broadcastTaskbarTimer,
    logEmptyInProgressBreak
  })

  const actionsValue = useMemo<FocusSessionActions>(
    () => ({ startFocus, togglePause, addMinutes, completeTask }),
    [startFocus, togglePause, addMinutes, completeTask]
  )

  const { handleZeroReached } = useSessionZeroCrossing({
    targetSecondsRef,
    defaultIntervalMinutesRef,
    secondsElapsedRef,
    secondsRemainingRef,
    isOvertimeRef,
    pauseStartEpochRef,
    playChime,
    broadcastTaskbarTimer,
    toast
  })

  return (
    <FocusSessionActionsContext.Provider value={actionsValue}>
      <FocusSessionTimerRunner
        sessionStartEpochRef={sessionStartEpochRef}
        afkBreakStartEpochRef={afkBreakStartEpochRef}
        pauseStartEpochRef={pauseStartEpochRef}
        accumulatedPausedMsRef={accumulatedPausedMsRef}
        targetSecondsRef={targetSecondsRef}
        secondsRemainingRef={secondsRemainingRef}
        secondsElapsedRef={secondsElapsedRef}
        isOvertimeRef={isOvertimeRef}
        broadcastTick={broadcastTick}
        onZeroReached={handleZeroReached}
      />
      {children}
    </FocusSessionActionsContext.Provider>
  )
}
