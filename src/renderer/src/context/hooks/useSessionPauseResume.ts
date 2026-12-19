import { useCallback, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { type LogEntry } from '@shared/types/log'
import { MIN_BREAK_MS } from '@shared/breaks'
import { roundWorkedMinutes } from '@shared/sessionWork'
import { logBreak } from '@/lib/breakLog'
import { type useToast } from '@/lib/useToast'
import { useFocusSessionStore } from '../focusSessionStore'
import { SAVE_FAILED, UNTITLED_SESSION } from './useSessionTaskActions'

export interface UseSessionPauseResumeParams {
  availableGoalsRef: React.MutableRefObject<Task[] | undefined>
  startedAtRef: React.MutableRefObject<string | null>
  sessionStartEpochRef: React.MutableRefObject<number>
  afkBreakStartEpochRef: React.MutableRefObject<number>
  pauseStartEpochRef: React.MutableRefObject<number>
  emptyInProgressStartEpochRef: React.MutableRefObject<number>
  accumulatedPausedMsRef: React.MutableRefObject<number>
  targetSecondsRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  restartSessionRef: React.MutableRefObject<() => Promise<void>>
  broadcastTaskbarTimer: (
    isActive: boolean,
    isPaused: boolean,
    isBreak: boolean,
    remaining: number,
    target: number,
    goal: Task | null
  ) => void
  toast: ReturnType<typeof useToast>
}

export interface UseSessionPauseResumeResult {
  logRunningBreak: () => Promise<void>
  pauseFocus: () => void
  resumeFocus: () => Promise<void>
  noteWorkOnPause: () => void
  noteIdleWork: (startMs: number) => void
  togglePause: () => void
}

export function useSessionPauseResume(
  params: UseSessionPauseResumeParams
): UseSessionPauseResumeResult {
  const {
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
  } = params

  /** Records the away break that is about to end. */
  const logRunningBreak = useCallback(async (): Promise<void> => {
    const { isActive, isBreak } = useFocusSessionStore.getState()
    if (!isActive || !isBreak) return
    window.api.scheduler.hidePrompt()
    const start = afkBreakStartEpochRef.current || sessionStartEpochRef.current || Date.now()
    const now = Date.now()
    afkBreakStartEpochRef.current = 0
    useFocusSessionStore.setState({ isAfk: false, afkBreakStartEpoch: 0 })
    await logBreak(start, now)
  }, [afkBreakStartEpochRef, sessionStartEpochRef])

  const pauseFocus = useCallback(() => {
    const { isPaused, isActive, isBreak, activeGoal } = useFocusSessionStore.getState()
    if (!isPaused && isActive) {
      const now = Date.now()
      pauseStartEpochRef.current = now
      useFocusSessionStore.setState({ isPaused: true, pauseStartEpoch: now })
      broadcastTaskbarTimer(
        true,
        true,
        isBreak,
        secondsRemainingRef.current,
        targetSecondsRef.current,
        activeGoal
      )
    }
  }, [broadcastTaskbarTimer, pauseStartEpochRef, secondsRemainingRef, targetSecondsRef])

  const runResume = useCallback(async () => {
    const { isPaused, isActive, isBreak, secondsRemaining, activeGoal } =
      useFocusSessionStore.getState()
    if (!isPaused) return

    if (secondsRemaining <= 0) {
      // Any session that reached 00:00 starts a fresh focus session when resumed
      await restartSessionRef.current()
      return
    }

    const now = Date.now()
    if (pauseStartEpochRef.current > 0) {
      const pauseDurationMs = now - pauseStartEpochRef.current
      const elapsedBeforePause = secondsElapsedRef.current
      // Under a minute of work is too short to log on its own, so it stays with the rest of the
      // session and the pause counts with its other pauses
      const isTooShortToLog = isActive && elapsedBeforePause > 0 && elapsedBeforePause < 60

      if (pauseDurationMs > MIN_BREAK_MS && !isTooShortToLog) {
        const inProgressGoals = (availableGoalsRef.current || []).filter(
          (g) => !g.deletedAt && g.status === 'in_progress'
        )
        const targetGoal = activeGoal ?? inProgressGoals[0]
        const elapsedSec = secondsElapsedRef.current
        const pauseStartMs = now - pauseDurationMs
        const workStartMs =
          Date.parse(startedAtRef.current ?? '') ||
          pauseStartMs - accumulatedPausedMsRef.current - elapsedSec * 1000
        // As when a session ends: the short pauses before this one join it as a single break
        const breakStartMs = Math.min(pauseStartMs, workStartMs + elapsedSec * 1000)

        if (isActive && elapsedSec >= 60) {
          const rounded = roundWorkedMinutes(
            elapsedSec,
            useFocusSessionStore.getState().roundingCarrySeconds
          )
          const loggedMinutes = Math.max(1, rounded.minutes)
          const workEndIso = new Date(breakStartMs).toISOString()
          const workStartIso = new Date(workStartMs).toISOString()
          const taskEntry: LogEntry = {
            id: crypto.randomUUID(),
            timestamp: workEndIso,
            text: targetGoal?.title ?? UNTITLED_SESSION,
            startedAt: workStartIso,
            endedAt: workEndIso,
            goalId: targetGoal?.id,
            goalTitle: targetGoal?.title,
            activityType: 'productive',
            durationMinutes: loggedMinutes,
            productiveMinutes: loggedMinutes
          }
          try {
            await window.api.logs.append(localDateStr(new Date(workStartIso)), taskEntry, false)
          } catch (err) {
            console.error('FocusSessionProvider: failed to log work before a pause:', err)
            toast.error(SAVE_FAILED, 'Time Not Saved')
            return
          }
          useFocusSessionStore.setState({ roundingCarrySeconds: rounded.carrySec })
          void logBreak(breakStartMs, now)
        } else {
          void logBreak(pauseStartMs, now)
        }

        accumulatedPausedMsRef.current = 0
        secondsElapsedRef.current = 0
        sessionStartEpochRef.current = now
        startedAtRef.current = new Date(now).toISOString()
        targetSecondsRef.current = secondsRemainingRef.current
        useFocusSessionStore.setState({ startedAt: startedAtRef.current, secondsElapsed: 0 })
      } else {
        accumulatedPausedMsRef.current += pauseDurationMs
      }
    }

    useFocusSessionStore.setState({ isPaused: false, pauseStartEpoch: 0 })
    if (isActive) {
      broadcastTaskbarTimer(
        true,
        false,
        isBreak,
        secondsRemainingRef.current,
        targetSecondsRef.current,
        activeGoal
      )
    }
  }, [
    availableGoalsRef,
    startedAtRef,
    sessionStartEpochRef,
    pauseStartEpochRef,
    accumulatedPausedMsRef,
    targetSecondsRef,
    secondsRemainingRef,
    secondsElapsedRef,
    restartSessionRef,
    broadcastTaskbarTimer,
    toast
  ])

  const isResumingRef = useRef(false)
  /** A second click while the first is still saving must not log the work again. */
  const resumeFocus = useCallback(async () => {
    if (isResumingRef.current) return
    isResumingRef.current = true
    try {
      await runResume()
    } finally {
      isResumingRef.current = false
    }
  }, [runResume])

  /** A check-in recorded the work so far, so the paused session goes on with the rest of its time. */
  const noteWorkOnPause = useCallback(() => {
    const {
      isActive,
      isPaused,
      isBreak,
      secondsRemaining,
      totalSeconds,
      roundingCarrySeconds,
      activeGoal
    } = useFocusSessionStore.getState()
    const pausedAt = pauseStartEpochRef.current
    if (!isActive || !isPaused || isBreak || secondsRemaining <= 0 || pausedAt <= 0) return
    const { carrySec } = roundWorkedMinutes(totalSeconds - secondsRemaining, roundingCarrySeconds)
    useFocusSessionStore.setState({
      roundingCarrySeconds: carrySec,
      startedAt: new Date(pausedAt).toISOString(),
      sessionStartEpoch: pausedAt,
      accumulatedPausedMs: 0,
      secondsElapsed: 0,
      totalSeconds: secondsRemaining,
      targetSeconds: secondsRemaining,
      sessionNote: ''
    })
    broadcastTaskbarTimer(true, true, false, secondsRemaining, secondsRemaining, activeGoal)
  }, [broadcastTaskbarTimer, pauseStartEpochRef])

  /** A check-in recorded the time since `startMs`, so the idle break ended there. */
  const noteIdleWork = useCallback(
    (startMs: number) => {
      const epoch = emptyInProgressStartEpochRef.current
      if (epoch <= 0 || !Number.isFinite(startMs)) return
      emptyInProgressStartEpochRef.current = Date.now()
      broadcastTaskbarTimer(false, false, false, 0, 0, null)
      void logBreak(epoch, startMs)
    },
    [broadcastTaskbarTimer, emptyInProgressStartEpochRef]
  )

  const togglePause = useCallback(() => {
    const { isPaused, isAfk } = useFocusSessionStore.getState()
    if (isAfk) {
      void restartSessionRef.current()
    } else if (isPaused) {
      void resumeFocus()
    } else {
      pauseFocus()
    }
  }, [pauseFocus, resumeFocus, restartSessionRef])

  return { logRunningBreak, pauseFocus, resumeFocus, noteWorkOnPause, noteIdleWork, togglePause }
}
