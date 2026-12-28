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

export type GoalType = 'work' | 'learning'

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
