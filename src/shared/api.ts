import { type AppSettings, type ThemeMode } from './types/settings'
import { type AppTab } from './types/navigation'
import { type Task, type AddGoalPayload } from './types/task'
import {
  type AddHorizonGoalPayload,
  type Horizon,
  type HorizonGoal,
  type HorizonGoalStatus,
  type HorizonGoalWithRollup
} from './types/horizonGoal'
import { type DayReviewData, type LogEntry, type HeatmapData } from './types/log'
import {
  type ReminderStatus,
  type SessionTimerPayload,
  type SessionQuickActionType,
  type BreakNudgePayload
} from './types/session'
import { type ClientLogPayload } from './types/logging'
import {
  type DeleteDataOptions,
  type DeleteDataResult,
  type DriveBackupListResult,
  type DriveBackupRecoveryResult,
  type DriveStatus,
  type SyncTarget
} from './types/sync'
import {
  type UpdateState,
  type UpdateDownloadProgress,
  type InstallUpdateOptions
} from './types/updater'
import {
  type ChangeRecallMarkPayload,
  type FlagRecallQuestionPayload,
  type LearningItem,
  type LearningOffer,
  type PausedRecallTopic,
  type PlanLearningOfferPayload,
  type RecallSessionData,
  type SaveMissionReportPayload,
  type SaveRecallNotePayload,
  type SetRecallTopicPausedPayload,
  type SkipDoItQuestionPayload,
  type StillKnownEvidence,
  type StillKnownSummary,
  type SubmitRecallPayload
} from './types/learning'
import {
  type ConnectMadPayload,
  type ConnectMadResult,
  type DisconnectMadPayload,
  type ImportMadPastePayload,
  type ImportMadPasteResult,
  type MadLinkStatus,
  type MadPastePreview
} from './types/madLink'
import {
  type ImportStudyResult,
  type StudyExportPreview,
  type StudyQuizItem,
  type StudySummary
} from './types/study'
import { type AddConditioningEntryPayload, type ConditioningEntry } from './types/conditioning'

export interface EraAPI {
  // --- Logs & Day Review ---
  logs: {
    get: (date: string) => Promise<LogEntry[]>
    append: (date: string, entry: LogEntry, isCheckIn?: boolean) => Promise<void>
    getHeatmap: (startDate?: string) => Promise<HeatmapData>
    getDayReview: (
      date: string,
      options?: { ownTasksOnly?: boolean }
    ) => Promise<DayReviewData | null>
    downloadDatabase: () => Promise<{
      success: boolean
      canceled?: boolean
      filePath?: string
      error?: string
    }>
    uploadDatabaseToDrive: () => Promise<{
      success: boolean
      fileName?: string
      error?: string
    }>
  }

  // --- Daily Goals / Tasks ---
  goals: {
    get: (date: string) => Promise<Task[]>
    add: (payload: AddGoalPayload) => Promise<Task>
    update: (date: string, goal: Task) => Promise<Task>
    updateBatch: (goals: Task[]) => Promise<Task[]>
    delete: (goalId: string) => Promise<{ success: boolean }>
    deleteBatch: (goalIds: string[]) => Promise<{ success: boolean; count: number }>
    getDeleted: (
      limit?: number,
      offset?: number,
      query?: string
    ) => Promise<{ goals: Task[]; totalCount: number }>
    restore: (goalId: string) => Promise<Task | null>
    restoreBatch: (goalIds: string[]) => Promise<Task[]>
    hardDelete: (goalId: string) => Promise<{ success: boolean }>
    emptyTrash: () => Promise<{ success: boolean; count: number }>
    carry: (fromDate: string, toDate: string, goalId: string) => Promise<Task>
    carryBatch: (fromDate: string, toDate: string, goalIds: string[]) => Promise<Task[]>
    /** Reopens a done task to go on with it on `toDate`; returns the task now in progress. */
    reopen: (goalId: string, toDate: string, title?: string) => Promise<Task>
    getLoggedMinutes: (goalIds?: string[]) => Promise<Record<string, number>>
    /** `recolorTasks` false only records the color, for a group that has none yet. */
    setGroupColor: (
      tag: string,
      color: string,
      recolorTasks: boolean
    ) => Promise<{ success: boolean }>
    deleteGroupColor: (tag: string) => Promise<{ success: boolean }>
    renameGroup: (
      oldTag: string,
      newTag: string,
      newColor?: string
    ) => Promise<{ success: boolean }>
  }

