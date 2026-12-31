import { IpcChannels } from '@shared/types/ipc'
import { isGroupColorId, isTaskTier } from '@shared/types/task'
import {
  handleChannel,
  removeHandlers,
  isValidDateString,
  isValidId,
  isValidIdArray,
  isValidGoalObject
} from '../platform/ipcSecurity'
import { isValidGroupTag, MAX_GROUP_TAG_LENGTH } from '../platform/settingsSanitizer'
import type { GoalsRepository } from '../repositories/GoalsRepository'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import type { AnalyticsService } from '../services/AnalyticsService'
import type { LearningService } from '../services/LearningService'
import type { SyncTarget } from '../sync/syncUtils'

const DEFAULT_TRASH_LIMIT = 50
const MAX_TRASH_LIMIT = 200

const GOALS_CHANNELS = [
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
] as const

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
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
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

    handleChannel(IpcChannels.GetGoals, 'app', security, async (_event, payload) => {
      if (this.deps.isQuitting?.()) return []
      if (!payload || !isValidDateString(payload.date)) return []
      const { date } = payload
      // Only reads: the main process turns due learning revisions into tasks
      if (date === goalsRepo.getTodayDate()) return await goalsRepo.getBoardGoals(date, true)
      return await goalsRepo.getGoals(date)
    })

    handleChannel(IpcChannels.AddGoal, 'main_or_prompt', security, async (_event, payload) => {
      if (
        !payload ||
        !isValidDateString(payload.date) ||
        typeof payload.title !== 'string' ||
        !payload.title.trim()
      ) {
        throw new Error('Invalid AddGoal payload')
      }
      const {
        date,
        title,
        deadline,
        note,
        groupTag,
        groupColor,
        sortOrder,
        status,
        goalType,
        horizonGoalId,
        badVersion,
        worstVersion,
        activeTier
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
        undefined,
        undefined,
        goalType,
        undefined,
        typeof horizonGoalId === 'string' ? horizonGoalId : undefined,
        typeof badVersion === 'string' ? badVersion : undefined,
        typeof worstVersion === 'string' ? worstVersion : undefined,
        isTaskTier(activeTier) ? activeTier : undefined
      )
      await learningService.onGoalsSaved([goal])
      syncAfterWrite({ goalDates: [date] })
      return goal
    })

    handleChannel(IpcChannels.UpdateGoal, 'main_or_prompt', security, async (_event, payload) => {
      if (!payload || !isValidDateString(payload.date) || !isValidGoalObject(payload.goal)) {
        throw new Error('Invalid UpdateGoal payload')
      }
      const { date, goal } = payload
      // Renderer can never set or alter recall ownership metadata
      const existing = await goalsRepo.getGoalById(goal.id, true)
      const safeGoal = {
        ...goal,
        recallTopicId: existing?.recallTopicId,
        recallTaskKind: existing?.recallTaskKind
      }
      const before = learningService.captureStatuses([safeGoal.id])
      const updatedGoal = await goalsRepo.updateGoal(date, safeGoal)
      await learningService.onGoalsSaved([updatedGoal], before)
      const targetDates = [date]
      if (safeGoal.date && safeGoal.date !== date) {
        targetDates.push(safeGoal.date)
      }
      const today = goalsRepo.getTodayDate()
      if (!targetDates.includes(today)) {
        targetDates.push(today)
      }
      syncAfterWrite({ goalDates: targetDates })
      return updatedGoal
    })

    handleChannel(IpcChannels.UpdateGoals, 'main', security, async (_event, payload) => {
      if (!payload || !Array.isArray(payload.goals) || !payload.goals.every(isValidGoalObject)) {
        throw new Error('Invalid UpdateGoals payload')
      }
      const safeGoals = await Promise.all(
        payload.goals.map(async (g) => {
          const existing = await goalsRepo.getGoalById(g.id, true)
          return {
            ...g,
            recallTopicId: existing?.recallTopicId,
            recallTaskKind: existing?.recallTaskKind
          }
        })
      )
      const before = learningService.captureStatuses(safeGoals.map((g) => g.id))
      const updatedGoals = await goalsRepo.updateGoals(safeGoals)
      await learningService.onGoalsSaved(updatedGoals, before)
      const affectedDates = Array.from(new Set(safeGoals.map((g) => g.date).filter(Boolean)))
      const today = goalsRepo.getTodayDate()
      if (!affectedDates.includes(today)) {
        affectedDates.push(today)
      }
      syncAfterWrite({ goalDates: affectedDates.length > 0 ? affectedDates : undefined })
      return updatedGoals
    })

    handleChannel(IpcChannels.DeleteGoal, 'main', security, async (_event, payload) => {
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid DeleteGoal payload')
      const goalDate = await goalsRepo.deleteGoal(payload.goalId)
      syncAfterWrite(goalDate ? { goalDates: [goalDate] } : undefined)
      return { success: true }
    })

    handleChannel(IpcChannels.DeleteGoals, 'main', security, async (_event, payload) => {
      if (!payload || !isValidIdArray(payload.goalIds)) {
        throw new Error('Invalid DeleteGoals payload')
      }
      const { dates, count } = await goalsRepo.deleteGoals(payload.goalIds)
      syncAfterWrite(dates.length > 0 ? { goalDates: dates } : undefined)
      return { success: true, count }
    })

    handleChannel(IpcChannels.GoalsGetDeleted, 'main', security, async (_event, payload) => {
      const rawLimit = payload?.limit
      const rawOffset = payload?.offset
      const limit =
        typeof rawLimit === 'number' && Number.isFinite(rawLimit)
          ? Math.max(1, Math.min(Math.trunc(rawLimit), MAX_TRASH_LIMIT))
          : DEFAULT_TRASH_LIMIT
      const offset =
        typeof rawOffset === 'number' && Number.isFinite(rawOffset)
          ? Math.max(0, Math.trunc(rawOffset))
          : 0
      const query = typeof payload?.query === 'string' ? payload.query.trim() : undefined
      const goals = await goalsRepo.getDeletedGoals(limit, offset, query)
      const totalCount = await goalsRepo.getDeletedGoalsCount(query)
      return { goals, totalCount }
    })

    handleChannel(IpcChannels.GoalsRestore, 'main', security, async (_event, payload) => {
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid RestoreGoal payload')
      const restored = await goalsRepo.restoreGoal(payload.goalId)
      if (restored) {
        syncAfterWrite({ goalDates: [restored.date] })
      }
      return restored
    })

    handleChannel(IpcChannels.GoalsRestoreBatch, 'main', security, async (_event, payload) => {
      if (!payload || !isValidIdArray(payload.goalIds)) {
        throw new Error('Invalid RestoreGoals payload')
      }
      const restored = await goalsRepo.restoreGoals(payload.goalIds)
      if (restored.length > 0) {
        const affectedDates = Array.from(new Set(restored.map((g) => g.date)))
        syncAfterWrite({ goalDates: affectedDates })
      }
      return restored
    })

    handleChannel(IpcChannels.GoalsHardDelete, 'main', security, async (_event, payload) => {
      if (!payload || !isValidId(payload.goalId)) throw new Error('Invalid GoalsHardDelete payload')
      const result = await goalsRepo.hardDeleteGoal(payload.goalId)
      if (result.success) {
        syncAfterWrite({
          syncPurged: true,
          goalDates: result.date ? [result.date] : undefined
        })
      }
      return { success: result.success }
    })

    handleChannel(IpcChannels.GoalsEmptyTrash, 'main', security, async () => {
      const { count, affectedDates } = await goalsRepo.emptyTrash()
      if (count > 0) {
        syncAfterWrite({
          syncPurged: true,
          goalDates: affectedDates.length > 0 ? affectedDates : undefined
        })
      }
      return { success: true, count }
    })

    handleChannel(IpcChannels.CarryGoal, 'main', security, async (_event, payload) => {
      if (
        !payload ||
        !isValidDateString(payload.fromDate) ||
        !isValidDateString(payload.toDate) ||
        !isValidId(payload.goalId)
      ) {
        throw new Error('Invalid CarryGoal payload')
      }
      const { fromDate, toDate, goalId } = payload
      const goal = await goalsRepo.carryGoal(fromDate, toDate, goalId)
      syncAfterWrite({ goalDates: [fromDate, toDate] })
      return goal
    })

    handleChannel(IpcChannels.ReopenGoal, 'main', security, async (_event, payload) => {
      if (
        !payload ||
        !isValidId(payload.goalId) ||
        !isValidDateString(payload.toDate) ||
        (payload.title !== undefined &&
          (typeof payload.title !== 'string' || !payload.title.trim()))
      ) {
        throw new Error('Invalid ReopenGoal payload')
      }
      const { goalId, toDate, title } = payload
      const source = await goalsRepo.getGoalById(goalId)
      const goal = await goalsRepo.reopenGoal(goalId, toDate, title)
      // The learning track hears of it as a reopening, whichever copy goes on
      if (source?.status === 'done') {
        await learningService.onGoalsSaved([goal], new Map([[goal.id, 'done']]))
      }
      syncAfterWrite({ goalDates: Array.from(new Set([source?.date ?? toDate, toDate])) })
      return goal
    })

    handleChannel(IpcChannels.CarryGoals, 'main', security, async (_event, payload) => {
      if (
        !payload ||
        !isValidDateString(payload.fromDate) ||
        !isValidDateString(payload.toDate) ||
        !isValidIdArray(payload.goalIds)
      ) {
        throw new Error('Invalid CarryGoals payload')
      }
      const { fromDate, toDate, goalIds } = payload
      const goals = await goalsRepo.carryGoals(fromDate, toDate, goalIds)
      syncAfterWrite({ goalDates: [fromDate, toDate] })
      return goals
    })

    handleChannel(
      IpcChannels.GoalsGetLoggedMinutes,
      'main_or_prompt',
      security,
      async (_event, goalIds) => {
        if (goalIds !== undefined && !isValidIdArray(goalIds)) {
          throw new Error('Invalid GoalsGetLoggedMinutes payload')
        }
        return await analyticsService.getGoalLoggedMinutesMap(goalIds)
      }
    )

    handleChannel(IpcChannels.SetGroupColor, 'main', security, async (_event, payload) => {
      if (
        !isValidGroupTag(payload?.tag) ||
        !isGroupColorId(payload.color) ||
        typeof payload.recolorTasks !== 'boolean'
      ) {
        throw new Error('Invalid SetGroupColor payload')
      }
      const { tag, color, recolorTasks } = payload
      const affectedDates = await goalsRepo.updateGroupColorAcrossGoals(tag, color, recolorTasks)
      syncAfterWrite({ syncSettings: true, goalDates: affectedDates })
      return { success: true }
    })

    handleChannel(IpcChannels.DeleteGroupColor, 'main', security, (_event, payload) => {
      if (!isValidGroupTag(payload?.tag)) throw new Error('Invalid DeleteGroupColor payload')
      settingsRepo.deleteGroupColor(payload.tag)
      syncAfterWrite({ syncSettings: true })
      return { success: true }
    })

    handleChannel(IpcChannels.RenameGroup, 'main', security, async (_event, payload) => {
      if (
        !isValidGroupTag(payload?.oldTag) ||
        typeof payload.newTag !== 'string' ||
        payload.newTag.length > MAX_GROUP_TAG_LENGTH ||
        (payload.newColor !== undefined && !isGroupColorId(payload.newColor))
      ) {
        throw new Error('Invalid RenameGroup payload')
      }
      const { oldTag, newTag, newColor } = payload
      const affectedDates = await goalsRepo.renameGroupAcrossGoals(oldTag, newTag, newColor)
      syncAfterWrite({ syncSettings: true, goalDates: affectedDates })
      return { success: true }
    })
  }

  public destroy(): void {
    removeHandlers(GOALS_CHANNELS, 'goals:ipc')
  }
}
