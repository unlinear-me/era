import { useEffect, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { inProgressInBoardOrder } from '../../lib/taskEdit'
import { useFocusSessionStore } from '../focusSessionStore'
import {
  requestContinueAfter,
  requestStart,
  takeContinueRequest,
  takeStartRequests
} from '../startRequests'

export interface UseSessionInProgressSyncOptions {
  availableGoals?: Task[]
  isSessionHydrated: boolean
  emptyInProgressStartEpochRef: React.MutableRefObject<number>
  secondsRemainingRef: React.MutableRefObject<number>
  targetSecondsRef: React.MutableRefObject<number>
  startFocus: (goal?: Task | null) => Promise<void>
  logActiveTaskElapsed: (
    targetGoal: Task | null,
    mode: 'planned' | 'done' | 'deleted' | 'switch'
  ) => Promise<boolean>
  resetSession: () => void
  broadcastTaskbarTimer: (
    active: boolean,
    paused: boolean,
    isBreakSession: boolean,
    remainingSec: number,
    totalSec: number,
    goal?: Task | null
  ) => void
  logEmptyInProgressBreak: () => Promise<void>
}

/**
 * Synchronizes the running session timer with the user's active tasks on the Kanban board:
 * 1. A task the user moves to "in_progress" on this device starts the timer when none is running.
 *    Changes that arrive by sync never start it.
 * 2. Switching, completing, moving to planned, or deleting cleanly updates/starts the timer.
 * 3. When in-progress becomes empty (0 tasks), the timer stops and counts time as a break.
 */
export function useSessionInProgressSync({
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
}: UseSessionInProgressSyncOptions): void {
  const isSyncingInProgressRef = useRef(false)
  const hasPendingSyncRef = useRef(false)
  const latestAvailableGoalsRef = useRef(availableGoals)
  latestAvailableGoalsRef.current = availableGoals
  const previousGoalsMapRef = useRef<Map<string, Task['status']>>(new Map())
  const hasInitializedGoalsRef = useRef(false)

  useEffect(() => {
    latestAvailableGoalsRef.current = availableGoals
    if (!availableGoals || !isSessionHydrated) return

    /**
     * Time without a task in progress is a break, unless a session records it already. A focus
     * session restored without a task keeps running: ending it here would leave the main window
     * counting while the main process and the widget show a break.
     */
    const startIdleBreak = (): void => {
      if (emptyInProgressStartEpochRef.current > 0 || useFocusSessionStore.getState().isActive) {
        return
      }
      const now = Date.now()
      emptyInProgressStartEpochRef.current = now
      useFocusSessionStore.setState({ emptyInProgressStartEpoch: now })
      broadcastTaskbarTimer(false, false, false, 0, 0, null)
    }

    const syncTimerWithInProgressTasks = async (): Promise<void> => {
      if (isSyncingInProgressRef.current) {
        hasPendingSyncRef.current = true
        return
      }
      isSyncingInProgressRef.current = true

      try {
        do {
          hasPendingSyncRef.current = false
          const currentGoals = latestAvailableGoalsRef.current
          if (!currentGoals || !isSessionHydrated) break

          const inProgressGoals = inProgressInBoardOrder(currentGoals)

          const state = useFocusSessionStore.getState()
          const inProgressIds = inProgressGoals.map((g) => g.id)
          const requested = takeStartRequests(inProgressIds)
          const continuedAfterId = takeContinueRequest(inProgressIds)
          const shouldContinue = continuedAfterId !== null
          /**
           * A save failed: what the user asked for waits for the next change, which retries.
           * `continue` below only loops again when such a change arrived during the save.
           */
          const putBackIntents = (): void => {
            requested.forEach(requestStart)
            if (continuedAfterId !== null) requestContinueAfter(continuedAfterId)
          }
          const prevMap = previousGoalsMapRef.current
          const hadInProgressBefore = Array.from(prevMap.values()).some((s) => s === 'in_progress')

          const commitStateMaps = (): void => {
            const nextMap = new Map<string, Task['status']>()
            for (const g of currentGoals) {
              if (!g.deletedAt) {
                nextMap.set(g.id, g.status)
              }
            }
            previousGoalsMapRef.current = nextMap
          }

          // On initial render when availableGoals is first provided
          if (!hasInitializedGoalsRef.current) {
            hasInitializedGoalsRef.current = true
            if (inProgressGoals.length > 0) {
              // Opening the app is not work: the user starts the session
            } else {
              startIdleBreak()
            }
            commitStateMaps()
            continue
          }

          // Check if user accidentally moved a task to completed and dragged/moved it back to in progress
          const reopenedToInProgress = inProgressGoals.find(
            (g) => prevMap.get(g.id) === 'done' && requested.has(g.id)
          )
          if (reopenedToInProgress) {
            if (emptyInProgressStartEpochRef.current > 0) {
              await logEmptyInProgressBreak()
            }
            await startFocus(reopenedToInProgress)
            commitStateMaps()
            continue
          }

          // When in-progress section becomes empty (0 tasks)
          if (hadInProgressBefore && inProgressGoals.length === 0) {
            const tracked =
              state.activeGoal ?? currentGoals.find((g) => prevMap.get(g.id) === 'in_progress')
            if (state.isActive && !state.isBreak) {
              const currentGoal = currentGoals.find((g) => g.id === tracked?.id)
              const mode =
                !currentGoal || currentGoal.deletedAt
                  ? 'deleted'
                  : currentGoal.status === 'done'
                    ? 'done'
                    : 'planned'
              // Not saved: kept, and tried again with the next change, also one made meanwhile
              if (!(await logActiveTaskElapsed(tracked ?? null, mode))) {
                putBackIntents()
                continue
              }
              resetSession()
            }
            startIdleBreak()
            commitStateMaps()
            continue
          }

          // When no focus session is running (idle, or on a break): start the task the user just
          // put in progress, or the next one after completing a task. Starting ends the break.
          if (!state.isActive || state.isBreak) {
            const toStart =
              inProgressGoals.find(
                (g) => requested.has(g.id) && prevMap.get(g.id) !== 'in_progress'
              ) ?? (shouldContinue ? inProgressGoals[0] : undefined)
            if (toStart) {
              if (emptyInProgressStartEpochRef.current > 0) {
                await logEmptyInProgressBreak()
              }
              await startFocus(toStart)
            }
            commitStateMaps()
            continue
          }

          // When session IS active:
          const currentGoal = state.activeGoal
          if (currentGoal) {
            const currentInGoals = currentGoals.find((g) => g.id === currentGoal.id)
            const activeTaskWasInProgress = Boolean(
              currentGoal.status === 'in_progress' || prevMap.get(currentGoal.id) === 'in_progress'
            )
            const isDeleted = !currentInGoals || Boolean(currentInGoals.deletedAt)

            // Carried to another day: the session goes on with the copy, which takes over its time
            const carriedCopy = isDeleted
              ? inProgressGoals.find((g) => g.carriedFromGoalId === currentGoal.id)
              : undefined
            if (carriedCopy) {
              useFocusSessionStore.setState({ activeGoal: carriedCopy })
              commitStateMaps()
              continue
            }

            const isDone = currentInGoals?.status === 'done'
            const isPlanned = currentInGoals?.status === 'planned'

            if (activeTaskWasInProgress && (isDeleted || isDone || isPlanned)) {
              const mode = isDeleted ? 'deleted' : isDone ? 'done' : 'planned'
              if (!(await logActiveTaskElapsed(currentGoal, mode))) {
                putBackIntents()
                continue
              }
              resetSession()

              // If another in-progress task exists, auto-start timer on top-most remaining task
              if (inProgressGoals.length > 0) {
                if (emptyInProgressStartEpochRef.current > 0) {
                  await logEmptyInProgressBreak()
                }
                await startFocus(inProgressGoals[0])
              } else {
                startIdleBreak()
              }
              commitStateMaps()
              continue
            }
          }

          if (state.isActive && !state.isBreak) {
            const isTracked = inProgressGoals.some((g) => g.id === state.activeGoal?.id)
            const toSwitchTo = inProgressGoals.find((g) => requested.has(g.id))
            if (toSwitchTo && !isTracked && state.activeGoal) {
              await startFocus(toSwitchTo)
            } else if (inProgressGoals.length > 0 && !isTracked && !state.activeGoal) {
              useFocusSessionStore.setState({ activeGoal: inProgressGoals[0] })
              broadcastTaskbarTimer(
                true,
                state.isPaused,
                state.isBreak,
                secondsRemainingRef.current,
                targetSecondsRef.current,
                inProgressGoals[0]
              )
            }
          }
          commitStateMaps()
        } while (hasPendingSyncRef.current)
      } finally {
        isSyncingInProgressRef.current = false
      }
    }

    void syncTimerWithInProgressTasks()
  }, [
    availableGoals,
    isSessionHydrated,
    startFocus,
    logActiveTaskElapsed,
    resetSession,
    broadcastTaskbarTimer,
    logEmptyInProgressBreak,
    emptyInProgressStartEpochRef,
    secondsRemainingRef,
    targetSecondsRef
  ])
}
