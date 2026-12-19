import type React from 'react'
import { useEffect } from 'react'
import { type Task } from '@shared/types/task'
import { inProgressInBoardOrder } from '../../lib/taskEdit'
import { type useToast } from '../../lib/useToast'
import { useFocusSessionStore } from '../focusSessionStore'

export interface UseSessionQuickActionsOptions {
  startAfkBreak: (startEpoch?: number) => Promise<void>
  restartSession: () => Promise<void>
  snoozeSession: () => Promise<void>
  togglePause: () => void
  pauseFocus: () => void
  resumeFocus: () => void | Promise<void>
  noteWorkOnPause: () => void
  noteIdleWork: (startMs: number) => void
  startFocus: (goal?: Task | null, durationMinutes?: number) => Promise<void>
  availableGoalsRef: React.MutableRefObject<Task[] | undefined>
  onDataRefreshRef: React.MutableRefObject<(() => Promise<void> | void) | undefined>
  toast: ReturnType<typeof useToast>
}

export function useSessionQuickActions({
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
}: UseSessionQuickActionsOptions): void {
  // Listen to remote toggle pause events from desktop widget
  useEffect(() => {
    const cleanup = window.api.session.onTogglePause(() => {
      const state = useFocusSessionStore.getState()
      if (state.isActive) {
        togglePause()
      } else {
        // Only a task the user moved to in progress is started; planned tasks stay put
        const [targetGoal] = inProgressInBoardOrder(availableGoalsRef.current || [])
        if (!targetGoal) {
          toast.info('Move a task to in progress to start focusing.', 'No In-Progress Tasks')
          return
        }
        startFocus(targetGoal).catch((err) =>
          console.error('FocusSessionProvider: Failed to start focus on toggle pause:', err)
        )
      }
    })
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  }, [togglePause, startFocus, availableGoalsRef, toast])

  // Listen to remote quick action events from system tray
  useEffect(() => {
    const cleanup = window.api.session.onQuickAction((action, payload) => {
      switch (action) {
        case 'start-afk-break': {
          const epochNum = payload ? parseInt(payload, 10) : undefined
          startAfkBreak(epochNum).catch((err) =>
            console.error('FocusSessionProvider: Failed to start AFK break:', err)
          )
          break
        }
        case 'restart-session':
          restartSession().catch((err) =>
            console.error('FocusSessionProvider: Failed to restart session:', err)
          )
          break
        case 'snooze': {
          // Dismissing a check-in must not disturb a session that is still running
          const state = useFocusSessionStore.getState()
          if (!state.isActive || !state.isPaused || state.isBreak) break
          if (state.secondsRemaining > 0) break
          snoozeSession().catch((err) =>
            console.error('FocusSessionProvider: Failed to snooze session:', err)
          )
          break
        }
        case 'work-noted':
          if (useFocusSessionStore.getState().isActive) noteWorkOnPause()
          else if (payload) noteIdleWork(parseInt(payload, 10))
          if (onDataRefreshRef.current) {
            void onDataRefreshRef.current()
          }
          break
        case 'pause': {
          const state = useFocusSessionStore.getState()
          if (state.isActive && !state.isPaused) pauseFocus()
          break
        }
        case 'resume': {
          const state = useFocusSessionStore.getState()
          if (state.isActive && state.isPaused) {
            void resumeFocus()
          }
          break
        }
      }
    })
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  }, [
    togglePause,
    startFocus,
    restartSession,
    snoozeSession,
    toast,
    pauseFocus,
    resumeFocus,
    noteWorkOnPause,
    noteIdleWork,
    startAfkBreak,
    availableGoalsRef,
    onDataRefreshRef
  ])
}
