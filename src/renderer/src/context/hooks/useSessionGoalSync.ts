import { useEffect } from 'react'
import { type Task } from '@shared/types/task'
import { useFocusSessionStore } from '../focusSessionStore'

export interface UseSessionGoalSyncOptions {
  availableGoals?: Task[]
  pendingRestoredGoalRef: React.MutableRefObject<{ id?: string; title?: string } | null>
}

/**
 * Synchronizes the active session goal with incoming goal list updates
 * (e.g. edits, title changes, deletions, or restorations in the Kanban board).
 */
export function useSessionGoalSync({
  availableGoals,
  pendingRestoredGoalRef
}: UseSessionGoalSyncOptions): void {
  useEffect(() => {
    if (!availableGoals) return
    const currentActive = useFocusSessionStore.getState().activeGoal
    if (!currentActive && pendingRestoredGoalRef.current) {
      const { id, title } = pendingRestoredGoalRef.current
      const found = availableGoals.find((g) => (id ? g.id === id : g.title === title))
      if (found) {
        useFocusSessionStore.setState({ activeGoal: found })
        pendingRestoredGoalRef.current = null
        return
      }
    }
    if (!currentActive) return
    const matching = availableGoals.find((g) => g.id === currentActive.id)
    if (matching) {
      // Completing the task writes this copy back, so it must hold the latest of every field
      if (matching !== currentActive) useFocusSessionStore.setState({ activeGoal: matching })
    }
  }, [availableGoals, pendingRestoredGoalRef])
}
