import { ipcMain, powerMonitor } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type ReminderStatus } from '@shared/types/session'
import { DEFAULT_SNOOZE_MINUTES } from '@shared/types/session'
import { hidePromptWindow, showPromptWindow } from '../windows/prompt'
import { removeHandlers } from '../platform/ipcSecurity'
import { logger } from '../platform/logger'
import type { ReminderScheduler } from '../scheduler/scheduler'

export interface ReminderIpcDependencies {
  scheduler: ReminderScheduler
  security: {
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

const REMINDER_INVOKE_CHANNELS = [
  IpcChannels.RemindGetStatus,
  IpcChannels.GetSystemIdleSeconds
] as const

export class ReminderIpcController {
  private deps: ReminderIpcDependencies
  private unsubscribers: Array<() => void> = []

  constructor(deps: ReminderIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { scheduler, security } = this.deps

    this.unregister()

    const addListener = <A extends unknown[]>(
      channel: IpcChannels,
      handler: (event: Electron.IpcMainEvent, ...args: A) => void
    ): void => {
      const wrapped = (event: Electron.IpcMainEvent, ...args: A): void => {
        security.assertSenderIsAppWindow(event)
        handler(event, ...args)
      }
      ipcMain.on(channel, wrapped)
      this.unsubscribers.push(() => {
        try {
          ipcMain.removeListener(channel, wrapped)
        } catch (err) {
          logger.warn('reminder:ipc', `Failed to remove ${channel} listener:`, err)
        }
      })
    }

    addListener(IpcChannels.RemindSnooze, (_event, minutes?: number) => {
      scheduler.snooze(
        typeof minutes === 'number' && minutes > 0 ? minutes : DEFAULT_SNOOZE_MINUTES
      )
      hidePromptWindow()
    })

    addListener(IpcChannels.RemindSubmit, () => {
      scheduler.resetBlockAndTimer({ keepSession: true })
      hidePromptWindow()
    })

    addListener(IpcChannels.PromptShow, () => {
      scheduler.notifyPromptTriggered()
      showPromptWindow()
    })

    addListener(IpcChannels.PromptSessionEnd, () => {
      scheduler.promptSessionEnd()
    })

    addListener(IpcChannels.PromptHide, () => {
      scheduler.notifyPromptHidden()
      hidePromptWindow()
    })

    ipcMain.handle(IpcChannels.RemindGetStatus, (event): ReminderStatus => {
      security.assertSenderIsAppWindow(event)
      return scheduler.getStatus()
    })

    ipcMain.handle(IpcChannels.GetSystemIdleSeconds, (event): number => {
      security.assertSenderIsAppWindow(event)
      return powerMonitor.getSystemIdleTime()
    })
  }

  public unregister(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe()
    }
    this.unsubscribers = []

    removeHandlers(REMINDER_INVOKE_CHANNELS, 'reminder:ipc')
  }
}
