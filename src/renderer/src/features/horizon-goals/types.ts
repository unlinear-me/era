import type { Horizon, HorizonGoalStatus } from '@shared/types/horizonGoal'

export type HorizonNavigationTarget = {
  horizon: Horizon
  periodKey: string
  goalId?: string
}

export interface HorizonGoalFormValues {
  title: string
  note?: string
  status: HorizonGoalStatus
  parentGoalId?: string
  groupTag?: string
  groupColor?: string
}

export const HORIZON_EMPTY_COPY: Record<Horizon, { title: string; description: string }> = {
  life: {
    title: 'No life goals yet',
    description: 'Capture the enduring directions that anchor decades, years, and daily work.'
  },
  decade: {
    title: 'No goals for this decade',
    description: 'Sketch a few 10-year arcs to give your years shape.'
  },
  year: {
    title: 'No goals for this year',
    description: 'Choose the outcomes that will make this year count.'
  },
  month: {
    title: 'No goals for this month',
    description: 'Break yearly milestones into concrete monthly focus areas.'
  },
  week: {
    title: 'No goals for this week',
    description: 'Set 1–3 outcomes for this week and link daily tasks to them.'
  }
}

export const HORIZON_DISPLAY_ORDER: Horizon[] = ['life', 'decade', 'year', 'month', 'week']
