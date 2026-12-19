import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import {
  isGroupColorId,
  type GetGoalsPayload,
  type AddGoalPayload,
  type UpdateGoalPayload,
  type UpdateGoalsPayload,
  type DeleteGoalPayload,
  type DeleteGoalsPayload,
  type RestoreGoalPayload,
  type RestoreGoalsPayload,
  type HardDeleteGoalPayload,
  type CarryGoalPayload,
  type CarryGoalsPayload,
  type ReopenGoalPayload,
  type SetGroupColorPayload,
  type DeleteGroupColorPayload,
  type RenameGroupPayload
} from '@shared/types/task'
import {
  isValidDateString,
  isValidId,
  isValidIdArray,
  isValidGoalObject
} from '../platform/ipcSecurity'
import { logger } from '../platform/logger'
import { isValidGroupTag } from '../platform/settingsSanitizer'
import type { GoalsRepository } from '../repositories/GoalsRepository'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import type { AnalyticsService } from '../services/AnalyticsService'
import type { LearningService } from '../services/LearningService'
import type { SyncTarget } from '../sync/syncUtils'

export interface GoalsIpcDependencies {
  goalsRepo: GoalsRepository
  settingsRepo: SettingsRepository
  analyticsService: AnalyticsService
  learningService: LearningService
  syncAfterWrite: (target?: SyncTarget) => void
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow?: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
  isQuitting?: () => boolean
}

export class GoalsIpcController {
  private deps: GoalsIpcDependencies

