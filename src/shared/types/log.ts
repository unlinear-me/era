import type { Task } from './task'

export type ActivityType = 'productive' | 'break'

export type LogEntry = {
  id: string
  timestamp: string
  text: string
  startedAt?: string
  endedAt?: string
  goalId?: string
  goalTitle?: string
  goalIds?: string[]
  goalTitles?: string[]
  note?: string
  activityType?: ActivityType
  durationMinutes?: number
  productiveMinutes?: number
  updatedAt?: string
}

export type GoalBreakdown = {
  goalId: string
  title: string
  productiveMinutes: number
  logs: LogEntry[]
  status: 'planned' | 'in_progress' | 'done'
}

export type DayReviewData = {
  date: string
  goals: Task[]
  logs: LogEntry[]
  totalProductiveMinutes: number
  goalBreakdown: GoalBreakdown[]
  otherProductiveMinutes: number
  unclassifiedLogs: LogEntry[]
}

export type HeatmapBreakdown = {
  sessions: number
  completedGoals: number
  total: number
  focusMinutes: number
}

export type HeatmapData = Record<string, number | HeatmapBreakdown>

export type GetLogsPayload = {
  date: string
}

export type AppendLogPayload = {
  date: string
  entry: LogEntry
  isCheckIn?: boolean
}

export type GetDayReviewPayload = {
  date: string
  /**
   * Today is shown as its board, with overdue and in-progress tasks from other days. True counts
   * only the day's own tasks, as for any other day, so days can be compared.
   */
  ownTasksOnly?: boolean
}
