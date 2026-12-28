export type StudyGroup = 'mad' | 'plain'

export type StudyIdea = {
  id: string
  title: string
  description: string
  questions: Array<{ question: string; key: string }>
}

export type StudyIdeaState = {
  ideaId: string
  group: StudyGroup
  secondsUsed: number
  lastStudiedAt?: string
  lastStudiedDay?: string
  quizDueDay?: string
  answers?: Array<{ questionIndex: number; said: string; answeredAt: string }>
}

export type StudyRecord = {
  id: string
  title: string
  limitSeconds: number
  createdAt: string
  firstGroup: StudyGroup
  ideas: StudyIdea[]
  states: StudyIdeaState[]
  quizOrder: string[]
  exportedAt?: string
}

export type StudySummary = {
  id: string
  title: string
  limitSeconds: number
  createdAt: string
  firstGroup: StudyGroup
  ideas: Array<{
    id: string
    title: string
    description: string
    group: StudyGroup
    secondsUsed: number
    remainingSeconds: number
    lastStudiedDay?: string
    quizDueDay?: string
    quizOpen: boolean
    quizCompleted: boolean
  }>
  totalIdeas: number
  completedQuizCount: number
  finished: boolean
}

export type StudyQuizItem = {
  ideaId: string
  title: string
  description: string
  questions: Array<{ questionIndex: number; question: string }>
}

export type ImportStudyResult =
  { success: true; study: StudySummary } | { success: false; canceled?: boolean; error: string }

export type StudyExportPreview = {
  studyId: string
  finished: boolean
  answersJson: string
  keyJson: string
}
