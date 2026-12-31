import type { IpcChannels } from './types/ipc'
import { type AppSettings, type ThemeMode } from './types/settings'
import { type AppTab } from './types/navigation'
import {
  type AddHorizonGoalPayload,
  type CarryHorizonGoalPayload,
  type DeleteHorizonGoalPayload,
  type GetHorizonGoalsPayload,
  type HardDeleteHorizonGoalPayload,
  type HorizonGoal,
  type HorizonGoalWithRollup,
  type LinkTaskHorizonPayload,
  type ReopenHorizonGoalPayload,
  type RestoreHorizonGoalPayload,
  type UpdateHorizonGoalPayload
} from './types/horizonGoal'
import {
  type AddGoalPayload,
  type CarryGoalPayload,
  type CarryGoalsPayload,
  type DeleteGoalPayload,
  type DeleteGoalsPayload,
  type DeleteGroupColorPayload,
  type GetGoalsPayload,
  type HardDeleteGoalPayload,
  type RenameGroupPayload,
  type ReopenGoalPayload,
  type RestoreGoalPayload,
  type RestoreGoalsPayload,
  type SetGroupColorPayload,
  type Task,
  type UpdateGoalPayload,
  type UpdateGoalsPayload
} from './types/task'
import {
  type AppendLogPayload,
  type DayReviewData,
  type GetDayReviewPayload,
  type GetLogsPayload,
  type HeatmapData,
  type LogEntry
} from './types/log'
import {
  type BreakNudgePayload,
  type ReminderStatus,
  type SessionQuickActionType,
  type SessionTimerPayload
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
  type InstallUpdateOptions,
  type UpdateDownloadProgress,
  type UpdateState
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

export interface IpcInvokeContract<TArgs extends unknown[] = [], TReturn = void> {
  args: TArgs
  return: TReturn
}

/**
 * Request/response (`ipcRenderer.invoke` <-> `ipcMain.handle`) channel contract.
 * Main controllers and preload bridges share this map so argument and return types
 * cannot drift silently across processes.
 */
export interface IpcInvokeMap {
  // Logs & Day Review
  [IpcChannels.GetLogs]: IpcInvokeContract<[payload: GetLogsPayload], LogEntry[]>
  [IpcChannels.AppendLog]: IpcInvokeContract<[payload: AppendLogPayload], void>
  [IpcChannels.GetHeatmap]: IpcInvokeContract<[payload?: { startDate?: string }], HeatmapData>
  [IpcChannels.GetDayReview]: IpcInvokeContract<
    [payload: GetDayReviewPayload],
    DayReviewData | null
  >
  [IpcChannels.DownloadDatabase]: IpcInvokeContract<
    [],
    { success: boolean; canceled?: boolean; filePath?: string; error?: string }
  >
  [IpcChannels.UploadDatabaseToDrive]: IpcInvokeContract<
    [],
    { success: boolean; fileName?: string; error?: string }
  >

  // Daily Goals / Tasks
  [IpcChannels.GetGoals]: IpcInvokeContract<[payload: GetGoalsPayload], Task[]>
  [IpcChannels.AddGoal]: IpcInvokeContract<[payload: AddGoalPayload], Task>
  [IpcChannels.UpdateGoal]: IpcInvokeContract<[payload: UpdateGoalPayload], Task>
  [IpcChannels.UpdateGoals]: IpcInvokeContract<[payload: UpdateGoalsPayload], Task[]>
  [IpcChannels.DeleteGoal]: IpcInvokeContract<[payload: DeleteGoalPayload], { success: boolean }>
  [IpcChannels.DeleteGoals]: IpcInvokeContract<
    [payload: DeleteGoalsPayload],
    { success: boolean; count: number }
  >
  [IpcChannels.GoalsGetDeleted]: IpcInvokeContract<
    [payload?: { limit?: number; offset?: number; query?: string }],
    { goals: Task[]; totalCount: number }
  >
  [IpcChannels.GoalsRestore]: IpcInvokeContract<[payload: RestoreGoalPayload], Task | null>
  [IpcChannels.GoalsRestoreBatch]: IpcInvokeContract<[payload: RestoreGoalsPayload], Task[]>
  [IpcChannels.GoalsHardDelete]: IpcInvokeContract<
    [payload: HardDeleteGoalPayload],
    { success: boolean }
  >
  [IpcChannels.GoalsEmptyTrash]: IpcInvokeContract<[], { success: boolean; count: number }>
  [IpcChannels.CarryGoal]: IpcInvokeContract<[payload: CarryGoalPayload], Task>
  [IpcChannels.CarryGoals]: IpcInvokeContract<[payload: CarryGoalsPayload], Task[]>
  [IpcChannels.ReopenGoal]: IpcInvokeContract<[payload: ReopenGoalPayload], Task>
  [IpcChannels.GoalsGetLoggedMinutes]: IpcInvokeContract<
    [goalIds?: string[]],
    Record<string, number>
  >
  [IpcChannels.SetGroupColor]: IpcInvokeContract<
    [payload: SetGroupColorPayload],
    { success: boolean }
  >
  [IpcChannels.DeleteGroupColor]: IpcInvokeContract<
    [payload: DeleteGroupColorPayload],
    { success: boolean }
  >
  [IpcChannels.RenameGroup]: IpcInvokeContract<[payload: RenameGroupPayload], { success: boolean }>

  // Session & Scheduler
  [IpcChannels.GetSessionState]: IpcInvokeContract<[], SessionTimerPayload>
  [IpcChannels.RemindGetStatus]: IpcInvokeContract<[], ReminderStatus>
  [IpcChannels.GetSystemIdleSeconds]: IpcInvokeContract<[], number>

  // Settings & System
  [IpcChannels.GetSettings]: IpcInvokeContract<[], AppSettings>
  [IpcChannels.PatchSettings]: IpcInvokeContract<[partial: Partial<AppSettings>], AppSettings>
  [IpcChannels.DeleteAllData]: IpcInvokeContract<[options?: DeleteDataOptions], DeleteDataResult>
  [IpcChannels.OpenGitHubIssue]: IpcInvokeContract<
    [customDescription?: string],
    { success: boolean; report: string }
  >

  // Cloud Sync & Backups
  [IpcChannels.DriveConnect]: IpcInvokeContract<[], { success: boolean; error?: string }>
  [IpcChannels.DriveDisconnect]: IpcInvokeContract<[], void>
  [IpcChannels.DriveSyncNow]: IpcInvokeContract<[], { success: boolean; error?: string }>
  [IpcChannels.DriveStatus]: IpcInvokeContract<[], DriveStatus>
  [IpcChannels.DriveBackupList]: IpcInvokeContract<[], DriveBackupListResult>
  [IpcChannels.DriveBackupPreview]: IpcInvokeContract<[fileId: string], DriveBackupRecoveryResult>
  [IpcChannels.DriveBackupRecover]: IpcInvokeContract<[fileId: string], DriveBackupRecoveryResult>

  // Desktop Widget
  [IpcChannels.WidgetGetBounds]: IpcInvokeContract<
    [],
    { x: number; y: number; width: number; height: number }
  >
  [IpcChannels.WidgetSavePosition]: IpcInvokeContract<[], { x: number; y: number } | null>

  // Software Updates
  [IpcChannels.UpdateCheck]: IpcInvokeContract<[], UpdateState>
  [IpcChannels.UpdateDownload]: IpcInvokeContract<[], boolean>
  [IpcChannels.UpdateCancelDownload]: IpcInvokeContract<[], boolean>
  [IpcChannels.UpdateInstall]: IpcInvokeContract<[options?: InstallUpdateOptions], boolean>
  [IpcChannels.UpdateGetState]: IpcInvokeContract<[], UpdateState>

  // Multi-Horizon Goals
  [IpcChannels.GetHorizonGoals]: IpcInvokeContract<
    [payload: GetHorizonGoalsPayload],
    HorizonGoalWithRollup[]
  >
  [IpcChannels.GetAllHorizonGoals]: IpcInvokeContract<[], HorizonGoal[]>
  [IpcChannels.GetLinkedHorizonTasks]: IpcInvokeContract<[horizonGoalId: string], Task[]>
  [IpcChannels.AddHorizonGoal]: IpcInvokeContract<[payload: AddHorizonGoalPayload], HorizonGoal>
  [IpcChannels.UpdateHorizonGoal]: IpcInvokeContract<
    [payload: UpdateHorizonGoalPayload],
    HorizonGoal
  >
  [IpcChannels.DeleteHorizonGoal]: IpcInvokeContract<
    [payload: DeleteHorizonGoalPayload],
    { success: boolean }
  >
  [IpcChannels.GetDeletedHorizonGoals]: IpcInvokeContract<[], HorizonGoal[]>
  [IpcChannels.RestoreHorizonGoal]: IpcInvokeContract<
    [payload: RestoreHorizonGoalPayload],
    HorizonGoal | null
  >
  [IpcChannels.HardDeleteHorizonGoal]: IpcInvokeContract<
    [payload: HardDeleteHorizonGoalPayload],
    { success: boolean }
  >
  [IpcChannels.CarryHorizonGoal]: IpcInvokeContract<[payload: CarryHorizonGoalPayload], HorizonGoal>
  [IpcChannels.ReopenHorizonGoal]: IpcInvokeContract<
    [payload: ReopenHorizonGoalPayload],
    HorizonGoal
  >
  [IpcChannels.LinkTaskHorizon]: IpcInvokeContract<[payload: LinkTaskHorizonPayload], Task>

  // Learning, Recall, Offers & What You Still Know
  [IpcChannels.GetRecallSession]: IpcInvokeContract<[goalId: string], RecallSessionData>
  [IpcChannels.SubmitRecall]: IpcInvokeContract<
    [payload: SubmitRecallPayload],
    { remainingCount: number }
  >
  [IpcChannels.ChangeRecallMark]: IpcInvokeContract<
    [payload: ChangeRecallMarkPayload],
    { remainingCount: number }
  >
  [IpcChannels.FlagRecallQuestion]: IpcInvokeContract<
    [payload: FlagRecallQuestionPayload],
    RecallSessionData
  >
  [IpcChannels.SkipDoItQuestion]: IpcInvokeContract<
    [payload: SkipDoItQuestionPayload],
    RecallSessionData
  >
  [IpcChannels.SaveRecallNote]: IpcInvokeContract<[payload: SaveRecallNotePayload], LearningItem>
  [IpcChannels.SetRecallTopicPaused]: IpcInvokeContract<
    [payload: SetRecallTopicPausedPayload],
    { success: boolean }
  >
  [IpcChannels.GetPausedRecallTopics]: IpcInvokeContract<[], PausedRecallTopic[]>
  [IpcChannels.GetLearningOffer]: IpcInvokeContract<[topicId: string], LearningOffer | null>
  [IpcChannels.PlanLearningOffer]: IpcInvokeContract<[payload: PlanLearningOfferPayload], Task>
  [IpcChannels.HideLearningOffer]: IpcInvokeContract<[offerId: string], { success: boolean }>
  [IpcChannels.SaveMissionReport]: IpcInvokeContract<
    [payload: SaveMissionReportPayload],
    { success: boolean }
  >
  [IpcChannels.GetStillKnown]: IpcInvokeContract<[], StillKnownSummary>
  [IpcChannels.GetStillKnownEvidence]: IpcInvokeContract<
    [itemId: string],
    StillKnownEvidence | null
  >

  // MAD Link & Paste Import/Copy
  [IpcChannels.GetMadLinkStatus]: IpcInvokeContract<[], MadLinkStatus>
  [IpcChannels.ConnectMad]: IpcInvokeContract<[payload: ConnectMadPayload], ConnectMadResult>
  [IpcChannels.DisconnectMad]: IpcInvokeContract<
    [payload: DisconnectMadPayload],
    { success: boolean }
  >
  [IpcChannels.PreviewMadPaste]: IpcInvokeContract<[text: string], MadPastePreview>
  [IpcChannels.ImportMadPaste]: IpcInvokeContract<
    [payload: ImportMadPastePayload],
    ImportMadPasteResult
  >
  [IpcChannels.GetMadCopyText]: IpcInvokeContract<[topicId: string], string>

  // Delayed Recall Study (SPEC-004)
  [IpcChannels.ImportStudy]: IpcInvokeContract<[], ImportStudyResult>
  [IpcChannels.ListStudies]: IpcInvokeContract<[], StudySummary[]>
  [IpcChannels.GetStudy]: IpcInvokeContract<[studyId: string], StudySummary | null>
  [IpcChannels.LogStudyTime]: IpcInvokeContract<
    [payload: { studyId: string; ideaId: string; seconds: number; finishedSession?: boolean }],
    StudySummary
  >
  [IpcChannels.GetStudyQuiz]: IpcInvokeContract<[studyId: string], StudyQuizItem[]>
  [IpcChannels.SubmitStudyAnswer]: IpcInvokeContract<
    [payload: { studyId: string; ideaId: string; questionIndex: number; said: string }],
    StudySummary
  >
  [IpcChannels.PreviewStudyExport]: IpcInvokeContract<[studyId: string], StudyExportPreview>
  [IpcChannels.ExportStudy]: IpcInvokeContract<
    [studyId: string],
    { success: boolean; canceled?: boolean; answersPath?: string; keyPath?: string; error?: string }
  >

  // Conditioning labels (Capped antidote)
  [IpcChannels.ListConditioning]: IpcInvokeContract<[], ConditioningEntry[]>
  [IpcChannels.AddConditioning]: IpcInvokeContract<
    [payload: AddConditioningEntryPayload],
    ConditioningEntry
  >
  [IpcChannels.DeleteConditioning]: IpcInvokeContract<[id: string], { success: boolean }>
}

/**
 * One-way renderer -> main (`ipcRenderer.send` -> `ipcMain.on`) channel contract.
 */
export interface IpcSendMap {
  [IpcChannels.UpdateSessionTimer]: [payload: SessionTimerPayload]
  [IpcChannels.SessionQuickAction]: [action: SessionQuickActionType, payload?: string]
  [IpcChannels.RemindSnooze]: [minutes?: number]
  [IpcChannels.RemindSubmit]: []
  [IpcChannels.PromptResize]: [height: number]
  [IpcChannels.PromptShow]: []
  [IpcChannels.PromptSessionEnd]: []
  [IpcChannels.PromptHide]: []
  [IpcChannels.LogMessage]: [payload: ClientLogPayload]
  [IpcChannels.WidgetSetPosition]: [pos: { x: number; y: number }]
  [IpcChannels.WidgetShowApp]: []
  [IpcChannels.WidgetToggleSession]: []
  [IpcChannels.WidgetContextMenu]: []
}

/**
 * Main -> renderer push (`webContents.send` -> `ipcRenderer.on`) channel contract.
 */
export interface IpcEventMap {
  [IpcChannels.DataUpdated]: [target?: SyncTarget]
  [IpcChannels.NavigateTab]: [tab: AppTab]
  [IpcChannels.QuickCaptureOpen]: []
  [IpcChannels.SessionTogglePause]: []
  [IpcChannels.SessionQuickAction]: [action: SessionQuickActionType, payload?: string]
  [IpcChannels.UpdateSessionTimer]: [payload: SessionTimerPayload]
  [IpcChannels.PromptShown]: []
  [IpcChannels.PromptHidden]: []
  [IpcChannels.BreakNudge]: [payload: BreakNudgePayload]
  [IpcChannels.WidgetPositionUpdated]: [pos: { x: number; y: number }]
  [IpcChannels.ThemeUpdated]: [theme: ThemeMode]
  [IpcChannels.UpdateStatusChanged]: [state: UpdateState]
  [IpcChannels.UpdateDownloadProgress]: [progress: UpdateDownloadProgress]
}
