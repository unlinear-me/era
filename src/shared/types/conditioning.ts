export const CONDITIONING_CATEGORIES = [
  'money',
  'status',
  'belonging',
  'identity',
  'worthiness',
  'other'
] as const

export type ConditioningCategory = (typeof CONDITIONING_CATEGORIES)[number]

export const CONDITIONING_CATEGORY_LABELS: Record<ConditioningCategory, string> = {
  money: 'Money / Wealth',
  status: 'Status / Visibility',
  belonging: 'Belonging / Acceptance',
  identity: 'Identity',
  worthiness: 'Worthiness',
  other: 'Other'
}

export function isConditioningCategory(value: unknown): value is ConditioningCategory {
  return typeof value === 'string' && (CONDITIONING_CATEGORIES as readonly string[]).includes(value)
}

export interface ConditioningEntry {
  id: string
  /** The peak goal or scenario that triggered bodily resistance. */
  goalLabel: string
  /** The conditioned thought or introjection (e.g. "rich people are bad"). */
  thought: string
  /** Optional physical sensation noticed (e.g. "tight chest, urge to shrink"). */
  bodySignal?: string
  category: ConditioningCategory
  /** Optional grounded next physical action to take after labeling. */
  nextStep?: string
  /** Optional link to a horizon goal. */
  horizonGoalId?: string
  createdAt: string
}

export interface AddConditioningEntryPayload {
  goalLabel: string
  thought: string
  bodySignal?: string
  category: ConditioningCategory
  nextStep?: string
  horizonGoalId?: string
}
