import { createContext, useContext, type ReactNode } from 'react'
import { type Task, type GoalType, type TaskTier } from '@shared/types/task'
import { type ColumnId, type DragState, type HoverTarget, type GroupHoverTarget } from './types'
import type { ExistingGroup } from './hooks/useGoalsOrganize'

export interface GoalsContextType {
  // State
  dailyGoals: Task[]
  selectedGoalIds: Set<string>
  activeGoalId: string | null
  editingId: string | null
  groupByTag: boolean
  existingGroups: ExistingGroup[]
  drag: DragState | null
  hoverColumn: ColumnId | null
  hoverTarget: HoverTarget | null
  hoverGroupTarget: GroupHoverTarget | null

  // Card & Drag Actions
  onPointerDownCard: (e: React.PointerEvent, goal: Task, sourceCol: ColumnId) => void
  onPointerDownGroup?: (
    e: React.PointerEvent,
    groupTag: string,
    groupGoals: Task[],
    sourceCol: ColumnId,
    color?: string,
    isUntagged?: boolean
  ) => void
  setActiveGoalId: (id: string | null) => void
  toggleSelectGoal: (goalId: string, isShift: boolean, isSpace: boolean) => void
  selectSingle?: (goalId: string) => void
  startEdit: (goal: Task) => void
  handleSaveEdit: (
    goal: Task,
    data: {
      title: string
      note?: string
      deadline?: string
      groupTag?: string
      groupColor?: string
      goalType?: GoalType
      badVersion?: string
      worstVersion?: string
      activeTier?: TaskTier
    }
  ) => Promise<void>
  cancelEdit: () => void
  setContextMenu: (menu: { goal: Task; x: number; y: number } | null) => void
  moveGoal: (goal: Task, newStatus: Task['status']) => Promise<void>
  onUpdateGoal: (goal: Task) => Promise<void>
  onCarryToToday?: (goal: Task) => Promise<void>
  onRescheduleGoal?: (goal: Task, deadline?: string) => Promise<void>
  shouldIgnoreCardClick?: () => boolean
}

const GoalsContext = createContext<GoalsContextType | null>(null)

export function GoalsContextProvider({
  children,
  value
}: {
  children: ReactNode
  value: GoalsContextType
}): React.JSX.Element {
  return <GoalsContext.Provider value={value}>{children}</GoalsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useGoalsContext(): GoalsContextType | null {
  return useContext(GoalsContext)
}
