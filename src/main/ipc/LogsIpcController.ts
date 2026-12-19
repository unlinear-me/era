import { capProductiveMinutes } from '@shared/breaks'
import { findSameWork, mergeSameWork } from '@shared/sessionWork'
import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type LogEntry } from '@shared/types/log'
import { localDateStr } from '@shared/date'
import { isValidDateString, isValidId, handleChannel } from '../platform/ipcSecurity'
import { logger } from '../platform/logger'
import type { LogsRepository } from '../repositories/LogsRepository'
import type { AnalyticsService } from '../services/AnalyticsService'
import type { ReminderScheduler } from '../scheduler/scheduler'
import type { SyncTarget } from '../sync/syncUtils'

export interface LogsIpcDependencies {
  logsRepo: LogsRepository
  analyticsService: AnalyticsService
  scheduler: ReminderScheduler
  syncAfterWrite: (target?: SyncTarget) => void
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
  isQuitting?: () => boolean
}

export class LogsIpcController {
  private deps: LogsIpcDependencies

  constructor(deps: LogsIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { logsRepo, analyticsService, scheduler, syncAfterWrite, security } = this.deps

    const withoutBreaks = async (date: string, entry: LogEntry): Promise<LogEntry> => {
      // Breaks are filed under the calendar day, which can differ from the task's own date
      const dates = new Set([date])
      for (const iso of [entry.startedAt, entry.endedAt]) {
        if (iso && !Number.isNaN(Date.parse(iso))) dates.add(localDateStr(new Date(iso)))
      }
      const nearby = (await Promise.all([...dates].map((d) => logsRepo.getLogs(d)))).flat()
      return capProductiveMinutes(entry, nearby)
    }

    handleChannel(IpcChannels.GetLogs, 'app', security, async (_, payload) => {
      if (this.deps.isQuitting?.()) return []
      if (!payload || !isValidDateString(payload.date)) return []
      return await logsRepo.getLogs(payload.date)
    })

    handleChannel(IpcChannels.AppendLog, 'main_or_prompt', security, async (_, payload) => {
      if (
        !payload ||
        !isValidDateString(payload.date) ||
        !payload.entry ||
        !isValidId(payload.entry.id)
      ) {
        throw new Error('Invalid AppendLog payload')
      }
      const { date, entry, isCheckIn } = payload
      logger.debug('ipc', `AppendLog ${date}: id=${entry.id}`)
      const timedEntry = isCheckIn ? scheduler.enrichLogWithCurrentBlock(entry) : entry
      // Saving the same work twice keeps one entry, whichever window saved it first
      const same = findSameWork(timedEntry, await logsRepo.getLogs(date))
      if (same) logger.info('ipc', `AppendLog ${date}: ${entry.id} is the same work as ${same.id}`)
      const toSave = same ? mergeSameWork(same, timedEntry) : timedEntry
      const result = await logsRepo.appendLog(date, await withoutBreaks(date, toSave))
      if (isCheckIn) {
        scheduler.resetBlockAndTimer()
      }
      syncAfterWrite({ logDates: [date] })
      return result
    })

    handleChannel(IpcChannels.GetHeatmap, 'app', security, async (_, payload) => {
      if (this.deps.isQuitting?.()) return {}
      return await analyticsService.getHeatmapBreakdown(payload?.startDate)
    })

    handleChannel(IpcChannels.GetDayReview, 'app', security, async (_, payload) => {
      if (this.deps.isQuitting?.()) return null
      if (!payload || !isValidDateString(payload.date)) return null
      return await analyticsService.getDayReview(payload.date, {
        ownTasksOnly: payload.ownTasksOnly === true
      })
    })
  }

  public destroy(): void {
    const channels = [
      IpcChannels.GetLogs,
      IpcChannels.AppendLog,
      IpcChannels.GetHeatmap,
      IpcChannels.GetDayReview
    ]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('logs:ipc', `Failed to remove handler for ${channel}:`, err)
      }
    }
  }
}
