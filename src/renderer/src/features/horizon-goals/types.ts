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
  thirty_years: {
    title: 'No goals for this 30-year span',
    description: 'Define long-arc milestones that guide your decades.'
  },
  decade: {
    title: 'No goals for this decade',
    description: 'Sketch a few 10-year arcs to give your years shape.'
  },
  year: {
    title: 'No goals for this year',
    description: 'Choose the outcomes that will make this year count.'
  },
  half_year: {
    title: 'No goals for this half-year',
    description: 'Shape your yearly outcomes into two focused 6-month chapters.'
  },
  quarter: {
    title: 'No goals for this quarter',
    description: 'Commit to the 3-month milestones that move this half-year forward.'
  },
  month: {
    title: 'No goals for this month',
    description: 'Break quarterly milestones into concrete monthly focus areas.'
  },
  week: {
    title: 'No goals for this week',
    description: 'Set 1–3 outcomes for this week and link daily tasks to them.'
  }
}

export const HORIZON_DISPLAY_ORDER: Horizon[] = [
  'life',
  'thirty_years',
  'decade',
  'year',
  'half_year',
  'quarter',
  'month',
  'week'
]
