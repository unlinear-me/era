import { useCallback, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { type ReminderStatus } from '@shared/types/session'
import { inProgressInBoardOrder } from '@/lib/taskEdit'
import { isScheduledLater } from '@/lib/utils'
import { type useToast } from '@/lib/useToast'
import { useFocusSessionStore } from '../focusSessionStore'
import { type TaskbarTimerMetadata } from './useTaskbarBadge'

const SNOOZE_MINUTES = 5

export interface UseSessionStartRestartParams {
  defaultIntervalMinutesRef: React.MutableRefObject<number>
  availableGoalsRef: React.MutableRefObject<Task[] | undefined>
  onUpdateDailyGoalRef: React.MutableRefObject<((goal: Task) => Promise<unknown>) | undefined>
  onDataRefreshRef: React.MutableRefObject<(() => Promise<unknown>) | undefined>
  isOvertimeRef: React.MutableRefObject<boolean>
  startedAtRef: React.MutableRefObject<string | null>
  sessionNoteRef: React.MutableRefObject<string>
  sessionStartEpochRef: React.MutableRefObject<number>
  afkBreakStartEpochRef: React.MutableRefObject<number>
  pauseStartEpochRef: React.MutableRefObject<number>
  emptyInProgressStartEpochRef: React.MutableRefObject<number>
  accumulatedPausedMsRef: React.MutableRefObject<number>
  targetSecondsRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  broadcastTaskbarTimer: (
    isActive: boolean,
    isPaused: boolean,
    isBreak: boolean,
    remaining: number,
    target: number,
    goal: Task | null,
    metaOverride?: Partial<TaskbarTimerMetadata>
  ) => void
  playChime: (type: 'start' | 'complete' | 'break') => void
  resetSession: () => void
  resumeFocus: () => Promise<void>
  logEmptyInProgressBreak: () => Promise<void>
  logRunningBreak: () => Promise<void>
  logActiveTaskElapsed: (
    targetGoal: Task | null,
    mode: 'done' | 'planned' | 'deleted' | 'switch',
    options?: { submit?: boolean }
  ) => Promise<boolean>
  toast: ReturnType<typeof useToast>
}

export interface UseSessionStartRestartResult {
  startFocus: (goal?: Task | null, durationMinutes?: number) => Promise<void>
  startAfkBreak: (startEpoch?: number) => Promise<void>
  addMinutes: (mins: number) => void
  snoozeSession: () => Promise<void>
  restartSession: () => Promise<void>
}

export function useSessionStartRestart(
  params: UseSessionStartRestartParams
): UseSessionStartRestartResult {
  const {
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
  } = params

  const promoteIfPlanned = useCallback(
    async (goal: Task | null | undefined) => {
      if (!goal || goal.status !== 'planned' || !onUpdateDailyGoalRef.current) return
      try {
        await onUpdateDailyGoalRef.current({ ...goal, status: 'in_progress' })
        if (onDataRefreshRef.current) await onDataRefreshRef.current()
      } catch (err) {
        console.warn('Failed to auto-update goal to in_progress:', err)
      }
    },
    [onUpdateDailyGoalRef, onDataRefreshRef]
  )

  const beginFocusSegment = useCallback(
    (goal: Task | null, targetSec: number, now: number, snoozeCount?: number) => {
      sessionStartEpochRef.current = now
      afkBreakStartEpochRef.current = 0
      pauseStartEpochRef.current = 0
      accumulatedPausedMsRef.current = 0
      targetSecondsRef.current = targetSec
      secondsRemainingRef.current = targetSec
      secondsElapsedRef.current = 0
      isOvertimeRef.current = false
      sessionNoteRef.current = ''
      startedAtRef.current = new Date(now).toISOString()

      useFocusSessionStore.setState({
        activeGoal: goal,
        isActive: true,
        isPaused: false,
        isBreak: false,
        isAfk: false,
        afkBreakStartEpoch: 0,
        isOvertime: false,
        ...(snoozeCount !== undefined ? { snoozeCount } : {}),
        totalSeconds: targetSec,
        secondsRemaining: targetSec,
        secondsElapsed: 0,
        startedAt: startedAtRef.current,
        sessionNote: '',
        sessionStartEpoch: now,
        pauseStartEpoch: 0,
        accumulatedPausedMs: 0,
        roundingCarrySeconds: 0,
        targetSeconds: targetSec
      })
      useFocusSessionStore.getState().setTimer(targetSec, 0, targetSec)
      playChime('start')
      broadcastTaskbarTimer(true, false, false, targetSec, targetSec, goal)
    },
    [
      sessionStartEpochRef,
      afkBreakStartEpochRef,
      pauseStartEpochRef,
      accumulatedPausedMsRef,
      targetSecondsRef,
      secondsRemainingRef,
      secondsElapsedRef,
      isOvertimeRef,
      sessionNoteRef,
      startedAtRef,
      playChime,
      broadcastTaskbarTimer
    ]
  )

  const startFocus = useCallback(
    async (goal?: Task | null, durationMinutes?: number) => {
      if (emptyInProgressStartEpochRef.current > 0) await logEmptyInProgressBreak()
      await logRunningBreak()
      const state = useFocusSessionStore.getState()
      if (
        state.isActive &&
        state.isPaused &&
        !state.isBreak &&
        (!goal || state.activeGoal?.id === goal.id)
      ) {
        await resumeFocus()
        return
      }
      if (state.isActive && !state.isBreak && (!goal || state.activeGoal?.id === goal.id)) return

      const elapsed = Math.max(
        secondsElapsedRef.current,
        useFocusSessionStore.getState().secondsElapsed
      )
      if (state.isActive && goal && state.activeGoal?.id !== goal.id && !state.isBreak) {
        if (elapsed >= 60) {
          if (!(await logActiveTaskElapsed(state.activeGoal, 'switch'))) return
          const switchNow = Date.now()
          const remaining = secondsRemainingRef.current
          sessionStartEpochRef.current = switchNow
          accumulatedPausedMsRef.current = 0
          pauseStartEpochRef.current = state.isPaused ? switchNow : 0
          targetSecondsRef.current = remaining
          secondsElapsedRef.current = 0
          startedAtRef.current = new Date(switchNow).toISOString()
          useFocusSessionStore.setState({
            totalSeconds: remaining,
            secondsRemaining: remaining,
            sessionNote: ''
          })
        }
        useFocusSessionStore.setState({ activeGoal: goal })
        broadcastTaskbarTimer(
          true,
          state.isPaused,
          false,
          secondsRemainingRef.current,
          targetSecondsRef.current,
          goal
        )
        await promoteIfPlanned(goal)
        return
      }

      const targetSec = (durationMinutes || defaultIntervalMinutesRef.current || 45) * 60
      beginFocusSegment(goal ?? null, targetSec, Date.now())
      await promoteIfPlanned(goal)
    },
    [
      defaultIntervalMinutesRef,
      startedAtRef,
      sessionStartEpochRef,
      pauseStartEpochRef,
      emptyInProgressStartEpochRef,
      accumulatedPausedMsRef,
      targetSecondsRef,
      secondsRemainingRef,
      secondsElapsedRef,
      logActiveTaskElapsed,
      broadcastTaskbarTimer,
      resumeFocus,
      logEmptyInProgressBreak,
      logRunningBreak,
      promoteIfPlanned,
      beginFocusSegment
    ]
  )

  const startAfkBreak = useCallback(
    async (startEpoch?: number) => {
      const isRecordedUntilNow =
        emptyInProgressStartEpochRef.current > 0 || useFocusSessionStore.getState().isActive
      if (emptyInProgressStartEpochRef.current > 0) await logEmptyInProgressBreak()
      await logRunningBreak()
      const { isActive, activeGoal } = useFocusSessionStore.getState()
      if (isActive && !(await logActiveTaskElapsed(activeGoal, 'switch', { submit: false }))) return
      const now =
        !isRecordedUntilNow && startEpoch && startEpoch > 0 && startEpoch <= Date.now()
          ? startEpoch
          : Date.now()
      afkBreakStartEpochRef.current = now
      sessionStartEpochRef.current = now
      pauseStartEpochRef.current = 0
      accumulatedPausedMsRef.current = 0
      emptyInProgressStartEpochRef.current = 0
      targetSecondsRef.current = 0
      secondsRemainingRef.current = 0
      secondsElapsedRef.current = 0
      isOvertimeRef.current = false
      sessionNoteRef.current = ''
      startedAtRef.current = new Date(now).toISOString()

      useFocusSessionStore.setState({
        isActive: true,
        isBreak: true,
        isAfk: true,
        isPaused: false,
        isOvertime: false,
        activeGoal: null,
        startedAt: startedAtRef.current,
        sessionNote: '',
        totalSeconds: 0,
        secondsRemaining: 0,
        secondsElapsed: 0,
        sessionStartEpoch: now,
        afkBreakStartEpoch: now,
        pauseStartEpoch: 0,
        accumulatedPausedMs: 0,
        roundingCarrySeconds: 0,
        targetSeconds: 0,
        emptyInProgressStartEpoch: 0
      })
      useFocusSessionStore.getState().setTimer(0, 0, 0)
      playChime('break')
      broadcastTaskbarTimer(true, false, true, 0, 0, null, {
        isAfk: true,
        afkBreakStartEpoch: now,
        startedAt: startedAtRef.current,
        sessionStartEpoch: now
      })
    },
    [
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
      logEmptyInProgressBreak,
      logRunningBreak,
      logActiveTaskElapsed
    ]
  )

  const addMinutes = useCallback(
    (mins: number) => {
      const sec = mins * 60
      targetSecondsRef.current += sec
      const nextRemaining = secondsRemainingRef.current + sec
      secondsRemainingRef.current = nextRemaining
      const nextTotal = useFocusSessionStore.getState().totalSeconds + sec
      const nextOvertime = nextRemaining <= 0
      isOvertimeRef.current = nextOvertime
      useFocusSessionStore.setState({
        totalSeconds: nextTotal,
        secondsRemaining: nextRemaining,
        targetSeconds: targetSecondsRef.current,
        isOvertime: nextOvertime
      })
      useFocusSessionStore.getState().setTimer(nextRemaining, secondsElapsedRef.current, nextTotal)
      const { isActive, isPaused, isBreak, activeGoal } = useFocusSessionStore.getState()
      broadcastTaskbarTimer(
        isActive,
        isPaused,
        isBreak,
        nextRemaining,
        targetSecondsRef.current,
        activeGoal
      )
    },
    [broadcastTaskbarTimer, targetSecondsRef, secondsRemainingRef, secondsElapsedRef, isOvertimeRef]
  )

  const snoozeSession = useCallback(async () => {
    addMinutes(SNOOZE_MINUTES)
    await resumeFocus()
  }, [addMinutes, resumeFocus])

  const runRestart = useCallback(async () => {
    const ending = useFocusSessionStore.getState()
    const isFinishedFocus =
      ending.isActive && ending.isPaused && !ending.isBreak && ending.secondsRemaining <= 0
    const wasBreak = ending.isActive && ending.isBreak
    await logRunningBreak()
    if (isFinishedFocus && !(await logActiveTaskElapsed(ending.activeGoal, 'switch'))) return
    if (isFinishedFocus || wasBreak) window.api.scheduler.submit()

    const today = localDateStr(new Date())
    const latest = await window.api.goals.get(today).catch(() => undefined)
    const goals =
      latest?.filter((g) => !isScheduledLater(g, today)) ?? availableGoalsRef.current ?? []
    const sorted = inProgressInBoardOrder(goals)
    const targetGoal = sorted.find((g) => g.id === ending.activeGoal?.id) || sorted[0]

    if (!targetGoal) {
      toast.info('Move a task to in progress to start focusing.', 'No In-Progress Tasks')
      resetSession()
      if (emptyInProgressStartEpochRef.current === 0) {
        const now = Date.now()
        emptyInProgressStartEpochRef.current = now
        useFocusSessionStore.setState({ emptyInProgressStartEpoch: now })
        broadcastTaskbarTimer(false, false, false, 0, 0, null)
      }
      return
    }

    if (emptyInProgressStartEpochRef.current > 0) await logEmptyInProgressBreak()

    const targetSec = (defaultIntervalMinutesRef.current || 45) * 60
    const now = Date.now()
    let nextSnoozeCount = 0
    try {
      const s = (await window.api.scheduler.getStatus()) as ReminderStatus
      if (typeof s?.snoozeCount === 'number') nextSnoozeCount = s.snoozeCount
    } catch (err) {
      console.warn('FocusSessionProvider: Failed to get scheduler status for snoozeCount:', err)
    }

    beginFocusSegment(targetGoal, targetSec, now, nextSnoozeCount)
  }, [
    defaultIntervalMinutesRef,
    availableGoalsRef,
    emptyInProgressStartEpochRef,
    broadcastTaskbarTimer,
    resetSession,
    toast,
    logEmptyInProgressBreak,
    logRunningBreak,
    logActiveTaskElapsed,
    beginFocusSegment
  ])

  const isRestartingRef = useRef(false)
  /** A second click while the first is still saving must not log the session again. */
  const restartSession = useCallback(async () => {
    if (isRestartingRef.current) return
    isRestartingRef.current = true
    try {
      await runRestart()
    } finally {
      isRestartingRef.current = false
    }
  }, [runRestart])

  return { startFocus, startAfkBreak, addMinutes, snoozeSession, restartSession }
}
