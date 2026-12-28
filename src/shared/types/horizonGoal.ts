export const HORIZONS = [
  'week',
  'month',
  'quarter',
  'half_year',
  'year',
  'decade',
  'thirty_years',
  'life'
] as const
export type Horizon = (typeof HORIZONS)[number]

export const HORIZON_RANK: Record<Horizon, number> = {
  week: 1,
  month: 2,
  quarter: 3,
  half_year: 4,
  year: 5,
  decade: 6,
  thirty_years: 7,
  life: 8
}

export const HORIZON_LABELS: Record<Horizon, string> = {
  week: 'Week',
  month: 'Month',
  quarter: 'Quarter',
  half_year: 'Half-year',
  year: 'Year',
  decade: 'Decade',
  thirty_years: '30 Years',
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
