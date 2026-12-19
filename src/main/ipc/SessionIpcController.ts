import { ipcMain, type BrowserWindow, powerMonitor } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type SessionTimerPayload } from '@shared/types/session'
import { isValidSessionTimerPayload } from '../platform/ipcSecurity'
import { logger } from '../platform/logger'
import { SessionService } from '../services/SessionService'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import type { ReminderScheduler } from '../scheduler/scheduler'
import type { TaskbarManager } from '../platform/taskbarManager'

export interface SessionIpcDependencies {
  settingsRepo: SettingsRepository
  scheduler: ReminderScheduler
  sessionService?: SessionService
  getTaskbarManager: () => TaskbarManager | null
  broadcastToWidget: (payload: SessionTimerPayload) => void
  getPromptWindow: () => BrowserWindow | null
  getMainWindow?: () => BrowserWindow | null
  isPromptVisible: () => boolean
  logBreak: (startMs: number, endMs: number) => void
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

/** How often a locked screen is checked for an unlock the OS did not report. */
const LOCK_WATCH_MS = 5000

export class SessionIpcController {
  private deps: SessionIpcDependencies
  public readonly sessionService: SessionService
  private powerLockHandler: (() => void) | null = null
  private powerUnlockHandler: (() => void) | null = null
  private lockWatchId: NodeJS.Timeout | null = null
  private pausedByLock = false
  /** The newest timer for each window that is still loading. */
  private waitingForLoad = new WeakMap<Electron.WebContents, SessionTimerPayload>()

  constructor(deps: SessionIpcDependencies) {
    this.deps = deps
    this.sessionService =
      deps.sessionService ??
      new SessionService({
        settingsRepo: deps.settingsRepo,
        onTick: (payload) => this.dispatchSessionUpdate(payload),
        onBreakEnded: deps.logBreak
      })
  }

  /**
   * Sends the timer to a window. While the window loads only the newest payload waits, behind a
   * single listener: the timer ticks every second, and older payloads are out of date.
   */
  private sendTimer(win: BrowserWindow, payload: SessionTimerPayload, label: string): void {
    if (win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return
    const contents = win.webContents
    const send = (latest: SessionTimerPayload): void => {
      try {
        contents.send(IpcChannels.UpdateSessionTimer, latest)
      } catch (err) {
        logger.warn('session:ipc', `Failed to send UpdateSessionTimer to ${label}:`, err)
      }
    }
    if (!contents.isLoading()) {
      this.waitingForLoad.delete(contents)
      send(payload)
      return
    }
    const isWaiting = this.waitingForLoad.has(contents)
    this.waitingForLoad.set(contents, payload)
    if (isWaiting) return
    contents.once('did-finish-load', () => {
      const latest = this.waitingForLoad.get(contents)
      this.waitingForLoad.delete(contents)
      if (latest && !win.isDestroyed() && !contents.isDestroyed()) send(latest)
    })
  }

  public getLatestSessionState(): SessionTimerPayload {
    return this.sessionService.getState()
  }

  public dispatchSessionUpdate(
    payload: SessionTimerPayload,
    excludeSenderWebContentsId?: number
  ): void {
    const {
      scheduler,
      getTaskbarManager,
      broadcastToWidget,
      getPromptWindow,
      getMainWindow,
      isPromptVisible
    } = this.deps

    try {
      scheduler.updateFocusSession(payload)
      const taskbarManager = getTaskbarManager()
      if (taskbarManager) {
        taskbarManager.updateSession(payload)
      }
      broadcastToWidget(payload)

      const mainWin = getMainWindow?.()
      if (
        mainWin &&
        !mainWin.isDestroyed() &&
        mainWin.webContents?.id !== excludeSenderWebContentsId
      ) {
        this.sendTimer(mainWin, payload, 'main window')
      }

      if (isPromptVisible()) {
        const promptWin = getPromptWindow()
        if (
          promptWin &&
          !promptWin.isDestroyed() &&
          promptWin.webContents?.id !== excludeSenderWebContentsId
        ) {
          this.sendTimer(promptWin, payload, 'prompt window')
        }
      }
    } catch (err) {
      logger.error('session:ipc', 'Error dispatching session update:', err)
    }
  }

  public register(): void {
    const { security } = this.deps

    ipcMain.handle(IpcChannels.GetSessionState, (event) => {
      security.assertSenderIsAppWindow(event)
      return this.sessionService.getState()
    })

    ipcMain.on(IpcChannels.UpdateSessionTimer, (event, payload: SessionTimerPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!isValidSessionTimerPayload(payload)) {
        logger.warn('ipc:security', 'Rejected invalid UpdateSessionTimer payload')
        return
      }
      if (!payload.isActive) {
        this.pausedByLock = false
        this.stopLockWatch()
      }
      this.sessionService.updateTimer(payload)
      // Exclude sender so MainWindow does not receive an echo of its own timer update
      this.dispatchSessionUpdate(this.sessionService.getState(), event.sender.id)
    })

    ipcMain.on(IpcChannels.SessionQuickAction, (event, action, payload?: unknown) => {
      security.assertSenderIsAppWindow(event)
      // Only a check-in the user can see may count as unanswered
      if (action === 'start-afk-break' && !this.deps.isPromptVisible()) {
        logger.warn('session:ipc', 'Ignored AFK break request from a hidden check-in prompt')
        return
      }
      const mainWin = this.deps.getMainWindow?.()
      if (mainWin && !mainWin.isDestroyed() && mainWin.webContents) {
        mainWin.webContents.send(
          IpcChannels.SessionQuickAction,
          action,
          typeof payload === 'string' ? payload : undefined
        )
      }
    })

    this.powerLockHandler = () => {
      logger.info('session:power', 'Screen locked (Win+L / Mac lock), pausing focus timer')
      const state = this.sessionService.getState()
      if (state.isActive && !state.isPaused && !state.isBreak && !state.isAfk) {
        this.pausedByLock = true
        this.startLockWatch()
        const mainWin = this.deps.getMainWindow?.()
        if (mainWin && !mainWin.isDestroyed() && mainWin.webContents) {
          mainWin.webContents.send(IpcChannels.SessionQuickAction, 'pause')
        }
      }
    }

    this.powerUnlockHandler = () => {
      logger.info('session:power', 'Screen unlocked')
      this.handleUnlock()
    }

    try {
      powerMonitor.on('lock-screen', this.powerLockHandler)
      powerMonitor.on('unlock-screen', this.powerUnlockHandler)
    } catch (err) {
      logger.warn('session:ipc', 'Failed to attach powerMonitor lock/unlock listeners:', err)
    }
  }

