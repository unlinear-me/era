import './db/appPaths'
import path from 'path'
import { app, dialog, shell, type BrowserWindow, powerMonitor } from 'electron'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { APP_IDENTITY } from '@shared/config'
import { DataManager } from './db/dataManager'
import { ReminderScheduler } from './scheduler/scheduler'
import { TrayGenerator } from './platform/tray'
import { TaskbarManager } from './platform/taskbarManager'
import { SyncManager } from './sync/SyncManager'
import { type SyncTarget } from './sync/syncUtils'
import { WindowManager } from './windows/WindowManager'
import { loadTrayDetector } from './windows/trayDetector'
import {
  assertSenderIsMainWindow as assertSenderIsMainWindowHelper,
  assertSenderIsMainWindowOrPrompt as assertSenderIsMainWindowOrPromptHelper,
  assertSenderIsAppWindow as assertSenderIsAppWindowHelper
} from './platform/ipcSecurity'
import { logger } from './platform/logger'
import { IpcChannels } from '@shared/types/ipc'
import { localDateStr } from '@shared/date'
import { type SessionTimerPayload } from '@shared/types/session'
import { splitBreak } from '@shared/breaks'
import { LogsIpcController } from './ipc/LogsIpcController'
import { GoalsIpcController } from './ipc/GoalsIpcController'
import { HorizonGoalsIpcController } from './ipc/HorizonGoalsIpcController'
import { ConditioningIpcController } from './ipc/ConditioningIpcController'
import { ReminderIpcController } from './ipc/ReminderIpcController'
import { SystemIpcController } from './ipc/SystemIpcController'
import { SessionIpcController } from './ipc/SessionIpcController'
import { SettingsIpcController } from './ipc/SettingsIpcController'
import { UpdateIpcController } from './ipc/UpdateIpcController'
import { UpdateService } from './services/UpdateService'
import { RecallScheduler } from './services/RecallScheduler'
import { MadLinkService } from './mad-link/MadLinkService'
import { LearningIpcController } from './ipc/LearningIpcController'
import { MadLinkIpcController } from './ipc/MadLinkIpcController'
import { StudyIpcController } from './ipc/StudyIpcController'
import { showNativeNotification } from './platform/notifications'
import { GlobalShortcutManager } from './services/GlobalShortcutManager'
import { startSleepWitness, stopSleepWitness } from './platform/sleepWitness'

logger.init()

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')

