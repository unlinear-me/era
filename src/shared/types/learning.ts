export type LearningSource = 'era' | 'mad'
export type LearningItemStatus = 'active' | 'paused'
export type RecallTaskKind = 'recall' | 'fix' | 'lesson' | 'mission'
export type LearningQuestionMode = 'type' | 'do'
export type LearningReviewKind = 'direct' | 'retry' | 'implied' | 'taught' | 'regrade'
export type LearningReviewResult = 'pass' | 'miss'
export type LearningOfferKind = 'lesson' | 'mission'

export type LearningItem = {
  id: string
  source: LearningSource
  topicId: string
  topicTitle: string
  conceptRef?: string
  title: string
  originalGoalId?: string
  note?: string
  startAt: string
  startStep: 1 | 2 | 3 | 4 | 5
  startDue: string
  status: LearningItemStatus
  // Computed from learning_reviews; stored only for fast due queries, never synced
  step: 1 | 2 | 3 | 4 | 5
  dueDate: string
  missStreak: number
  lastMissDay?: string
  sureMiss: boolean
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export type LearningQuestion = {
  id: string
  itemId: string
  question: string
  answerKey: string
  why?: string
  mode: LearningQuestionMode
  seconds?: number
  flaggedAt?: string
  createdAt: string
  updatedAt: string
}

export type LearningReview = {
  id: string
  itemId: string
  questionId?: string
  question?: string
  answerKey?: string
  at: string
  day: string
  kind: LearningReviewKind
  result?: LearningReviewResult
  regradeOf?: string
  said?: string
  hints?: number
  sure?: boolean
  mode: LearningQuestionMode
  seconds?: number
  source: LearningSource
}

export type LearningOffer = {
  id: string
  topicId: string
  kind: LearningOfferKind
  title: string
  task?: string
  ask?: string
  minutes?: number
  goalId?: string
  hiddenOn?: string
  report?: string
  doneAt?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export type RecallPromptItem = {
  item: LearningItem
  questionId?: string
  question: string
  answerKey: string
  why?: string
  mode: LearningQuestionMode
  seconds?: number
  hasNote: boolean
  /** True when this is a retry attempt after a miss earlier in the same session. */
  isRetry: boolean
  /** True when the learner can skip this question because it came from MAD (Bad question). */
  canFlagQuestion: boolean
  /** True when the learner can skip this do-it question with "Can't do this now". */
  canSkipDoIt: boolean
  /** Learner's own check-in notes from logs, labelled separately from the task note. */
  checkInNotes?: string
}

export type RecallSessionAnswer = {
  reviewId: string
  itemId: string
  title: string
  result: LearningReviewResult
  said?: string
  sure?: boolean
  retry: boolean
  canChangeMark: boolean
}

export type RecallSessionData = {
  goalId: string
  topicId: string
  topicTitle: string
  isMadTopic: boolean
  items: RecallPromptItem[]
  answers: RecallSessionAnswer[]
  remainingCount: number
  /** Offer to display once every item in this session is complete. */
  offer: LearningOffer | null
}

export type SubmitRecallPayload = {
  id: string
  goalId: string
  itemId: string
  questionId?: string
  question?: string
  answerKey?: string
  said?: string
  sure?: boolean
  result: LearningReviewResult
  seconds?: number
  retry: boolean
  mode?: LearningQuestionMode
}

export type ChangeRecallMarkPayload = {
  reviewId: string
  result: LearningReviewResult
}

export type FlagRecallQuestionPayload = {
  goalId: string
  itemId: string
  questionId: string
}

export type SkipDoItQuestionPayload = {
  goalId: string
  itemId: string
  questionId: string
}

export type SaveRecallNotePayload = {
  itemId: string
  note: string
}

export type SetRecallTopicPausedPayload = {
  topicId: string
  paused: boolean
}

export type PausedRecallTopic = {
  topicId: string
  topicTitle: string
  source: LearningSource
}

export type PlanLearningOfferPayload = {
  offerId: string
  day: string
}

export type SaveMissionReportPayload = {
  offerId: string
  report: string
}

export type StillKnownEvidence = {
  itemId: string
  title: string
  topicTitle: string
  at: string
  day: string
  gapDays: number
  question: string
  answerKey: string
  said?: string
  mode: LearningQuestionMode
  result: LearningReviewResult
}

export type StillKnownIdea = {
  itemId: string
  title: string
  conceptRef?: string
  day: string
  gapDays: number
  mode: LearningQuestionMode
}

export type StillKnownTopic = {
  topicId: string
  topicTitle: string
  source: LearningSource
  ideas: StillKnownIdea[]
  minutesSpent: number
  recall14Count: number
  recall14Pass: number
  recall14Rate: number | null
  sureCount: number
  surePass: number
  sureRate: number | null
  offer: LearningOffer | null
}

export type StillKnownSummary = {
  topics: StillKnownTopic[]
}

export type RecallMinutesInfo = {
  minutesPerItem: number
  timedCount: number
}