  private handleUnlock(): void {
    this.stopLockWatch()
    if (!this.pausedByLock) return
    this.pausedByLock = false
    const state = this.sessionService.getState()
    if (state.isActive) {
      logger.info('session:power', 'Resuming focus timer after screen unlock')
      const mainWin = this.deps.getMainWindow?.()
      if (mainWin && !mainWin.isDestroyed() && mainWin.webContents) {
        mainWin.webContents.send(IpcChannels.SessionQuickAction, 'resume')
      }
    }
  }

  /**
   * The OS can fail to report an unlock (lock, then sleep, then wake), which would leave the timer
   * paused until the user manually resumes. Input on an active screen counts as an unlock.
   */
  private startLockWatch(): void {
    if (this.lockWatchId) return
    this.lockWatchId = setInterval(() => {
      let idleState: string
      try {
        idleState = powerMonitor.getSystemIdleState(LOCK_WATCH_MS / 1000)
      } catch (err) {
        logger.debug('session:power', 'Could not read system idle state:', err)
        return
      }
      if (idleState !== 'active') return
      logger.info(
        'session:power',
        'Input on an unlocked screen without an unlock event, resuming focus timer'
      )
      this.handleUnlock()
    }, LOCK_WATCH_MS)
  }

  private stopLockWatch(): void {
    if (this.lockWatchId) {
      clearInterval(this.lockWatchId)
      this.lockWatchId = null
    }
  }

  public destroy(): void {
    this.stopLockWatch()
    this.pausedByLock = false

    if (this.powerLockHandler) {
      try {
        powerMonitor.removeListener('lock-screen', this.powerLockHandler)
      } catch (err) {
        logger.warn('session:ipc', 'Failed to remove powerMonitor lock-screen listener:', err)
      }
      this.powerLockHandler = null
    }

    if (this.powerUnlockHandler) {
      try {
        powerMonitor.removeListener('unlock-screen', this.powerUnlockHandler)
      } catch (err) {
        logger.warn('session:ipc', 'Failed to remove powerMonitor unlock-screen listener:', err)
      }
      this.powerUnlockHandler = null
    }

    try {
      this.sessionService.destroy()
    } catch (err) {
      logger.error('session:ipc', 'Error destroying sessionService:', err)
    }

    try {
      ipcMain.removeHandler(IpcChannels.GetSessionState)
    } catch (err) {
      logger.error('session:ipc', 'Error removing GetSessionState handler:', err)
    }

    try {
      ipcMain.removeAllListeners(IpcChannels.UpdateSessionTimer)
      ipcMain.removeAllListeners(IpcChannels.SessionQuickAction)
    } catch (err) {
      logger.error('session:ipc', 'Error removing UpdateSessionTimer listeners:', err)
    }
  }
}
