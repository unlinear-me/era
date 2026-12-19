import {
  canBeParentHorizon,
  compareHorizons,
  formatPeriodLabel,
  getContainingPeriodKey
} from '@shared/horizonPeriod'
import { HORIZON_LABELS, type Horizon, type HorizonGoal } from '@shared/types/horizonGoal'

export interface ParentOption {
  goal: HorizonGoal
  isContainingPeriod: boolean
  periodLabel: string
  horizonLabel: string
}

/**
 * Returns non-deleted goals from strictly higher horizons that can serve as a parent,
 * sorted with containing-period matches first, then higher-nearest horizon first.
 */
export function getParentOptions(
  allGoals: HorizonGoal[],
  childHorizon: Horizon,
  childPeriodKey: string
): ParentOption[] {
  return allGoals
    .filter((g) => !g.deletedAt && canBeParentHorizon(childHorizon, g.horizon))
    .map((goal) => {
      const expectedKey = getContainingPeriodKey(childHorizon, childPeriodKey, goal.horizon)
      return {
        goal,
        isContainingPeriod: expectedKey === goal.periodKey,
        periodLabel: formatPeriodLabel(goal.horizon, goal.periodKey),
        horizonLabel: HORIZON_LABELS[goal.horizon]
      }
    })
    .sort((a, b) => {
      if (a.isContainingPeriod !== b.isContainingPeriod) {
        return a.isContainingPeriod ? -1 : 1
      }
      const hDiff = compareHorizons(a.goal.horizon, b.goal.horizon)
      if (hDiff !== 0) return hDiff
      return a.goal.title.localeCompare(b.goal.title)
    })
}

/** Builds a concise parent breadcrumb chip label, or null when unlinked or missing. */
export function getParentBreadcrumb(
  goal: HorizonGoal,
  byId: Map<string, HorizonGoal>
): { id: string; title: string; horizon: Horizon; periodKey: string } | null {
  if (!goal.parentGoalId) return null
  const parent = byId.get(goal.parentGoalId)
  if (!parent || parent.deletedAt) return null
  return {
    id: parent.id,
    title: parent.title,
    horizon: parent.horizon,
    periodKey: parent.periodKey
  }
}

/** Groups active horizon goals for display inside `HorizonLinkPicker`. */
export function groupGoalsForLinkPicker(
  allGoals: HorizonGoal[],
  currentKeys: Record<Horizon, string>
): { horizon: Horizon; label: string; goals: HorizonGoal[] }[] {
  const order: Horizon[] = ['week', 'month', 'year', 'decade', 'life']
  return order
    .map((horizon) => {
      const goals = allGoals
        .filter((g) => !g.deletedAt && g.horizon === horizon)
        .sort((a, b) => {
          const aCur = a.periodKey === currentKeys[horizon]
          const bCur = b.periodKey === currentKeys[horizon]
          if (aCur !== bCur) return aCur ? -1 : 1
          return b.periodKey.localeCompare(a.periodKey) || a.title.localeCompare(b.title)
        })
      return { horizon, label: HORIZON_LABELS[horizon], goals }
    })
    .filter((group) => group.goals.length > 0)
}
