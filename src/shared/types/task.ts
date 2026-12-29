import type { RecallTaskKind } from './learning'

export const SORT_OPTIONS = [
  'manual',
  'alpha-asc',
  'alpha-desc',
  'due-date',
  'newest',
  'oldest'
] as const
export type SortOption = (typeof SORT_OPTIONS)[number]

/** The colors a group can have; the learning ones belong to learning tasks. */
export const GROUP_COLOR_IDS = [
  'blue',
  'cobalt',
  'cyan',
  'teal',
  'indigo',
  'lavender',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'plum',
  'peach',
  'orange',
  'copper',
  'slate',
  'zinc',
  'learning-red',
  'learning-yellow',
  'learning-green'
] as const
export type GroupColorId = (typeof GROUP_COLOR_IDS)[number]

export function isGroupColorId(value: unknown): value is GroupColorId {
  return typeof value === 'string' && (GROUP_COLOR_IDS as readonly string[]).includes(value)
}

export const DEFAULT_SORT_ORDER = 1000000000

export const GOAL_TYPE_VALUES = ['work', 'learning'] as const
export type GoalType = (typeof GOAL_TYPE_VALUES)[number]

export const TASK_TIERS = ['ideal', 'bad', 'worst'] as const
export type TaskTier = (typeof TASK_TIERS)[number]

export const TASK_TIER_LABELS: Record<TaskTier, string> = {
  ideal: 'Ideal',
  bad: 'Bad day',
  worst: 'Worst day'
}

export function isTaskTier(value: unknown): value is TaskTier {
  return typeof value === 'string' && (TASK_TIERS as readonly string[]).includes(value)
}

export function hasTaskFallbacks(task: { badVersion?: string; worstVersion?: string }): boolean {
  return Boolean(task.badVersion?.trim() || task.worstVersion?.trim())
}

export function getTaskTierTitle(
  task: { title: string; badVersion?: string; worstVersion?: string; activeTier?: TaskTier },
  tier: TaskTier = task.activeTier ?? 'ideal'
): string {
  if (tier === 'bad' && task.badVersion?.trim()) return task.badVersion.trim()
  if (tier === 'worst' && task.worstVersion?.trim()) return task.worstVersion.trim()
  return task.title
}

export type Task = {
  id: string
  date: string
  effectiveDate?: string
  title: string
  status: 'planned' | 'in_progress' | 'done'
  deadline?: string
  createdAt: string
  completedAt?: string
  carriedFromDate?: string
  carriedToDate?: string
  carriedFromGoalId?: string
  note?: string
  groupTag?: string
  groupColor?: string
  sortOrder?: number
  goalType?: GoalType
  updatedAt?: string
  deletedAt?: string
  restoredAt?: string
  /** When a completed task was last reopened, so sync does not restore the completion. */
  reopenedAt?: string
  recallTopicId?: string
  recallTaskKind?: RecallTaskKind
  /** Optional link to a higher-horizon goal (`week`, `month`, `year`, `decade`, `life`). */
  horizonGoalId?: string
  /** Optional smaller fallback for low-energy / bad days (All-or-Nothing antidote). */
  badVersion?: string
  /** Optional smallest possible step for worst days (All-or-Nothing antidote). */
  worstVersion?: string
  /** Which version of the task is active or was completed (`ideal` when omitted). */
  activeTier?: TaskTier
  /** Derived when the board is read, never stored. */
  postponedCount?: number
}

export type GetGoalsPayload = {
  date: string
}

export type AddGoalPayload = {
  date: string
  title: string
  status?: 'planned' | 'in_progress' | 'done'
  deadline?: string
  note?: string
  groupTag?: string
  groupColor?: string
  sortOrder?: number
  goalType?: GoalType
  recallTopicId?: string
  recallTaskKind?: RecallTaskKind
  horizonGoalId?: string
  badVersion?: string
  worstVersion?: string
  activeTier?: TaskTier
}

export type UpdateGoalPayload = {
  date: string
  goal: Task
}

export type UpdateGoalsPayload = {
  goals: Task[]
}

export type DeleteGoalPayload = {
  goalId: string
}

export type DeleteGoalsPayload = {
  goalIds: string[]
}

export type RestoreGoalPayload = {
  goalId: string
}

export type RestoreGoalsPayload = {
  goalIds: string[]
}

export type HardDeleteGoalPayload = {
  goalId: string
}

export type CarryGoalPayload = {
  fromDate: string
  toDate: string
  goalId: string
}

export type ReopenGoalPayload = {
  goalId: string
  toDate: string
  /** A title the user refined before going on with the task. */
  title?: string
}

export type CarryGoalsPayload = {
  fromDate: string
  toDate: string
  goalIds: string[]
}

export type SetGroupColorPayload = {
  tag: string
  color: string
  /** False only records the group's color: tasks keep theirs, and are not uploaded again. */
  recolorTasks: boolean
}

export type DeleteGroupColorPayload = {
  tag: string
}

export type RenameGroupPayload = {
  oldTag: string
  /** Empty to take every open task out of the group. */
  newTag: string
  newColor?: string
}