const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.whenReady().then(() => {
    // Measured before the widget is first placed beside the notification area
    void loadTrayDetector()
    // A build from source gets its own identity, so it leaves an installed era alone
    const APP_ID = app.isPackaged ? APP_IDENTITY.prodId : APP_IDENTITY.devId
    const windowsIconPath = app.isPackaged
      ? process.execPath
      : path.join(app.getAppPath(), 'build', 'icon.ico')

    if (process.platform === 'win32') {
      const shortcutPath = path.join(
        app.getPath('appData'),
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
        app.isPackaged ? APP_IDENTITY.prodShortcut : APP_IDENTITY.devShortcut
      )

      let shortcutCreated = false
      try {
        shortcutCreated = shell.writeShortcutLink(shortcutPath, 'create', {
          target: process.execPath,
          args: app.isPackaged ? '' : '.',
          cwd: app.getAppPath(),
          appUserModelId: APP_ID,
          icon: windowsIconPath,
          iconIndex: 0,
          description: 'era'
        })
      } catch (err) {
        logger.warn('main', 'Failed to create Start Menu shortcut:', err)
      }

      if (app.isPackaged || shortcutCreated) {
        app.setAppUserModelId(APP_ID)
      } else {
        electronApp.setAppUserModelId(APP_ID)
      }
    } else {
      electronApp.setAppUserModelId(APP_ID)
    }

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    const isDevRendererUrl = (rawUrl: string): boolean => {
      const devOrigin = process.env['ELECTRON_RENDERER_URL']
      if (!is.dev || !devOrigin) return false
      try {
        return new URL(rawUrl).origin === new URL(devOrigin).origin
      } catch {
        return false
      }
    }

    app.on('web-contents-created', (_, contents) => {
      contents.on('will-navigate', (event, navigationUrl) => {
        if (!isDevRendererUrl(navigationUrl)) {
          event.preventDefault()
          try {
            const parsed = new URL(navigationUrl)
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              shell.openExternal(navigationUrl).catch((err) => {
                logger.warn(
                  'main:security',
                  `Failed to open external URL from will-navigate: ${navigationUrl}`,
                  err
                )
              })
            }
          } catch (err) {
            logger.warn(
              'main:security',
              `Invalid navigation URL intercepted: ${navigationUrl}`,
              err
            )
          }
        }
      })

      contents.on('will-redirect', (event, navigationUrl) => {
        if (!isDevRendererUrl(navigationUrl)) {
          event.preventDefault()
        }
      })
    })

    let dataManager: DataManager
    try {
      dataManager = new DataManager()
      logger.info('main', 'Data Manager initialized')
    } catch (error) {
      logger.error('main', 'Failed to initialize Data Manager:', error)
      dialog.showErrorBox(
        'era could not open its database',
        `Your data has not been changed. Close other copies of era, check free disk space, and try again.\n\n${error instanceof Error ? error.message : String(error)}`
      )
      app.quit()
      return
    }

    let isQuitting = false

    const logNow = (): void => {
      scheduler.notifyPromptTriggered()
      windowManager.showPrompt()
    }
    const windowManager = new WindowManager({
      getShowWidget: () => dataManager.settingsRepo.getSettings().showWidget !== false,
      logNow
    })

    // Before the timers that rely on it to tell sleep from a busy main process
    startSleepWitness()
    app.on('will-quit', () => void stopSleepWitness())

    const scheduler = new ReminderScheduler(dataManager.settingsRepo, () =>
      windowManager.getMainWindow()
    )
    scheduler.setOnLogBreak(async (breakEntry, date) => {
      await dataManager.logsRepo.appendLog(date, breakEntry)
      syncAfterWrite({ logDates: [date] })
    })
    const mainWindow = windowManager.createMainWindow()

    const recovery = dataManager.corruptionRecovery
    if (recovery) {
      mainWindow.webContents.once('did-finish-load', () => {
        const { restoredBackupAt } = recovery
        const detail =
          restoredBackupAt !== null
            ? `Your data was restored from the backup made ${new Date(restoredBackupAt).toLocaleString()}. Anything changed after that could not be recovered.`
            : 'No usable backup was found, so era started with no data. If you used Google Drive sync or backups, reconnect Drive in Settings to bring your data back.'
        const options: Electron.MessageBoxOptions = {
          type: 'warning',
          title: 'era',
          message: 'Your era database was damaged',
          detail: `${detail}\n\nThe damaged file was kept in the era data folder.`,
          buttons: ['OK', 'Open data folder'],
          defaultId: 0,
          cancelId: 0
        }
        const box = mainWindow.isVisible()
          ? dialog.showMessageBox(mainWindow, options)
          : dialog.showMessageBox(options)
        box
          .then(({ response }) => {
            // The data folder is the whole app profile, so the database file is pointed out
            if (response === 1) shell.showItemInFolder(dataManager.dbPath)
            return undefined
          })
          .catch((err) => logger.warn('main', 'Failed to show database recovery notice:', err))
      })
    }

    const assertSenderIsMainWindow = (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ): void => {
      assertSenderIsMainWindowHelper(event, () => windowManager.getMainWindow())
    }

    const assertSenderIsMainWindowOrPrompt = (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ): void => {
      assertSenderIsMainWindowOrPromptHelper(
        event,
        () => windowManager.getMainWindow(),
        () => windowManager.getPromptWindow()
      )
    }

    const assertSenderIsAppWindow = (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ): void => {
      assertSenderIsAppWindowHelper(
        event,
        () => windowManager.getMainWindow(),
        () => windowManager.getPromptWindow(),
        () => windowManager.getWidgetWindow()
      )
    }

    const security = {
      assertSenderIsMainWindow,
      assertSenderIsMainWindowOrPrompt,
      assertSenderIsAppWindow
    }

    windowManager.initAuxiliaryWindows()

    let syncManager: SyncManager | null = null
    let taskbarManager: TaskbarManager | null = null

    const notifyDataUpdated = (target?: SyncTarget): void => {
      const sendUpdate = (payload?: SyncTarget): void => {
        windowManager.broadcast(IpcChannels.DataUpdated, payload)
      }

      if (isQuitting || !dataManager.isOpen()) {
        sendUpdate(target)
        return
      }

      if (
        target &&
        target.todayMinutes === undefined &&
        (target.logDates?.length || target.goalDates?.length)
      ) {
        try {
          const today = localDateStr(new Date())
          if (target.logDates?.includes(today) || target.goalDates?.includes(today)) {
            dataManager.analyticsService
              .getDayReview(today)
              .then((review) => {
                sendUpdate({
                  ...target,
                  todayMinutes: review.totalProductiveMinutes
                })
              })
              .catch((err) => {
                logger.warn(
                  'main:notifyDataUpdated',
                  'Failed to fetch day review for update payload, sending base update:',
                  err
                )
                sendUpdate(target)
              })
            return
          }
        } catch (err) {
          logger.warn(
            'main:notifyDataUpdated',
            'Failed during day review calculation, falling back to standard broadcast:',
            err
          )
        }
      }

      sendUpdate(target)
    }

    const syncAfterWrite = (target?: SyncTarget): void => {
      notifyDataUpdated(target)
      if (target) {
        dataManager.markDirty(target)
      }
      syncManager?.scheduleSyncAfterWrite(target)
    }

    const recallScheduler = new RecallScheduler({ dataManager, syncAfterWrite })
    recallScheduler.start()
    app.on('will-quit', () => recallScheduler.stop())

    const madLinkService = new MadLinkService({
      db: dataManager.getDb(),
      learningRepo: dataManager.learningRepo,
      offersRepo: dataManager.learningOffersRepo,
      settingsRepo: dataManager.settingsRepo,
      learningService: dataManager.learningService,
      userDataPath: dataManager.getDataPath(),
      onImported: async () => {
        await recallScheduler.materialize()
        notifyDataUpdated({ syncLearning: true })
      }
    })
    dataManager.learningService.setHooks({
      onMadChanged: () => madLinkService.scheduleWriteBack(),
      isTopicFolderLinked: (topicId) => madLinkService.isTopicFolderLinked(topicId)
    })
    madLinkService.start()
    app.on('will-quit', () => madLinkService.stop())

    // Register Domain IPC Controllers
    const logsController = new LogsIpcController({
      logsRepo: dataManager.logsRepo,
      analyticsService: dataManager.analyticsService,
      scheduler,
      syncAfterWrite,
      security,
      isQuitting: () => isQuitting
    })
    logsController.register()

    const goalsController = new GoalsIpcController({
      goalsRepo: dataManager.goalsRepo,
      settingsRepo: dataManager.settingsRepo,
      analyticsService: dataManager.analyticsService,
      learningService: dataManager.learningService,
      syncAfterWrite,
      security,
      isQuitting: () => isQuitting
    })
    goalsController.register()

    const horizonGoalsController = new HorizonGoalsIpcController({
      horizonGoalsRepo: dataManager.horizonGoalsRepo,
      syncAfterWrite,
      security,
      isQuitting: () => isQuitting
    })
    horizonGoalsController.register()

    const conditioningController = new ConditioningIpcController({
      conditioningRepo: dataManager.conditioningRepo,
      security,
      isQuitting: () => isQuitting
    })
    conditioningController.register()

    const learningController = new LearningIpcController({
      dataManager,
      syncAfterWrite,
      broadcastUpdate: notifyDataUpdated,
      security,
      onMadWriteBack: () => madLinkService.scheduleWriteBack()
    })
    learningController.register()

    const madLinkController = new MadLinkIpcController({
      madLinkService,
      getMainWindow: () => windowManager.getMainWindow(),
      security
    })
    madLinkController.register()

    const studyController = new StudyIpcController({
      studyService: dataManager.studyService,
      getMainWindow: () => windowManager.getMainWindow(),
      security
    })
    studyController.register()

    const reminderController = new ReminderIpcController({
      scheduler,
      security
    })
    reminderController.register()

    const onSyncedData = (target?: SyncTarget): void => {
      notifyDataUpdated(target)
      if (target?.syncLearning) {
        void recallScheduler.materialize()
        madLinkService.scheduleWriteBack()
      }
    }
    syncManager = new SyncManager(dataManager, scheduler, onSyncedData, () =>
      windowManager.getMainWindow()
    )
    app.on('browser-window-focus', () => {
      if (!isQuitting) {
        syncManager?.driveSync.syncOnFocus()
        void madLinkService.refresh()
      }
    })

    const trayGenerator = new TrayGenerator(() => windowManager.getMainWindow(), logNow)
    taskbarManager = new TaskbarManager(
      () => windowManager.getMainWindow(),
      trayGenerator,
      scheduler
    )

    const logBreak = (startMs: number, endMs: number): void => {
      const dates: string[] = []
      for (const { date, entry } of splitBreak(startMs, endMs)) {
        dataManager.logsRepo.upsertLog(entry, date)
        dates.push(date)
      }
      // While quitting, sync has already stopped; the change is synced on the next start
      if (dates.length > 0 && !isQuitting) syncAfterWrite({ logDates: dates })
    }

    const sessionController = new SessionIpcController({
      settingsRepo: dataManager.settingsRepo,
      scheduler,
      getTaskbarManager: () => taskbarManager,
      broadcastToWidget: (p: SessionTimerPayload) => windowManager.broadcastToWidget(p),
      getPromptWindow: () => windowManager.getPromptWindow(),
      getMainWindow: () => windowManager.getMainWindow(),
      isPromptVisible: () => windowManager.isPromptVisible(),
      logBreak,
      security
    })
    sessionController.register()
    // A session restored from the last run, often paused, ticks no update that would tell the
    // scheduler, taskbar and widget about it
    const restoredSession = sessionController.sessionService.getState()
    if (restoredSession.isActive) sessionController.dispatchSessionUpdate(restoredSession)

    try {
      powerMonitor.on('suspend', () => {
        sessionController.sessionService.handleSuspend()
      })
      powerMonitor.on('resume', () => {
        sessionController.sessionService.handleResume()
      })
    } catch (err) {
      logger.warn(
        'main:powerMonitor',
        'Failed to attach powerMonitor suspend/resume listeners:',
        err
      )
    }

    scheduler.setOnSettingsChanged(() => syncAfterWrite({ syncSettings: true }))
    scheduler.setOnResetSession(() => {
      if (sessionController.sessionService.getState().isActive) {
        sessionController.sessionService.stop()
        sessionController.dispatchSessionUpdate(sessionController.sessionService.getState())
      }
    })

    const systemController = new SystemIpcController({
      dataManager,
      scheduler,
      onDataDeleted: () => {
        void madLinkService.wipeEraFiles()
        const { sessionService } = sessionController
        if (sessionService.restartIdle()) {
          sessionController.dispatchSessionUpdate(sessionService.getState())
        }
      },
      getMainWindow: () => windowManager.getMainWindow(),
      getSyncManager: () => syncManager,
      syncAfterWrite,
      security
    })
    systemController.register()

    const settingsController = new SettingsIpcController({
      settingsService: scheduler.getSettingsService(),
      security
    })
    settingsController.register()

    const saveSession = (): void => {
      const state = sessionController.getLatestSessionState()
      if (state.isActive) {
        dataManager.settingsRepo.setActiveSession(state, true)
        return
      }
      const idleSince = state.emptyInProgressStartEpoch
      if (idleSince) logBreak(idleSince, Date.now())
      sessionController.sessionService.endIdle()
    }
    let isQuitCleanupStarted = false

    const updateService = new UpdateService({
      settingsRepo: dataManager.settingsRepo,
      broadcast: (ch, payload) => windowManager.broadcast(ch, payload),
      // Installing an update quits like any other quit, then exits without asking again
      prepareForExit: async () => {
        if (!isQuitCleanupStarted) await shutDown()
      },
      quitApp: () => {
        isQuitting = true
        app.exit(0)
      }
    })
    updateService.handlePostUpdateCleanup()
    updateService.startAutoCheckTimer()

    const updateController = new UpdateIpcController({
      updateService,
      security,
      isQuitting: () => isQuitting
    })
    updateController.register()

    if (process.platform === 'win32') {
      app.setUserTasks([
        {
          program: process.execPath,
          arguments: '--settings',
          iconPath: windowsIconPath,
          iconIndex: 0,
          title: 'Settings',
          description: 'Open era Settings'
        },
        {
          program: process.execPath,
          arguments: '--log-now',
          iconPath: windowsIconPath,
          iconIndex: 0,
          title: 'Log Now',
          description: 'Log focus activity now'
        }
      ])
    }

    const globalShortcutManager = new GlobalShortcutManager({
      onLog: logNow,
      onBringToFront: () => {
        showMainWindow()
      },
      onAddTask: () => {
        const win = showMainWindow()
        if (win && !win.isDestroyed() && win.webContents) {
          win.webContents.send(IpcChannels.NavigateTab, 'goals')
        }
      },
      onToggleSession: () => {
        const win = windowManager.getMainWindow()
        if (win && !win.isDestroyed() && win.webContents) {
          win.webContents.send(IpcChannels.SessionTogglePause)
        }
      },
      onQuickCapture: () => {
        const win = showMainWindow()
        if (win && !win.isDestroyed() && win.webContents) {
          win.webContents.send(IpcChannels.QuickCaptureOpen)
        }
      }
    })

    const initialSettings = scheduler.getSettingsService().getSettings()
    globalShortcutManager.registerAll(initialSettings.customShortcuts)

    scheduler.getSettingsService().addOnSettingsUpdated((newSettings, oldSettings) => {
      const showWidget = newSettings.showWidget !== false
      if (showWidget !== (oldSettings.showWidget !== false)) {
        windowManager.setWidgetVisible(showWidget)
      }
      if (
        JSON.stringify(newSettings.customShortcuts) !== JSON.stringify(oldSettings?.customShortcuts)
      ) {
        const { failed } = globalShortcutManager.registerAll(newSettings.customShortcuts)
        const duplicates = failed.filter((f) => f.reason === 'duplicate').map((f) => f.accelerator)
        const unavailable = failed
          .filter((f) => f.reason === 'unavailable')
          .map((f) => f.accelerator)
        const messages: string[] = []
        if (duplicates.length > 0) {
          messages.push(`${duplicates.join(', ')} is already used by another era shortcut.`)
        }
        if (unavailable.length > 0) {
          messages.push(`${unavailable.join(', ')} could not be set. Another app may be using it.`)
        }
        if (messages.length > 0) {
          showNativeNotification({
            kind: 'shortcut',
            title: 'Shortcut unavailable',
            body: messages.join(' ')
          })
        }
      }
    })

    const navigateSettings = (win: BrowserWindow | null): void => {
      if (!win) return
      const send = (): void => {
        if (!win.isDestroyed() && win.webContents) {
          win.webContents.send(IpcChannels.NavigateTab, 'settings')
        }
      }
      if (win.webContents.isLoading()) {
        win.webContents.once('did-finish-load', send)
      } else {
        send()
      }
    }

    app.on('second-instance', (_, commandLine) => {
      showMainWindow()
      if (commandLine.includes('--settings')) {
        navigateSettings(windowManager.getMainWindow())
      } else if (commandLine.includes('--log-now')) {
        logNow()
      }
    })

    if (process.argv.includes('--settings')) {
      navigateSettings(windowManager.getMainWindow())
    }

    if (process.argv.includes('--log-now')) logNow()

    let isAppReadyToQuit = false
    /** Saves state and releases everything, for a normal quit and before installing an update. */
    const shutDown = async (): Promise<void> => {
      isQuitCleanupStarted = true
      isQuitting = true
      try {
        globalShortcutManager.unregisterAll()
      } catch (err) {
        logger.warn('main:shortcuts', 'Failed to unregister shortcuts during app quit:', err)
      }

      // 1. Let a running sync finish, or stop it before the database closes
      await syncManager?.shutdown()

      // 2. Save persistent state while database and controllers are still active
      try {
        windowManager.saveWindowState()
        saveSession()
      } catch (err) {
        logger.error('main', 'Error saving session state on quit:', err)
      }

      // 3. Stop timers & background intervals
      try {
        scheduler.destroy()
        taskbarManager?.destroy()
        updateService.destroy()
      } catch (err) {
        logger.error('main', 'Error stopping background services on quit:', err)
      }

      // 4. Destroy IPC controllers so incoming/pending IPC calls do not query closed DB
      try {
        logsController.destroy()
        goalsController.destroy()
        horizonGoalsController.destroy()
        conditioningController.destroy()
        learningController.destroy()
        madLinkController.destroy()
        studyController.destroy()
        reminderController.unregister()
        sessionController.destroy()
        systemController.destroy()
        settingsController.destroy()
        updateController.destroy()
      } catch (err) {
        logger.error('main', 'Error destroying IPC controllers on quit:', err)
      }

      // 5. Destroy all windows so renderer execution, timers, and pending IPC invokes stop immediately
      try {
        windowManager.destroyAllWindows()
      } catch (err) {
        logger.error('main', 'Error destroying windows on quit:', err)
      }

      // 6. Safely close database connection
      try {
        dataManager.close()
      } catch (err) {
        logger.error('main', 'Error closing database on exit:', err)
      }
      logger.flushSync()
    }

    app.on('before-quit', async (event) => {
      if (isAppReadyToQuit) return
      event.preventDefault()
      // Closing the windows asks to quit again
      if (isQuitCleanupStarted) return
      await shutDown()
      isAppReadyToQuit = true
      app.quit()
    })

    const attachWindowCloseHandler = (win: BrowserWindow): void => {
      win.on('close', (event) => {
        if (!isQuitting) {
          event.preventDefault()
          win.hide()
          return false
        }
        return true
      })
      // Windows shuts down or signs out without asking the app to quit
      win.on('session-end', () => {
        if (isQuitCleanupStarted) return
        isQuitCleanupStarted = true
        isQuitting = true
        try {
          saveSession()
        } catch (err) {
          logger.error('main', 'Error saving session at shutdown:', err)
        }
        // Nothing may wait here, so everything that would use the database stops at once
        try {
          syncManager?.destroy()
          scheduler.stopTimer()
          taskbarManager?.destroy()
          updateService.destroy()
          sessionController.destroy()
        } catch (err) {
          logger.error('main', 'Error stopping background work at shutdown:', err)
        }
        dataManager.close()
        logger.flushSync()
      })
    }
    attachWindowCloseHandler(mainWindow)

    /** Brings the main window up, making it again if it was closed for good, with all bound to it. */
    const showMainWindow = (): BrowserWindow => {
      let win = windowManager.getMainWindow()
      if (!win) {
        win = windowManager.createMainWindow()
        attachWindowCloseHandler(win)
        taskbarManager?.rebindWindow(win)
      } else {
        windowManager.focusOrRestoreMainWindow()
      }
      windowManager.rebindAuxiliaryWindows(win)
      return win
    }

    app.on('activate', () => {
      showMainWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
