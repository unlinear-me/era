import { IpcChannels } from '@shared/types/ipc'
import { isConditioningCategory } from '@shared/types/conditioning'
import { handleChannel, isValidId, removeHandlers } from '../platform/ipcSecurity'
import type { ConditioningRepository } from '../repositories/ConditioningRepository'

const CONDITIONING_CHANNELS = [
  IpcChannels.ListConditioning,
  IpcChannels.AddConditioning,
  IpcChannels.DeleteConditioning
] as const

export interface ConditioningIpcDependencies {
  conditioningRepo: ConditioningRepository
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
  isQuitting?: () => boolean
}

export class ConditioningIpcController {
  private readonly deps: ConditioningIpcDependencies

  constructor(deps: ConditioningIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { conditioningRepo, security } = this.deps

    handleChannel(IpcChannels.ListConditioning, 'main', security, () => {
      if (this.deps.isQuitting?.()) return []
      return conditioningRepo.list()
    })

    handleChannel(IpcChannels.AddConditioning, 'main', security, (_, payload) => {
      if (
        !payload ||
        typeof payload.goalLabel !== 'string' ||
        !payload.goalLabel.trim() ||
        typeof payload.thought !== 'string' ||
        !payload.thought.trim() ||
        !isConditioningCategory(payload.category) ||
        (payload.bodySignal !== undefined && typeof payload.bodySignal !== 'string') ||
        (payload.nextStep !== undefined && typeof payload.nextStep !== 'string') ||
        (payload.horizonGoalId !== undefined &&
          payload.horizonGoalId !== '' &&
          !isValidId(payload.horizonGoalId))
      ) {
        throw new Error('Invalid AddConditioning payload')
      }
      return conditioningRepo.add(payload)
    })

    handleChannel(IpcChannels.DeleteConditioning, 'main', security, (_, id) => {
      if (!isValidId(id)) {
        throw new Error('Invalid DeleteConditioning payload')
      }
      return { success: conditioningRepo.delete(id) }
    })
  }

  public destroy(): void {
    removeHandlers(CONDITIONING_CHANNELS, 'conditioning:ipc')
  }
}
