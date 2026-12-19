import { ipcMain, powerMonitor } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type ReminderStatus } from '@shared/types/session'
import { hidePromptWindow, showPromptWindow } from '../windows/prompt'
import { logger } from '../platform/logger'
import type { ReminderScheduler } from '../scheduler/scheduler'

export interface ReminderIpcDependencies {
  scheduler: ReminderScheduler
  hidePromptWindow?: () => void
  showPromptWindow?: () => void
  security: {
    assertSenderIsMainWindowOrPrompt?: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

export class ReminderIpcController {
  private deps: ReminderIpcDependencies
  private snoozeHandler: ((event: Electron.IpcMainEvent, minutes?: number) => void) | null = null
  private submitHandler: ((event: Electron.IpcMainEvent) => void) | null = null
  private showPromptHandler: ((event: Electron.IpcMainEvent) => void) | null = null
  private sessionEndHandler: ((event: Electron.IpcMainEvent) => void) | null = null
  private hidePromptHandler: ((event: Electron.IpcMainEvent) => void) | null = null

  constructor(deps: ReminderIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { scheduler, security } = this.deps
    const hidePrompt = this.deps.hidePromptWindow ?? hidePromptWindow
    const showPrompt = this.deps.showPromptWindow ?? showPromptWindow

    this.unregister()

    const assertAuthorizedApp = (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ): void => {
      security.assertSenderIsAppWindow(event)
    }

    this.snoozeHandler = (event, minutes?: number) => {
      assertAuthorizedApp(event)
      scheduler.snooze(typeof minutes === 'number' && minutes > 0 ? minutes : 5)
      hidePrompt()
    }

    this.submitHandler = (event) => {
      assertAuthorizedApp(event)
      scheduler.resetBlockAndTimer({ keepSession: true })
      hidePrompt()
    }

    this.showPromptHandler = (event) => {
      assertAuthorizedApp(event)
      scheduler.notifyPromptTriggered()
      showPrompt()
    }

    this.sessionEndHandler = (event) => {
      assertAuthorizedApp(event)
      scheduler.promptSessionEnd()
    }

    this.hidePromptHandler = (event) => {
      security.assertSenderIsAppWindow(event)
      scheduler.notifyPromptHidden()
      hidePrompt()
    }

    ipcMain.on(IpcChannels.RemindSnooze, this.snoozeHandler)
    ipcMain.on(IpcChannels.RemindSubmit, this.submitHandler)
    ipcMain.on(IpcChannels.PromptShow, this.showPromptHandler)
    ipcMain.on(IpcChannels.PromptSessionEnd, this.sessionEndHandler)
    ipcMain.on(IpcChannels.PromptHide, this.hidePromptHandler)

    ipcMain.handle(IpcChannels.RemindGetStatus, (event): ReminderStatus => {
      assertAuthorizedApp(event)
      return scheduler.getStatus()
    })

    ipcMain.handle(IpcChannels.GetSystemIdleSeconds, (event): number => {
      assertAuthorizedApp(event)
      return powerMonitor.getSystemIdleTime()
    })
  }

  public unregister(): void {
    if (this.showPromptHandler) {
      try {
        ipcMain.removeListener(IpcChannels.PromptShow, this.showPromptHandler)
      } catch (err) {
        logger.warn('reminder:ipc', 'Failed to remove PromptShow listener:', err)
      }
      this.showPromptHandler = null
    }

    if (this.sessionEndHandler) {
      try {
        ipcMain.removeListener(IpcChannels.PromptSessionEnd, this.sessionEndHandler)
      } catch (err) {
        logger.warn('reminder:ipc', 'Failed to remove PromptSessionEnd listener:', err)
      }
      this.sessionEndHandler = null
    }

    if (this.hidePromptHandler) {
      try {
        ipcMain.removeListener(IpcChannels.PromptHide, this.hidePromptHandler)
      } catch (err) {
        logger.warn('reminder:ipc', 'Failed to remove PromptHide listener:', err)
      }
      this.hidePromptHandler = null
    }

    if (this.snoozeHandler) {
      try {
        ipcMain.removeListener(IpcChannels.RemindSnooze, this.snoozeHandler)
      } catch (err) {
        logger.warn('reminder:ipc', 'Failed to remove RemindSnooze listener:', err)
      }
      this.snoozeHandler = null
    }

    if (this.submitHandler) {
      try {
        ipcMain.removeListener(IpcChannels.RemindSubmit, this.submitHandler)
      } catch (err) {
        logger.warn('reminder:ipc', 'Failed to remove RemindSubmit listener:', err)
      }
      this.submitHandler = null
    }

    for (const channel of [IpcChannels.RemindGetStatus, IpcChannels.GetSystemIdleSeconds]) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('reminder:ipc', `Failed to remove ${channel} handler:`, err)
      }
    }
  }
}
