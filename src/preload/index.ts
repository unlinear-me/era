import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type IpcEventMap, type IpcInvokeMap, type IpcSendMap } from '@shared/ipcContract'
import { THEME_STORAGE_KEY, type ThemeMode } from '@shared/types/settings'
import { type EraAPI } from '@shared/api'

function invoke<C extends keyof IpcInvokeMap>(
  channel: C,
  ...args: IpcInvokeMap[C]['args']
): Promise<IpcInvokeMap[C]['return']> {
  return ipcRenderer.invoke(channel, ...args)
}

function send<C extends keyof IpcSendMap>(channel: C, ...args: IpcSendMap[C]): void {
  ipcRenderer.send(channel, ...args)
}

function subscribe<C extends keyof IpcEventMap>(
  channel: C,
  callback: (...args: IpcEventMap[C]) => void
): () => void {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]): void =>
    callback(...(args as IpcEventMap[C]))
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

export const api: EraAPI = {
  logs: {
    get: (date) => invoke(IpcChannels.GetLogs, { date }),
    append: (date, entry, isCheckIn) => invoke(IpcChannels.AppendLog, { date, entry, isCheckIn }),
    getHeatmap: (startDate) => invoke(IpcChannels.GetHeatmap, { startDate }),
    getDayReview: (date, options) =>
      invoke(IpcChannels.GetDayReview, {
        date,
        ownTasksOnly: options?.ownTasksOnly === true
      }),
    downloadDatabase: () => invoke(IpcChannels.DownloadDatabase),
    uploadDatabaseToDrive: () => invoke(IpcChannels.UploadDatabaseToDrive)
  },

  goals: {
    get: (date) => invoke(IpcChannels.GetGoals, { date }),
    add: (payload) => invoke(IpcChannels.AddGoal, payload),
    update: (date, goal) => invoke(IpcChannels.UpdateGoal, { date, goal }),
    updateBatch: (goals) => invoke(IpcChannels.UpdateGoals, { goals }),
    delete: (goalId) => invoke(IpcChannels.DeleteGoal, { goalId }),
    deleteBatch: (goalIds) => invoke(IpcChannels.DeleteGoals, { goalIds }),
    getDeleted: (limit, offset, query) =>
      invoke(IpcChannels.GoalsGetDeleted, { limit, offset, query }),
    restore: (goalId) => invoke(IpcChannels.GoalsRestore, { goalId }),
    restoreBatch: (goalIds) => invoke(IpcChannels.GoalsRestoreBatch, { goalIds }),
    hardDelete: (goalId) => invoke(IpcChannels.GoalsHardDelete, { goalId }),
    emptyTrash: () => invoke(IpcChannels.GoalsEmptyTrash),
    carry: (fromDate, toDate, goalId) =>
      invoke(IpcChannels.CarryGoal, { fromDate, toDate, goalId }),
    carryBatch: (fromDate, toDate, goalIds) =>
      invoke(IpcChannels.CarryGoals, { fromDate, toDate, goalIds }),
    reopen: (goalId, toDate, title) => invoke(IpcChannels.ReopenGoal, { goalId, toDate, title }),
    getLoggedMinutes: (goalIds) => invoke(IpcChannels.GoalsGetLoggedMinutes, goalIds),
    setGroupColor: (tag, color, recolorTasks) =>
      invoke(IpcChannels.SetGroupColor, { tag, color, recolorTasks }),
    deleteGroupColor: (tag) => invoke(IpcChannels.DeleteGroupColor, { tag }),
    renameGroup: (oldTag, newTag, newColor) =>
      invoke(IpcChannels.RenameGroup, { oldTag, newTag, newColor })
  },

  session: {
    updateTimer: (payload) => send(IpcChannels.UpdateSessionTimer, payload),
    getState: () => invoke(IpcChannels.GetSessionState),
    quickAction: (action, payload) => send(IpcChannels.SessionQuickAction, action, payload),
    onTogglePause: (callback) => subscribe(IpcChannels.SessionTogglePause, callback),
    onQuickAction: (callback) => subscribe(IpcChannels.SessionQuickAction, callback),
    onSessionUpdate: (callback) => subscribe(IpcChannels.UpdateSessionTimer, callback)
  },

  scheduler: {
    getStatus: () => invoke(IpcChannels.RemindGetStatus),
    snooze: (minutes?: number) => send(IpcChannels.RemindSnooze, minutes),
    submit: () => send(IpcChannels.RemindSubmit),
    resizePrompt: (height) => send(IpcChannels.PromptResize, height),
    showPrompt: () => send(IpcChannels.PromptShow),
    promptSessionEnd: () => send(IpcChannels.PromptSessionEnd),
    getIdleSeconds: () => invoke(IpcChannels.GetSystemIdleSeconds),
    hidePrompt: () => send(IpcChannels.PromptHide),
    onPromptShown: (callback) => subscribe(IpcChannels.PromptShown, callback),
    onPromptHidden: (callback) => subscribe(IpcChannels.PromptHidden, callback),
    onBreakNudge: (callback) => subscribe(IpcChannels.BreakNudge, callback)
  },

  settings: {
    get: () => invoke(IpcChannels.GetSettings),
    patch: (partial) => invoke(IpcChannels.PatchSettings, partial),
    deleteAllData: (options) => invoke(IpcChannels.DeleteAllData, options)
  },

  diagnostics: {
    logClientMessage: (payload) => send(IpcChannels.LogMessage, payload),
    openGitHubIssue: (customDescription) => invoke(IpcChannels.OpenGitHubIssue, customDescription)
  },

  sync: {
    driveStatus: () => invoke(IpcChannels.DriveStatus),
    driveConnect: () => invoke(IpcChannels.DriveConnect),
    driveDisconnect: () => invoke(IpcChannels.DriveDisconnect),
    driveSyncNow: () => invoke(IpcChannels.DriveSyncNow),
    listBackups: () => invoke(IpcChannels.DriveBackupList),
    previewBackup: (fileId) => invoke(IpcChannels.DriveBackupPreview, fileId),
    recoverBackup: (fileId) => invoke(IpcChannels.DriveBackupRecover, fileId)
  },

  widget: {
    getBounds: () => invoke(IpcChannels.WidgetGetBounds),
    setPosition: (pos) => send(IpcChannels.WidgetSetPosition, pos),
    savePosition: () => invoke(IpcChannels.WidgetSavePosition),
    showApp: () => send(IpcChannels.WidgetShowApp),
    toggleSession: () => send(IpcChannels.WidgetToggleSession),
    contextMenu: () => send(IpcChannels.WidgetContextMenu),
    onPositionUpdated: (callback) => subscribe(IpcChannels.WidgetPositionUpdated, callback)
  },

  events: {
    onDataUpdated: (callback) => subscribe(IpcChannels.DataUpdated, callback),
    onNavigateTab: (callback) => subscribe(IpcChannels.NavigateTab, callback),
    onQuickCapture: (callback) => subscribe(IpcChannels.QuickCaptureOpen, callback)
  },

  theme: {
    getInitialTheme: (): ThemeMode => {
      try {
        if (typeof localStorage !== 'undefined') {
          const stored = localStorage.getItem(THEME_STORAGE_KEY)
          if (stored === 'light' || stored === 'dark' || stored === 'system') {
            return stored
          }
        }
      } catch (err) {
        console.warn('preload: Failed to read initial theme from localStorage:', err)
      }
      return 'system'
    },
    onThemeUpdated: (callback) => subscribe(IpcChannels.ThemeUpdated, callback)
  },

  updater: {
    checkForUpdates: () => invoke(IpcChannels.UpdateCheck),
    downloadUpdate: () => invoke(IpcChannels.UpdateDownload),
    cancelDownload: () => invoke(IpcChannels.UpdateCancelDownload),
    installUpdate: (options) => invoke(IpcChannels.UpdateInstall, options),
    getState: () => invoke(IpcChannels.UpdateGetState),
    onStatusChange: (callback) => subscribe(IpcChannels.UpdateStatusChanged, callback),
    onDownloadProgress: (callback) => subscribe(IpcChannels.UpdateDownloadProgress, callback)
  },

  horizonGoals: {
    get: (horizon, periodKey) => invoke(IpcChannels.GetHorizonGoals, { horizon, periodKey }),
    getAll: () => invoke(IpcChannels.GetAllHorizonGoals),
    getLinkedTasks: (horizonGoalId) => invoke(IpcChannels.GetLinkedHorizonTasks, horizonGoalId),
    add: (payload) => invoke(IpcChannels.AddHorizonGoal, payload),
    update: (goal) => invoke(IpcChannels.UpdateHorizonGoal, { goal }),
    delete: (goalId) => invoke(IpcChannels.DeleteHorizonGoal, { goalId }),
    getDeleted: () => invoke(IpcChannels.GetDeletedHorizonGoals),
    restore: (goalId) => invoke(IpcChannels.RestoreHorizonGoal, { goalId }),
    hardDelete: (goalId) => invoke(IpcChannels.HardDeleteHorizonGoal, { goalId }),
    carry: (goalId, toPeriodKey) => invoke(IpcChannels.CarryHorizonGoal, { goalId, toPeriodKey }),
    reopen: (goalId, status) => invoke(IpcChannels.ReopenHorizonGoal, { goalId, status }),
    linkTask: (taskId, horizonGoalId) =>
      invoke(IpcChannels.LinkTaskHorizon, { taskId, horizonGoalId })
  },

  learning: {
    getRecallSession: (goalId) => invoke(IpcChannels.GetRecallSession, goalId),
    submitRecall: (payload) => invoke(IpcChannels.SubmitRecall, payload),
    changeRecallMark: (payload) => invoke(IpcChannels.ChangeRecallMark, payload),
    flagRecallQuestion: (payload) => invoke(IpcChannels.FlagRecallQuestion, payload),
    skipDoItQuestion: (payload) => invoke(IpcChannels.SkipDoItQuestion, payload),
    saveRecallNote: (payload) => invoke(IpcChannels.SaveRecallNote, payload),
    setTopicPaused: (payload) => invoke(IpcChannels.SetRecallTopicPaused, payload),
    getPausedTopics: () => invoke(IpcChannels.GetPausedRecallTopics),
    getOffer: (topicId) => invoke(IpcChannels.GetLearningOffer, topicId),
    planOffer: (payload) => invoke(IpcChannels.PlanLearningOffer, payload),
    hideOffer: (offerId) => invoke(IpcChannels.HideLearningOffer, offerId),
    saveMissionReport: (payload) => invoke(IpcChannels.SaveMissionReport, payload),
    getStillKnown: () => invoke(IpcChannels.GetStillKnown),
    getStillKnownEvidence: (itemId) => invoke(IpcChannels.GetStillKnownEvidence, itemId)
  },

  madLink: {
    getStatus: () => invoke(IpcChannels.GetMadLinkStatus),
    connect: (payload) => invoke(IpcChannels.ConnectMad, payload),
    disconnect: (payload) => invoke(IpcChannels.DisconnectMad, payload),
    previewPaste: (text) => invoke(IpcChannels.PreviewMadPaste, text),
    importPaste: (payload) => invoke(IpcChannels.ImportMadPaste, payload),
    getCopyText: (topicId) => invoke(IpcChannels.GetMadCopyText, topicId)
  },

  study: {
    importStudy: () => invoke(IpcChannels.ImportStudy),
    list: () => invoke(IpcChannels.ListStudies),
    get: (studyId) => invoke(IpcChannels.GetStudy, studyId),
    logTime: (payload) => invoke(IpcChannels.LogStudyTime, payload),
    getQuiz: (studyId) => invoke(IpcChannels.GetStudyQuiz, studyId),
    submitAnswer: (payload) => invoke(IpcChannels.SubmitStudyAnswer, payload),
    previewExport: (studyId) => invoke(IpcChannels.PreviewStudyExport, studyId),
    exportStudy: (studyId) => invoke(IpcChannels.ExportStudy, studyId)
  },

  conditioning: {
    list: () => invoke(IpcChannels.ListConditioning),
    add: (payload) => invoke(IpcChannels.AddConditioning, payload),
    delete: (id) => invoke(IpcChannels.DeleteConditioning, id)
  }
}

try {
  contextBridge.exposeInMainWorld('api', api)
} catch (error) {
  console.error('Failed to expose api bridge in main world:', error)
}