  // --- Timer & Session ---
  session: {
    updateTimer: (payload: SessionTimerPayload) => void
    getState: () => Promise<SessionTimerPayload>
    quickAction: (action: SessionQuickActionType, payload?: string) => void
    onTogglePause: (callback: () => void) => () => void
    onQuickAction: (
      callback: (action: SessionQuickActionType, payload?: string) => void
    ) => () => void
    onSessionUpdate: (callback: (payload: SessionTimerPayload) => void) => () => void
  }

  // --- Scheduler & Prompts ---
  scheduler: {
    getStatus: () => Promise<ReminderStatus>
    snooze: (minutes?: number) => void
    submit: () => void
    resizePrompt: (height: number) => void
    showPrompt: () => void
    /** Asks about a session whose timer ran out, without interrupting a full-screen app. */
    promptSessionEnd: () => void
    /** How long the whole system has had no keyboard or mouse input. */
    getIdleSeconds: () => Promise<number>
    hidePrompt: () => void
    onPromptShown: (callback: () => void) => () => void
    onPromptHidden: (callback: () => void) => () => void
    onBreakNudge: (callback: (payload: BreakNudgePayload) => void) => () => void
  }

  // --- Settings & App Lifecycle ---
  settings: {
    get: () => Promise<AppSettings>
    patch: (partial: Partial<AppSettings>) => Promise<AppSettings>
    deleteAllData: (options?: DeleteDataOptions) => Promise<DeleteDataResult>
  }

  // --- Diagnostics & Logging ---
  diagnostics: {
    logClientMessage: (payload: ClientLogPayload) => void
    openGitHubIssue: (customDescription?: string) => Promise<{ success: boolean; report: string }>
  }

  // --- Cloud Sync ---
  sync: {
    driveStatus: () => Promise<DriveStatus>
    driveConnect: () => Promise<{ success: boolean; error?: string }>
    driveDisconnect: () => Promise<void>
    driveSyncNow: () => Promise<{ success: boolean; error?: string }>
    listBackups: () => Promise<DriveBackupListResult>
    previewBackup: (fileId: string) => Promise<DriveBackupRecoveryResult>
    recoverBackup: (fileId: string) => Promise<DriveBackupRecoveryResult>
  }

  // --- Desktop Widget ---
  widget: {
    getBounds: () => Promise<{ x: number; y: number; width: number; height: number }>
    setPosition: (pos: { x: number; y: number }) => void
    savePosition: () => Promise<{ x: number; y: number } | null>
    showApp: () => void
    toggleSession: () => void
    contextMenu: () => void
    onPositionUpdated: (callback: (pos: { x: number; y: number }) => void) => () => void
  }

  // --- Theme Sync ---
  theme: {
    getInitialTheme: () => ThemeMode
    onThemeUpdated: (callback: (theme: ThemeMode) => void) => () => void
  }

  // --- Global Push Events ---
  events: {
    onDataUpdated: (callback: (target?: SyncTarget) => void) => () => void
    onNavigateTab: (callback: (tab: AppTab) => void) => () => void
    onQuickCapture: (callback: () => void) => () => void
  }

  // --- Software Updates (GitHub Releases) ---
  updater: {
    checkForUpdates: () => Promise<UpdateState>
    downloadUpdate: () => Promise<boolean>
    cancelDownload: () => Promise<boolean>
    installUpdate: (options?: InstallUpdateOptions) => Promise<boolean>
    getState: () => Promise<UpdateState>
    onStatusChange: (callback: (state: UpdateState) => void) => () => void
    onDownloadProgress: (callback: (progress: UpdateDownloadProgress) => void) => () => void
  }

