import { useEffect } from 'react'
import { type SessionTimerPayload } from '@shared/types/session'
import { type Task } from '@shared/types/task'
import { useFocusSessionStore, applyAuthoritativeSession } from '../focusSessionStore'

export interface UseSessionHydrationOptions {
  defaultIntervalMinutesRef: React.MutableRefObject<number>
  availableGoalsRef: React.MutableRefObject<Task[] | undefined>
  pendingRestoredGoalRef: React.MutableRefObject<{ id?: string; title?: string } | null>
  hasSessionHydratedRef: React.MutableRefObject<boolean>
  setIsSessionHydrated: (val: boolean) => void
}

/**
 * Subscribes to authoritative session updates and hydrates in-flight focus session
 * from the Electron main process on boot or window refresh.
 */
export function useSessionHydration({
  defaultIntervalMinutesRef,
  availableGoalsRef,
  pendingRestoredGoalRef,
  hasSessionHydratedRef,
  setIsSessionHydrated
}: UseSessionHydrationOptions): void {
  useEffect(() => {
    const apply = (payload: SessionTimerPayload): void => {
      applyAuthoritativeSession(payload, {
        availableGoals: availableGoalsRef.current,
        defaultIntervalMinutes: defaultIntervalMinutesRef.current,
        pendingRestoredGoalRef
      })
    }

    useFocusSessionStore.setState({ isHydrated: false })
    window.api.session
      .getState()
      .then((savedState) => {
        if (savedState?.isActive) {
          apply(savedState)
        } else {
          useFocusSessionStore.setState({
            isHydrated: true,
            revision: savedState?.revision ?? 0
          })
        }
      })
      .catch((err) => {
        console.warn('useSessionHydration: Failed to get initial session state:', err)
        useFocusSessionStore.setState({ isHydrated: true })
      })
      .finally(() => {
        hasSessionHydratedRef.current = true
        setIsSessionHydrated(true)
      })

    const unsubscribe = window.api.session.onSessionUpdate((payload) => {
      if (payload) apply(payload)
    })
    return () => {
      unsubscribe?.()
    }
  }, [
    defaultIntervalMinutesRef,
    availableGoalsRef,
    pendingRestoredGoalRef,
    hasSessionHydratedRef,
    setIsSessionHydrated
  ])
}
