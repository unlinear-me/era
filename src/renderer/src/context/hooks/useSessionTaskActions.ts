import type React from 'react'
import { useCallback, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { localDateStr } from '@shared/date'
import { type LogEntry } from '@shared/types/log'
import { splitBreak } from '@shared/breaks'
import { roundWorkedMinutes } from '@shared/sessionWork'
import { logBreak } from '../../lib/breakLog'
import { formatMinutes } from '../../lib/utils'
import { type useToast } from '../../lib/useToast'
import { useFocusSessionStore } from '../focusSessionStore'
import { requestContinueAfter } from '../startRequests'

/** What time is logged as when its task is no longer known. */
export const UNTITLED_SESSION = 'Focus session'
export const SAVE_FAILED = 'Your session is kept. Please try again.'

/** The stretch of work a session that is ending logs, and the pause after it that is a break. */
interface SessionWork {
  startIso: string
  workEndIso: string
  /** Long enough to be kept. */
  shouldLog: boolean
  minutes: number
  carrySec: number
  pauseBreak: [startMs: number, endMs: number] | null
}

/** `elapsed` is the seconds worked, which leave out the session's pauses. */
function measureSessionWork(pauseStartEpoch: number, elapsed: number): SessionWork {
  const { startedAt, roundingCarrySeconds } = useFocusSessionStore.getState()
  const endMs = Date.now()
  const startIso = startedAt || new Date(endMs - elapsed * 1000).toISOString()
  const startMs = Date.parse(startIso)
  let workEndMs = endMs
  let pauseBreak: SessionWork['pauseBreak'] = null
  if (pauseStartEpoch > 0) {
    // Work ended when the pause began
    workEndMs = pauseStartEpoch
    pauseBreak = [pauseStartEpoch, endMs]
  } else if (endMs - (startMs + elapsed * 1000) >= 60_000) {
    // Pauses or delay occurred: work ended after active focus elapsed
    workEndMs = startMs + elapsed * 1000
    pauseBreak = [workEndMs, endMs]
  }
  const rounded = roundWorkedMinutes(elapsed, roundingCarrySeconds)
  return {
    startIso,
    workEndIso: new Date(workEndMs).toISOString(),
    shouldLog: elapsed >= 60,
    minutes: Math.max(1, rounded.minutes),
    carrySec: rounded.carrySec,
    pauseBreak
  }
}

function workEntry(work: SessionWork, goal: Task | null, title: string, note: string): LogEntry {
  return {
    id: crypto.randomUUID(),
    timestamp: work.workEndIso,
    text: title,
    startedAt: work.startIso,
    endedAt: work.workEndIso,
    goalId: goal?.id,
    goalTitle: goal?.title,
    note: note.trim() || undefined,
    activityType: 'productive',
    durationMinutes: work.minutes,
    productiveMinutes: work.minutes
  }
}

export interface UseSessionTaskActionsOptions {
  emptyInProgressStartEpochRef: React.MutableRefObject<number>
  secondsElapsedRef: React.MutableRefObject<number>
  pauseStartEpochRef: React.MutableRefObject<number>
  onUpdateDailyGoalRef: React.MutableRefObject<((goal: Task) => Promise<void> | void) | undefined>
  onDataRefreshRef: React.MutableRefObject<(() => Promise<void> | void) | undefined>
  resetSession: () => void
  playChime: (type: 'start' | 'break' | 'complete') => void
  toast: ReturnType<typeof useToast>
}

export interface UseSessionTaskActionsReturn {
  logEmptyInProgressBreak: () => Promise<void>
  /** Returns false when the time could not be saved; the session must then be kept. */
  logActiveTaskElapsed: (
    targetGoal: Task | null,
    mode: 'planned' | 'done' | 'deleted' | 'switch',
    options?: { submit?: boolean }
  ) => Promise<boolean>
  completeTask: (noteOverride?: string) => Promise<void>
}

export function useSessionTaskActions({
  emptyInProgressStartEpochRef,
  secondsElapsedRef,
  pauseStartEpochRef,
  onUpdateDailyGoalRef,
  onDataRefreshRef,
  resetSession,
  playChime,
  toast
}: UseSessionTaskActionsOptions): UseSessionTaskActionsReturn {
  const logEmptyInProgressBreak = useCallback(async (): Promise<void> => {
    const epoch = emptyInProgressStartEpochRef.current
    if (epoch <= 0) return
    emptyInProgressStartEpochRef.current = 0
    useFocusSessionStore.setState({ emptyInProgressStartEpoch: 0 })

    const now = Date.now()
    if (splitBreak(epoch, now).length > 0) {
      try {
        await logBreak(epoch, now)
        window.api.scheduler.submit()
        if (onDataRefreshRef.current) {
          await onDataRefreshRef.current()
        }
      } catch (err) {
        console.error('Failed to log break for time without in-progress tasks:', err)
      }
    }
  }, [emptyInProgressStartEpochRef, onDataRefreshRef])

  const logActiveTaskElapsed = useCallback(
    async (
      targetGoal?: Task | null,
      mode: 'planned' | 'done' | 'deleted' | 'switch' = 'switch',
      options?: { submit?: boolean }
    ): Promise<boolean> => {
      const { sessionNote, isBreak } = useFocusSessionStore.getState()
      if (isBreak) return true
      const title = targetGoal?.title ?? UNTITLED_SESSION

      const elapsed = Math.max(
        secondsElapsedRef.current,
        useFocusSessionStore.getState().secondsElapsed
      )
      const work = measureSessionWork(pauseStartEpochRef.current, elapsed)
      const { shouldLog, pauseBreak } = work

      if (shouldLog) {
        const loggedMins = work.minutes
        const entry = workEntry(work, targetGoal ?? null, title, sessionNote)

        try {
          await window.api.logs.append(localDateStr(new Date(work.startIso)), entry)
        } catch (err) {
          console.error('Failed to log active task elapsed time:', err)
          toast.error(SAVE_FAILED, 'Time Not Saved')
          return false
        }
        // A switch goes on with the same session
        useFocusSessionStore.setState({ roundingCarrySeconds: work.carrySec })
        pauseStartEpochRef.current = 0
        if (pauseBreak) await logBreak(...pauseBreak)
        if (options?.submit !== false) window.api.scheduler.submit()
        await onDataRefreshRef.current?.()
        toast.success(
          `Logged ${formatMinutes(loggedMins)} focus on "${title}".`,
          mode === 'done' ? 'Task Completed' : 'Focus Logged'
        )
        return true
      }
      pauseStartEpochRef.current = 0
      // The work is too short to keep, but the pause after it is still a break
      if (pauseBreak) await logBreak(...pauseBreak)
      if (elapsed > 0) {
        toast.info(`Focus on "${title}" under 1 minute discarded.`, 'Session Discarded')
      }
      return true
    },
    [toast, secondsElapsedRef, pauseStartEpochRef, onDataRefreshRef]
  )

  const isCompletingRef = useRef(false)
  const finishTask = useCallback(
    async (noteOverride?: string) => {
      const { activeGoal, sessionNote } = useFocusSessionStore.getState()
      if (!activeGoal) {
        if (await logActiveTaskElapsed(null, 'done')) resetSession()
        return
      }

      const elapsed = Math.max(
        secondsElapsedRef.current,
        useFocusSessionStore.getState().secondsElapsed
      )
      const endIso = new Date().toISOString()
      const work = measureSessionWork(pauseStartEpochRef.current, elapsed)
      const { shouldLog, pauseBreak } = work
      const completedMessage = shouldLog
        ? `"${activeGoal.title}" marked complete with ${formatMinutes(work.minutes)} logged.`
        : `"${activeGoal.title}" marked complete.`

      if (shouldLog) {
        const entry = workEntry(work, activeGoal, activeGoal.title, noteOverride ?? sessionNote)

        try {
          await window.api.logs.append(localDateStr(new Date(work.startIso)), entry)
        } catch (err) {
          console.error('Failed to append log on task completion:', err)
          toast.error(SAVE_FAILED, 'Time Not Saved')
          return
        }
        if (pauseBreak) await logBreak(...pauseBreak)
        window.api.scheduler.submit()
      } else if (pauseBreak) {
        await logBreak(...pauseBreak)
        window.api.scheduler.submit()
      }

      // Before the task changes, or the board would log the same time again
      resetSession()
      // Waits until the main process has ended the session too
      await window.api.scheduler.getStatus().catch(() => undefined)

      let markedDone = false
      if (onUpdateDailyGoalRef.current) {
        try {
          requestContinueAfter(activeGoal.id)
          await onUpdateDailyGoalRef.current({
            ...activeGoal,
            status: 'done',
            completedAt: endIso
          })
          markedDone = true
        } catch (err) {
          requestContinueAfter(null)
          console.error('Failed to update goal to done:', err)
        }
      }

      if (markedDone) {
        playChime('complete')
        toast.success(completedMessage, 'Task Completed')
      } else {
        // The session has already ended (and its time was logged), but the task itself is unchanged
        toast.error(
          shouldLog
            ? `Your time was logged, but "${activeGoal.title}" could not be marked complete. Please try again.`
            : `"${activeGoal.title}" could not be marked complete. Please try again.`,
          'Task Not Completed'
        )
      }

      if (onDataRefreshRef.current) {
        await onDataRefreshRef.current()
      }
    },
    [
      logActiveTaskElapsed,
      resetSession,
      playChime,
      toast,
      secondsElapsedRef,
      pauseStartEpochRef,
      onUpdateDailyGoalRef,
      onDataRefreshRef
    ]
  )

  /** A second click while the first is still saving must not log the time again. */
  const completeTask = useCallback(
    async (noteOverride?: string) => {
      if (isCompletingRef.current) return
      isCompletingRef.current = true
      try {
        await finishTask(noteOverride)
      } finally {
        isCompletingRef.current = false
      }
    },
    [finishTask]
  )

  return {
    logEmptyInProgressBreak,
    logActiveTaskElapsed,
    completeTask
  }
}
