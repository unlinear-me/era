import type { Task, GoalType } from '@shared/types/task'
import type { getGroupTheme } from '@/lib/groupTheme'
import type { AmbiguityGateConfig } from '@/hooks/useGoalOperations'

export interface ColumnGroup {
  tag: string
  isUntagged: boolean
  goals: Task[]
  colorTheme: ReturnType<typeof getGroupTheme>
}

export type ColumnId = 'planned' | 'in_progress' | 'done'

type DragType = 'card' | 'group' | 'multi'

export type HoverTarget =
  | {
      type: 'card'
      targetGoalId: string
      position: 'before' | 'after'
      col: ColumnId
      groupTag?: string
      groupColor?: string
    }
  | {
      type: 'group'
      groupTag: string
      isUntagged: boolean
      col: ColumnId
      groupColor?: string
    }
  | {
      type: 'column'
      col: ColumnId
    }

export type GroupHoverTarget =
  | {
      type: 'group'
      targetGroupTag: string
      isUntagged: boolean
      col: ColumnId
      position: 'before' | 'after'
    }
  | {
      type: 'column'
      col: ColumnId
    }

export interface DragState {
  type: DragType
  payload: {
    id?: string
    title: string
    groupTag?: string
    groupColor?: string
    count?: number
    sourceGoalIds?: string[]
    isUntagged?: boolean
  }
  sourceCol: ColumnId
  originX: number
  originY: number
  x: number
  y: number
  active: boolean
}

export type { SortOption } from '@shared/types/task'

export const DRAG_THRESHOLD = 8

export interface ColumnDef {
  id: ColumnId
  label: string
  accent: string
  hoverRing: string
  status: Task['status']
}

export const COLUMNS: ColumnDef[] = [
  {
    id: 'planned',
    label: 'Planned',
    accent: 'bg-muted-foreground/60',
    hoverRing: 'ring-ring/30 border-ring/40',
    status: 'planned'
  },
  {
    id: 'in_progress',
    label: 'In progress',
    accent: 'bg-apple-green',
    hoverRing: 'ring-apple-green/30 border-apple-green/40',
    status: 'in_progress'
  },
  {
    id: 'done',
    label: 'Completed',
    accent: 'bg-foreground',
    hoverRing: 'ring-ring/30 border-ring/40',
    status: 'done'
  }
]

export interface GoalsPanelProps {
  dailyGoals: Task[]
  onAddDailyGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
  onUpdateDailyGoal: (goal: Task) => Promise<void>
  onUpdateDailyGoals?: (goals: Task[]) => Promise<void>
  onDeleteDailyGoal?: (goal: Task) => Promise<void>
  onDeleteDailyGoals?: (goals: Task[]) => Promise<void>
  onGoalRestored?: (goal: Task) => void
  onCarryDailyGoal?: (goal: Task) => Promise<void>
  triggerAdd?: number
  onResetTriggerAdd?: () => void
  isActive?: boolean
  onNavigateToToday?: () => void
  onOpenShortcuts?: () => void
  onOpenCustomizeShortcuts?: () => void
  onOpenAmbiguityGate?: (config: Omit<AmbiguityGateConfig, 'isOpen'>) => void
}