  // --- Multi-Horizon Goals ---
  horizonGoals: {
    get: (horizon: Horizon, periodKey: string) => Promise<HorizonGoalWithRollup[]>
    getAll: () => Promise<HorizonGoal[]>
    getLinkedTasks: (horizonGoalId: string) => Promise<Task[]>
    add: (payload: AddHorizonGoalPayload) => Promise<HorizonGoal>
    update: (goal: HorizonGoal) => Promise<HorizonGoal>
    delete: (goalId: string) => Promise<{ success: boolean }>
    getDeleted: () => Promise<HorizonGoal[]>
    restore: (goalId: string) => Promise<HorizonGoal | null>
    hardDelete: (goalId: string) => Promise<{ success: boolean }>
    carry: (goalId: string, toPeriodKey: string) => Promise<HorizonGoal>
    reopen: (goalId: string, status?: Exclude<HorizonGoalStatus, 'done'>) => Promise<HorizonGoal>
    linkTask: (taskId: string, horizonGoalId: string | null) => Promise<Task>
  }

  // --- Learning, Recall, Offers & What You Still Know ---
  learning: {
    getRecallSession: (goalId: string) => Promise<RecallSessionData>
    submitRecall: (payload: SubmitRecallPayload) => Promise<{ remainingCount: number }>
    changeRecallMark: (payload: ChangeRecallMarkPayload) => Promise<{ remainingCount: number }>
    flagRecallQuestion: (payload: FlagRecallQuestionPayload) => Promise<RecallSessionData>
    skipDoItQuestion: (payload: SkipDoItQuestionPayload) => Promise<RecallSessionData>
    saveRecallNote: (payload: SaveRecallNotePayload) => Promise<LearningItem>
    setTopicPaused: (payload: SetRecallTopicPausedPayload) => Promise<{ success: boolean }>
    getPausedTopics: () => Promise<PausedRecallTopic[]>
    getOffer: (topicId: string) => Promise<LearningOffer | null>
    planOffer: (payload: PlanLearningOfferPayload) => Promise<Task>
    hideOffer: (offerId: string) => Promise<{ success: boolean }>
    saveMissionReport: (payload: SaveMissionReportPayload) => Promise<{ success: boolean }>
    getStillKnown: () => Promise<StillKnownSummary>
    getStillKnownEvidence: (itemId: string) => Promise<StillKnownEvidence | null>
  }

  // --- MAD Link & Paste Import/Copy ---
  madLink: {
    getStatus: () => Promise<MadLinkStatus>
    connect: (payload: ConnectMadPayload) => Promise<ConnectMadResult>
    disconnect: (payload: DisconnectMadPayload) => Promise<{ success: boolean }>
    previewPaste: (text: string) => Promise<MadPastePreview>
    importPaste: (payload: ImportMadPastePayload) => Promise<ImportMadPasteResult>
    getCopyText: (topicId: string) => Promise<string>
  }

  // --- Delayed Recall Study (SPEC-004) ---
  study: {
    importStudy: () => Promise<ImportStudyResult>
    list: () => Promise<StudySummary[]>
    get: (studyId: string) => Promise<StudySummary | null>
    logTime: (payload: {
      studyId: string
      ideaId: string
      seconds: number
      finishedSession?: boolean
    }) => Promise<StudySummary>
    getQuiz: (studyId: string) => Promise<StudyQuizItem[]>
    submitAnswer: (payload: {
      studyId: string
      ideaId: string
      questionIndex: number
      said: string
    }) => Promise<StudySummary>
    previewExport: (studyId: string) => Promise<StudyExportPreview>
    exportStudy: (studyId: string) => Promise<{
      success: boolean
      canceled?: boolean
      answersPath?: string
      keyPath?: string
      error?: string
    }>
  }

  // --- Conditioning Labels (Capped Antidote) ---
  conditioning: {
    list: () => Promise<ConditioningEntry[]>
    add: (payload: AddConditioningEntryPayload) => Promise<ConditioningEntry>
    delete: (id: string) => Promise<{ success: boolean }>
  }
}
