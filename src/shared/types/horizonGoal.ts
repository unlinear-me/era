export const HORIZONS = ['week', 'month', 'year', 'decade', 'life'] as const
export type Horizon = (typeof HORIZONS)[number]

export const HORIZON_RANK: Record<Horizon, number> = {
  week: 1,
  month: 2,
  year: 3,
  decade: 4,
  life: 5
}

export const HORIZON_LABELS: Record<Horizon, string> = {
  week: 'Week',
  month: 'Month',
  year: 'Year',
  decade: 'Decade',
  life: 'Life'
}

export type HorizonGoalStatus = 'planned' | 'in_progress' | 'done'

export interface HorizonGoal {
  id: string
  horizon: Horizon
  periodKey: string
  title: string
  note?: string
  status: HorizonGoalStatus
  parentGoalId?: string
  groupTag?: string
  groupColor?: string
  sortOrder?: number
  carriedFromPeriod?: string
  carriedToPeriod?: string
  carriedFromGoalId?: string
  createdAt: string
  completedAt?: string
  reopenedAt?: string
  restoredAt?: string
  updatedAt?: string
  deletedAt?: string
}

export interface HorizonGoalRollup {
  directChildrenTotal: number
  directChildrenDone: number
  linkedTasksTotal: number
  linkedTasksDone: number
  loggedMinutes: number
}

export interface HorizonGoalWithRollup extends HorizonGoal {
  rollup: HorizonGoalRollup
}

export interface GetHorizonGoalsPayload {
  horizon: Horizon
  periodKey: string
}

export interface AddHorizonGoalPayload {
  horizon: Horizon
  periodKey: string
  title: string
  note?: string
  status?: HorizonGoalStatus
  parentGoalId?: string
  groupTag?: string
  groupColor?: string
  sortOrder?: number
}

export interface UpdateHorizonGoalPayload {
  goal: HorizonGoal
}

export interface DeleteHorizonGoalPayload {
  goalId: string
}

export interface RestoreHorizonGoalPayload {
  goalId: string
}

export interface HardDeleteHorizonGoalPayload {
  goalId: string
}

export interface CarryHorizonGoalPayload {
  goalId: string
  toPeriodKey: string
}

export interface ReopenHorizonGoalPayload {
  goalId: string
  status?: Exclude<HorizonGoalStatus, 'done'>
}

export interface LinkTaskHorizonPayload {
  taskId: string
  horizonGoalId: string | null
}