  constructor(deps: GoalsIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { goalsRepo, settingsRepo, analyticsService, learningService, syncAfterWrite, security } =
      this.deps

    ipcMain.handle(IpcChannels.GetGoals, async (event, payload?: GetGoalsPayload) => {
      if (security.assertSenderIsAppWindow) {
        security.assertSenderIsAppWindow(event)
      } else {
        security.assertSenderIsMainWindowOrPrompt(event)
      }
      if (this.deps.isQuitting?.()) return []
      if (!payload || !isValidDateString(payload.date)) return []
      try {
        const { date } = payload
        // Only reads: the main process turns due learning revisions into tasks
        if (date === goalsRepo.getTodayDate()) return await goalsRepo.getBoardGoals(date, true)
        return await goalsRepo.getGoals(date)
      } catch (err) {
        logger.error('goals:ipc', `Failed to get goals for date ${payload.date}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.AddGoal, async (event, payload?: AddGoalPayload) => {
      security.assertSenderIsMainWindowOrPrompt(event)
      if (
        !payload ||
        !isValidDateString(payload.date) ||
        typeof payload.title !== 'string' ||
        !payload.title.trim()
      ) {
        throw new Error('Invalid AddGoal payload')
      }
      try {
        const {
          date,
          title,
          deadline,
          note,
          groupTag,
          groupColor,
          sortOrder,
          status,
          learningTrackId,
          learningStage,
          goalType
        } = payload
        const goal = await goalsRepo.addGoal(
          date,
          title,
          deadline,
          note,
          groupTag,
          groupColor,
          sortOrder,
          status,
          learningTrackId,
          learningStage,
          goalType
        )
        await learningService.onGoalsSaved([goal])
        syncAfterWrite({ goalDates: [date] })
        return goal
      } catch (err) {
        logger.error('goals:ipc', 'Failed to add goal:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.UpdateGoal, async (event, payload?: UpdateGoalPayload) => {
      security.assertSenderIsMainWindowOrPrompt(event)
      if (!payload || !isValidDateString(payload.date) || !isValidGoalObject(payload.goal)) {
        throw new Error('Invalid UpdateGoal payload')
      }
      try {
        const { date, goal } = payload
        const before = learningService.captureStatuses([goal.id])
        const updatedGoal = await goalsRepo.updateGoal(date, goal)
        await learningService.onGoalsSaved([updatedGoal], before)
        const targetDates = [date]
        if (goal.date && goal.date !== date) {
          targetDates.push(goal.date)
        }
        const today = goalsRepo.getTodayDate()
        if (!targetDates.includes(today)) {
          targetDates.push(today)
        }
        syncAfterWrite({ goalDates: targetDates })
        return updatedGoal
      } catch (err) {
        logger.error('goals:ipc', 'Failed to update goal:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.UpdateGoals, async (event, payload?: UpdateGoalsPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !Array.isArray(payload.goals) || !payload.goals.every(isValidGoalObject)) {
        throw new Error('Invalid UpdateGoals payload')
      }
      try {
        const { goals } = payload
        const before = learningService.captureStatuses(goals.map((g) => g.id))
        const updatedGoals = await goalsRepo.updateGoals(goals)
        await learningService.onGoalsSaved(updatedGoals, before)
        const affectedDates = Array.from(new Set(goals.map((g) => g.date).filter(Boolean)))
        const today = goalsRepo.getTodayDate()
        if (!affectedDates.includes(today)) {
          affectedDates.push(today)
        }
        syncAfterWrite({ goalDates: affectedDates.length > 0 ? affectedDates : undefined })
        return updatedGoals
      } catch (err) {
        logger.error('goals:ipc', 'Failed to update goals in batch:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.DeleteGoal, async (event, payload?: DeleteGoalPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid DeleteGoal payload')
      try {
        const { goalId } = payload
        const goalDate = await goalsRepo.deleteGoal(goalId)
        syncAfterWrite(goalDate ? { goalDates: [goalDate] } : undefined)
        return { success: true }
      } catch (err) {
        logger.error('goals:ipc', `Failed to delete goal ${payload.goalId}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.DeleteGoals, async (event, payload?: DeleteGoalsPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !isValidIdArray(payload.goalIds)) {
        throw new Error('Invalid DeleteGoals payload')
      }
      try {
        const { goalIds } = payload
        const { dates, count } = await goalsRepo.deleteGoals(goalIds)
        syncAfterWrite(dates.length > 0 ? { goalDates: dates } : undefined)
        return { success: true, count }
      } catch (err) {
        logger.error('goals:ipc', 'Failed to delete goals in batch:', err)
        throw err
      }
    })

    ipcMain.handle(
      IpcChannels.GoalsGetDeleted,
      async (event, payload?: { limit?: number; offset?: number; query?: string }) => {
        security.assertSenderIsMainWindow(event)
        try {
          const limit = Math.max(1, Math.min(payload?.limit ?? 50, 200))
          const offset = Math.max(0, payload?.offset ?? 0)
          const query = typeof payload?.query === 'string' ? payload.query.trim() : undefined
          const goals = await goalsRepo.getDeletedGoals(limit, offset, query)
          const totalCount = await goalsRepo.getDeletedGoalsCount(query)
          return { goals, totalCount }
        } catch (err) {
          logger.error('goals:ipc', 'Failed to get deleted goals:', err)
          throw err
        }
      }
    )

    ipcMain.handle(IpcChannels.GoalsRestore, async (event, payload?: RestoreGoalPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid RestoreGoal payload')
      try {
        const { goalId } = payload
        const restored = await goalsRepo.restoreGoal(goalId)
        if (restored) {
          syncAfterWrite({ goalDates: [restored.date] })
        }
        return restored
      } catch (err) {
        logger.error('goals:ipc', `Failed to restore goal ${payload.goalId}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.GoalsRestoreBatch, async (event, payload?: RestoreGoalsPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !isValidIdArray(payload.goalIds))
        throw new Error('Invalid RestoreGoals payload')
      try {
        const { goalIds } = payload
        const restored = await goalsRepo.restoreGoals(goalIds)
        if (restored.length > 0) {
          const affectedDates = Array.from(new Set(restored.map((g) => g.date)))
          syncAfterWrite({ goalDates: affectedDates })
        }
        return restored
      } catch (err) {
        logger.error('goals:ipc', 'Failed to restore goals in batch:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.GoalsHardDelete, async (event, payload?: HardDeleteGoalPayload) => {
      security.assertSenderIsMainWindow(event)
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid GoalsHardDelete payload')
      try {
        const result = await goalsRepo.hardDeleteGoal(payload.goalId)
        if (result.success) {
          syncAfterWrite({
            syncPurged: true,
            goalDates: result.date ? [result.date] : undefined
          })
        }
        return { success: result.success }
      } catch (err) {
        logger.error('goals:ipc', `Failed to hard delete goal ${payload.goalId}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.GoalsEmptyTrash, async (event) => {
      security.assertSenderIsMainWindow(event)
      try {
        const { count, affectedDates } = await goalsRepo.emptyTrash()
        if (count > 0) {
          syncAfterWrite({
            syncPurged: true,
            goalDates: affectedDates.length > 0 ? affectedDates : undefined
          })
        }
        return { success: true, count }
      } catch (err) {
        logger.error('goals:ipc', 'Failed to empty trash:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.CarryGoal, async (event, payload?: CarryGoalPayload) => {
      security.assertSenderIsMainWindow(event)
      if (
        !payload ||
        !isValidDateString(payload.fromDate) ||
        !isValidDateString(payload.toDate) ||
        !isValidId(payload.goalId)
      ) {
        throw new Error('Invalid CarryGoal payload')
      }
      try {
        const { fromDate, toDate, goalId } = payload
        const goal = await goalsRepo.carryGoal(fromDate, toDate, goalId)
        syncAfterWrite({ goalDates: [fromDate, toDate] })
        return goal
      } catch (err) {
        logger.error('goals:ipc', `Failed to carry goal ${payload.goalId}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.ReopenGoal, async (event, payload?: ReopenGoalPayload) => {
      security.assertSenderIsMainWindow(event)
      if (
        !payload ||
        !isValidId(payload.goalId) ||
        !isValidDateString(payload.toDate) ||
        (payload.title !== undefined &&
          (typeof payload.title !== 'string' || !payload.title.trim()))
      ) {
        throw new Error('Invalid ReopenGoal payload')
      }
      try {
        const { goalId, toDate, title } = payload
        const source = await goalsRepo.getGoalById(goalId)
        const goal = await goalsRepo.reopenGoal(goalId, toDate, title)
        // The learning track hears of it as a reopening, whichever copy goes on
        if (source?.status === 'done') {
          await learningService.onGoalsSaved([goal], new Map([[goal.id, 'done']]))
        }
        syncAfterWrite({ goalDates: Array.from(new Set([source?.date ?? toDate, toDate])) })
        return goal
      } catch (err) {
        logger.error('goals:ipc', `Failed to reopen goal ${payload.goalId}:`, err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.CarryGoals, async (event, payload?: CarryGoalsPayload) => {
      security.assertSenderIsMainWindow(event)
      if (
        !payload ||
        !isValidDateString(payload.fromDate) ||
        !isValidDateString(payload.toDate) ||
        !isValidIdArray(payload.goalIds)
      ) {
        throw new Error('Invalid CarryGoals payload')
      }
      try {
        const { fromDate, toDate, goalIds } = payload
        const goals = await goalsRepo.carryGoals(fromDate, toDate, goalIds)
        syncAfterWrite({ goalDates: [fromDate, toDate] })
        return goals
      } catch (err) {
        logger.error('goals:ipc', 'Failed to carry goals in batch:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.GoalsGetLoggedMinutes, async (event, goalIds?: string[]) => {
      security.assertSenderIsMainWindowOrPrompt(event)
      if (goalIds !== undefined && !isValidIdArray(goalIds)) {
        throw new Error('Invalid GoalsGetLoggedMinutes payload')
      }
      try {
        return await analyticsService.getGoalLoggedMinutesMap(goalIds)
      } catch (err) {
        logger.error('goals:ipc', 'Failed to get logged minutes map:', err)
        throw err
      }
    })

    ipcMain.handle(IpcChannels.SetGroupColor, async (event, payload?: SetGroupColorPayload) => {
      security.assertSenderIsMainWindow(event)
      if (
        !isValidGroupTag(payload?.tag) ||
        !isGroupColorId(payload.color) ||
        typeof payload.recolorTasks !== 'boolean'
      ) {
        throw new Error('Invalid SetGroupColor payload')
      }
      try {
        const { tag, color, recolorTasks } = payload
        const affectedDates = await goalsRepo.updateGroupColorAcrossGoals(tag, color, recolorTasks)
        syncAfterWrite({ syncSettings: true, goalDates: affectedDates })
        return { success: true }
      } catch (err) {
        logger.error('goals:ipc', `Failed to set group color for tag ${payload.tag}:`, err)
        throw err
      }
    })

    ipcMain.handle(
      IpcChannels.DeleteGroupColor,
      async (event, payload?: DeleteGroupColorPayload) => {
        security.assertSenderIsMainWindow(event)
        if (!isValidGroupTag(payload?.tag)) throw new Error('Invalid DeleteGroupColor payload')
        try {
          const { tag } = payload
          settingsRepo.deleteGroupColor(tag)
          syncAfterWrite({ syncSettings: true })
          return { success: true }
        } catch (err) {
          logger.error('goals:ipc', `Failed to delete group color for tag ${payload.tag}:`, err)
          throw err
        }
      }
    )

    ipcMain.handle(IpcChannels.RenameGroup, async (event, payload?: RenameGroupPayload) => {
      security.assertSenderIsMainWindow(event)
      if (
        !isValidGroupTag(payload?.oldTag) ||
        typeof payload.newTag !== 'string' ||
        payload.newTag.length > 100 ||
        (payload.newColor !== undefined && !isGroupColorId(payload.newColor))
      ) {
        throw new Error('Invalid RenameGroup payload')
      }
      try {
        const { oldTag, newTag, newColor } = payload
        const affectedDates = await goalsRepo.renameGroupAcrossGoals(oldTag, newTag, newColor)
        syncAfterWrite({ syncSettings: true, goalDates: affectedDates })
        return { success: true }
      } catch (err) {
        logger.error(
          'goals:ipc',
          `Failed to rename group from ${payload.oldTag} to ${payload.newTag}:`,
          err
        )
        throw err
      }
    })
  }

  public destroy(): void {
    const channels = [
      IpcChannels.GetGoals,
      IpcChannels.AddGoal,
      IpcChannels.UpdateGoal,
      IpcChannels.UpdateGoals,
      IpcChannels.DeleteGoal,
      IpcChannels.DeleteGoals,
      IpcChannels.GoalsGetDeleted,
      IpcChannels.GoalsRestore,
      IpcChannels.GoalsRestoreBatch,
      IpcChannels.GoalsHardDelete,
      IpcChannels.GoalsEmptyTrash,
      IpcChannels.CarryGoal,
      IpcChannels.CarryGoals,
      IpcChannels.ReopenGoal,
      IpcChannels.GoalsGetLoggedMinutes,
      IpcChannels.SetGroupColor,
      IpcChannels.DeleteGroupColor,
      IpcChannels.RenameGroup
    ]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('goals:ipc', `Failed to remove handler for ${channel}:`, err)
      }
    }
  }
}
