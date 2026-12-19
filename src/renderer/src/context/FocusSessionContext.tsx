import { createContext, useContext } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { type Task } from '@shared/types/task'
import { useFocusSessionStore } from './focusSessionStore'

export interface FocusSessionActions {
  startFocus: (goal?: Task | null, durationMinutes?: number) => Promise<void>
  togglePause: () => void
  addMinutes: (mins: number) => void
  completeTask: (noteOverride?: string) => Promise<void>
}

export const FocusSessionActionsContext = createContext<FocusSessionActions | null>(null)

export interface FocusSessionProviderProps {
  children: React.ReactNode
  onUpdateDailyGoal?: (goal: Task) => Promise<void>
  onDataRefresh?: () => Promise<void>
  availableGoals?: Task[]
  defaultIntervalMinutes?: number
}

export function useFocusSessionActions(): FocusSessionActions {
  const ctx = useContext(FocusSessionActionsContext)
  if (!ctx) {
    throw new Error('useFocusSessionActions must be used within a FocusSessionProvider')
  }
  return ctx
}

export function useFocusSessionState(): {
  isActive: boolean
  isPaused: boolean
  isBreak: boolean
  activeGoal: Task | null
} {
  return useFocusSessionStore(
    useShallow((s) => ({
      isActive: s.isActive,
      isPaused: s.isPaused,
      isBreak: s.isBreak,
      activeGoal: s.activeGoal
    }))
  )
}
