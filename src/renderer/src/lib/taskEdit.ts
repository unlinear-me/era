import { DEFAULT_SORT_ORDER, type GoalType, type Task, type TaskTier } from '@shared/types/task'
import { localDateStr } from '@shared/date'

/** The tasks in progress, top of the board first: the order every session start picks from. */
export function inProgressInBoardOrder(goals: readonly Task[]): Task[] {
  const order = (g: Task): number =>
    typeof g.sortOrder === 'number' ? g.sortOrder : DEFAULT_SORT_ORDER
  return goals
    .filter((g) => !g.deletedAt && g.status === 'in_progress')
    .sort((a, b) => order(a) - order(b) || (a.createdAt || '').localeCompare(b.createdAt || ''))
}

export interface TaskEditData {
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

export function isLearningTask(task: { groupTag?: string; goalType?: GoalType }): boolean {
  return task.groupTag?.trim().toLowerCase() === 'learning' || task.goalType === 'learning'
}

/** Moves a task to a group, or out of one. Leaving the learning group ends learning mode. */
export function assignGroup(goal: Task, groupTag?: string, groupColor?: string): Task {
  const isLearning = groupTag?.trim().toLowerCase() === 'learning'
  const wasLearning = goal.groupTag?.trim().toLowerCase() === 'learning'
  const isLeaving = wasLearning && !isLearning && !goal.recallTaskKind
  const goalType = isLearning ? 'learning' : isLeaving ? 'work' : goal.goalType
  return { ...goal, groupTag, groupColor: groupTag ? groupColor : undefined, goalType }
}

const CLEARABLE = [
  'note',
  'deadline',
  'groupTag',
  'groupColor',
  'badVersion',
  'worstVersion'
] as const

/** An update treats missing fields as unchanged, so fields without a value are sent as cleared. */
export function toUpdatePayload(goal: Task): Task {
  const payload = { ...goal }
  for (const key of CLEARABLE) payload[key] ??= ''
  return payload
}

/**
 * The task as it should be saved after an edit. It keeps its date, so its age and its day's
 * review stay right, unless it is made due today.
 */
export function applyTaskEdit(goal: Task, data: TaskEditData): Task {
  const today = localDateStr(new Date())
  const deadline = data.deadline ?? ''
  const isDueToday = deadline === today || deadline.startsWith(`${today}T`)
  return {
    ...goal,
    date: isDueToday ? today : goal.date,
    title: data.title,
    note: data.note ?? '',
    deadline,
    groupTag: data.groupTag?.trim() ?? '',
    groupColor: data.groupTag ? data.groupColor || goal.groupColor : '',
    goalType: isLearningTask(data) ? 'learning' : 'work',
    badVersion: data.badVersion !== undefined ? data.badVersion.trim() : (goal.badVersion ?? ''),
    worstVersion:
      data.worstVersion !== undefined ? data.worstVersion.trim() : (goal.worstVersion ?? ''),
    activeTier: data.activeTier ?? goal.activeTier
  }
}
