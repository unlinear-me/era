import { ipcMain } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { isGroupColorId } from '@shared/types/task'
import { isHorizon, isValidPeriodKey } from '@shared/horizonPeriod'
import { type SyncTarget } from '@shared/types/sync'
import { handleChannel, isValidId } from '../platform/ipcSecurity'
import { logger } from '../platform/logger'
import type { HorizonGoalsRepository } from '../repositories/HorizonGoalsRepository'

export interface HorizonGoalsIpcDependencies {
  horizonGoalsRepo: HorizonGoalsRepository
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

const VALID_STATUSES = new Set(['planned', 'in_progress', 'done'])

export class HorizonGoalsIpcController {
  private deps: HorizonGoalsIpcDependencies

  constructor(deps: HorizonGoalsIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { horizonGoalsRepo, syncAfterWrite, security } = this.deps

    handleChannel(IpcChannels.GetHorizonGoals, 'app', security, (_, payload) => {
      if (this.deps.isQuitting?.()) return []
      if (
        !payload ||
        !isHorizon(payload.horizon) ||
        !isValidPeriodKey(payload.horizon, payload.periodKey)
      ) {
        throw new Error('Invalid GetHorizonGoals payload')
      }
      return horizonGoalsRepo.getGoalsWithRollup(payload.horizon, payload.periodKey)
    })

    handleChannel(IpcChannels.GetAllHorizonGoals, 'app', security, () => {
      if (this.deps.isQuitting?.()) return []
      return horizonGoalsRepo.getAllGoals()
    })

    handleChannel(IpcChannels.GetLinkedHorizonTasks, 'app', security, (_, horizonGoalId) => {
      if (this.deps.isQuitting?.()) return []
      if (!isValidId(horizonGoalId)) {
        throw new Error('Invalid GetLinkedHorizonTasks payload')
      }
      return horizonGoalsRepo.getLinkedTasks(horizonGoalId)
    })

    handleChannel(IpcChannels.AddHorizonGoal, 'main', security, (_, payload) => {
      if (
        !payload ||
        !isHorizon(payload.horizon) ||
        !isValidPeriodKey(payload.horizon, payload.periodKey) ||
        typeof payload.title !== 'string' ||
        !payload.title.trim() ||
        (payload.status !== undefined && !VALID_STATUSES.has(payload.status)) ||
        (payload.parentGoalId !== undefined && !isValidId(payload.parentGoalId)) ||
        (payload.groupColor !== undefined && !isGroupColorId(payload.groupColor))
      ) {
        throw new Error('Invalid AddHorizonGoal payload')
      }
      const created = horizonGoalsRepo.addGoal(payload)
      syncAfterWrite({ syncHorizonGoals: true })
      return created
    })

    handleChannel(IpcChannels.UpdateHorizonGoal, 'main', security, (_, payload) => {
      const goal = payload?.goal
      if (
        !goal ||
        !isValidId(goal.id) ||
        !isHorizon(goal.horizon) ||
        !isValidPeriodKey(goal.horizon, goal.periodKey) ||
        (goal.status !== undefined && !VALID_STATUSES.has(goal.status)) ||
        (goal.parentGoalId !== undefined &&
          goal.parentGoalId !== '' &&
          !isValidId(goal.parentGoalId)) ||
        (goal.groupColor !== undefined &&
          goal.groupColor !== '' &&
          !isGroupColorId(goal.groupColor))
      ) {
        throw new Error('Invalid UpdateHorizonGoal payload')
      }
      const updated = horizonGoalsRepo.updateGoal(goal)
      syncAfterWrite({ syncHorizonGoals: true })
      return updated
    })

    handleChannel(IpcChannels.DeleteHorizonGoal, 'main', security, (_, payload) => {
      if (!payload || !isValidId(payload.goalId)) {
        throw new Error('Invalid DeleteHorizonGoal payload')
      }
      const success = horizonGoalsRepo.softDeleteGoal(payload.goalId)
      if (success) syncAfterWrite({ syncHorizonGoals: true })
      return { success }
    })

    handleChannel(IpcChannels.GetDeletedHorizonGoals, 'main', security, () => {
      return horizonGoalsRepo.getDeletedGoals()
    })

    handleChannel(IpcChannels.RestoreHorizonGoal, 'main', security, (_, payload) => {
      if (!payload || !isValidId(payload.goalId)) {
        throw new Error('Invalid RestoreHorizonGoal payload')
      }
      const restored = horizonGoalsRepo.restoreGoal(payload.goalId)
      if (restored) syncAfterWrite({ syncHorizonGoals: true })
      return restored
    })

    handleChannel(IpcChannels.HardDeleteHorizonGoal, 'main', security, (_, payload) => {
      if (!payload || !isValidId(payload.goalId)) {
        throw new Error('Invalid HardDeleteHorizonGoal payload')
      }
      const success = horizonGoalsRepo.hardDeleteGoal(payload.goalId)
      if (success) syncAfterWrite({ syncHorizonGoals: true, syncPurged: true })
      return { success }
    })

    handleChannel(IpcChannels.CarryHorizonGoal, 'main', security, (_, payload) => {
      if (!payload || !isValidId(payload.goalId) || typeof payload.toPeriodKey !== 'string') {
        throw new Error('Invalid CarryHorizonGoal payload')
      }
      const carried = horizonGoalsRepo.carryGoal(payload.goalId, payload.toPeriodKey)
      syncAfterWrite({ syncHorizonGoals: true })
      return carried
    })

    handleChannel(IpcChannels.ReopenHorizonGoal, 'main', security, (_, payload) => {
      if (
        !payload ||
        !isValidId(payload.goalId) ||
        (payload.status !== undefined &&
          payload.status !== 'planned' &&
          payload.status !== 'in_progress')
      ) {
        throw new Error('Invalid ReopenHorizonGoal payload')
      }
      const reopened = horizonGoalsRepo.reopenGoal(payload.goalId, payload.status)
      syncAfterWrite({ syncHorizonGoals: true })
      return reopened
    })

    handleChannel(IpcChannels.LinkTaskHorizon, 'main_or_prompt', security, (_, payload) => {
      if (
        !payload ||
        !isValidId(payload.taskId) ||
        (payload.horizonGoalId !== null && !isValidId(payload.horizonGoalId))
      ) {
        throw new Error('Invalid LinkTaskHorizon payload')
      }
      const updated = horizonGoalsRepo.setTaskHorizonLink(payload.taskId, payload.horizonGoalId)
      syncAfterWrite({ goalDates: [updated.date], syncHorizonGoals: true })
      return updated
    })
  }

  public destroy(): void {
    const channels = [
      IpcChannels.GetHorizonGoals,
      IpcChannels.GetAllHorizonGoals,
      IpcChannels.GetLinkedHorizonTasks,
      IpcChannels.AddHorizonGoal,
      IpcChannels.UpdateHorizonGoal,
      IpcChannels.DeleteHorizonGoal,
      IpcChannels.GetDeletedHorizonGoals,
      IpcChannels.RestoreHorizonGoal,
      IpcChannels.HardDeleteHorizonGoal,
      IpcChannels.CarryHorizonGoal,
      IpcChannels.ReopenHorizonGoal,
      IpcChannels.LinkTaskHorizon
    ]

    for (const channel of channels) {
      try {
        ipcMain.removeHandler(channel)
      } catch (err) {
        logger.warn('horizon-goals:ipc', `Failed to remove handler for ${channel}:`, err)
      }
    }
  }
}
