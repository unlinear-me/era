export type LearningStage = 1 | 2 | 3
export type LearningRevisionStatus = 'pending' | 'scheduled' | 'completed' | 'skipped'
export type LearningTrackStatus = 'active' | 'mastered' | 'paused' | 'deleted'

export type LearningTrack = {
  id: string
  title: string
  originalGoalId?: string
  originDate: string
  currentStage: number // 1 (Day 1), 2 (Day 7), 3 (Day 30), 4 (Mastered)
  status: LearningTrackStatus

  // Stage 1 (1st Day)
  day1Date: string
  day1Status: LearningRevisionStatus
  day1GoalId?: string
  day1CompletedAt?: string

  // Stage 2 (7th Day)
  day7Date: string
  day7Status: LearningRevisionStatus
  day7GoalId?: string
  day7CompletedAt?: string

  // Stage 3 (30th Day)
  day30Date: string
  day30Status: LearningRevisionStatus
  day30GoalId?: string
  day30CompletedAt?: string

  note?: string
  createdAt: string
  updatedAt?: string
  deletedAt?: string
}
