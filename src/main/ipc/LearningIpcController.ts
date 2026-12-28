import { IpcChannels } from '@shared/types/ipc'
import type { DataManager } from '../db/dataManager'
import type { SyncTarget } from '@shared/types/sync'
import {
  handleChannel,
  isValidDateString,
  isValidId,
  removeHandlers
} from '../platform/ipcSecurity'

export interface LearningIpcSecurity {
  assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  assertSenderIsMainWindowOrPrompt: (
    event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
  ) => void
  assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
}

export interface LearningIpcDeps {
  dataManager: DataManager
  syncAfterWrite: (target: SyncTarget) => void
  broadcastUpdate: (target?: SyncTarget) => void
  security: LearningIpcSecurity
  onMadWriteBack?: () => void
}

function validateResult(val: unknown): 'pass' | 'miss' {
  if (val === 'pass' || val === 'miss') return val
  throw new Error('result must be pass or miss')
}

function validateOptionalText(value: unknown, field: string, maxLen: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  if (value.length > maxLen) throw new Error(`${field} exceeds ${maxLen} characters`)
  return value
}

const LEARNING_CHANNELS = [
  IpcChannels.GetRecallSession,
  IpcChannels.SubmitRecall,
  IpcChannels.ChangeRecallMark,
  IpcChannels.FlagRecallQuestion,
  IpcChannels.SkipDoItQuestion,
  IpcChannels.SaveRecallNote,
  IpcChannels.SetRecallTopicPaused,
  IpcChannels.GetPausedRecallTopics,
  IpcChannels.GetLearningOffer,
  IpcChannels.PlanLearningOffer,
  IpcChannels.HideLearningOffer,
  IpcChannels.SaveMissionReport,
  IpcChannels.GetStillKnown,
  IpcChannels.GetStillKnownEvidence
] as const

export class LearningIpcController {
  private readonly deps: LearningIpcDeps

  constructor(deps: LearningIpcDeps) {
    this.deps = deps
  }

  public register(): void {
    const { dataManager, syncAfterWrite, broadcastUpdate, security, onMadWriteBack } = this.deps

    handleChannel(IpcChannels.GetRecallSession, 'main', security, async (_e, goalId) => {
      if (!isValidId(goalId)) throw new Error('Invalid goalId')
      return dataManager.learningService.getRecallSession(goalId)
    })

    handleChannel(IpcChannels.SubmitRecall, 'main', security, async (_e, payload) => {
      if (
        !payload ||
        !isValidId(payload.id) ||
        !isValidId(payload.goalId) ||
        !isValidId(payload.itemId)
      ) {
        throw new Error('Invalid recall submission payload')
      }
      const result = validateResult(payload.result)
      if (payload.sure !== undefined && typeof payload.sure !== 'boolean') {
        throw new Error('sure must be boolean')
      }
      if (payload.seconds !== undefined) {
        if (
          typeof payload.seconds !== 'number' ||
          !Number.isFinite(payload.seconds) ||
          payload.seconds < 0 ||
          payload.seconds > 300
        ) {
          throw new Error('seconds must be between 0 and 300')
        }
      }
      const said = validateOptionalText(payload.said, 'said', 4000)
      const question = validateOptionalText(payload.question, 'question', 2000)
      const answerKey = validateOptionalText(payload.answerKey, 'answerKey', 2000)
      const res = await dataManager.learningService.submitRecall({
        ...payload,
        result,
        said,
        question,
        answerKey
      })
      const today = dataManager.settingsRepo.getTodayDate()
      const target: SyncTarget = { reviewDates: [today.slice(0, 7)], syncLearning: true }
      syncAfterWrite(target)
      broadcastUpdate(target)
      onMadWriteBack?.()
      return res
    })

    handleChannel(IpcChannels.ChangeRecallMark, 'main', security, async (_e, payload) => {
      if (!payload || !isValidId(payload.reviewId)) throw new Error('Invalid reviewId')
      const result = validateResult(payload.result)
      const res = await dataManager.learningService.changeRecallMark({
        reviewId: payload.reviewId,
        result
      })
      const today = dataManager.settingsRepo.getTodayDate()
      const target: SyncTarget = { reviewDates: [today.slice(0, 7)], syncLearning: true }
      syncAfterWrite(target)
      broadcastUpdate(target)
      onMadWriteBack?.()
      return res
    })

    handleChannel(IpcChannels.FlagRecallQuestion, 'main', security, async (_e, payload) => {
      if (
        !payload ||
        !isValidId(payload.goalId) ||
        !isValidId(payload.itemId) ||
        !isValidId(payload.questionId)
      ) {
        throw new Error('Invalid flag question payload')
      }
      const session = await dataManager.learningService.flagRecallQuestion(payload)
      syncAfterWrite({ syncLearning: true })
      onMadWriteBack?.()
      return session
    })

    handleChannel(IpcChannels.SkipDoItQuestion, 'main', security, async (_e, payload) => {
      if (
        !payload ||
        !isValidId(payload.goalId) ||
        !isValidId(payload.itemId) ||
        !isValidId(payload.questionId)
      ) {
        throw new Error('Invalid skip do-it payload')
      }
      return dataManager.learningService.skipDoItQuestion(payload)
    })

    handleChannel(IpcChannels.SaveRecallNote, 'main', security, async (_e, payload) => {
      if (!payload || !isValidId(payload.itemId)) throw new Error('Invalid itemId')
      const note = validateOptionalText(payload.note, 'note', 4000) ?? ''
      const item = dataManager.learningService.saveRecallNote({ itemId: payload.itemId, note })
      syncAfterWrite({ syncLearning: true })
      return item
    })

    handleChannel(IpcChannels.SetRecallTopicPaused, 'main', security, async (_e, payload) => {
      if (!payload || typeof payload.topicId !== 'string' || !payload.topicId.trim()) {
        throw new Error('Invalid topicId')
      }
      if (typeof payload.paused !== 'boolean') throw new Error('paused must be boolean')
      dataManager.learningService.setTopicPaused(payload.topicId.trim(), payload.paused)
      const today = dataManager.settingsRepo.getTodayDate()
      const changed = await dataManager.learningService.materializeForDate(today)
      const target: SyncTarget = { syncLearning: true, goalDates: changed }
      syncAfterWrite(target)
      broadcastUpdate(target)
      onMadWriteBack?.()
      return { success: true }
    })

    handleChannel(IpcChannels.GetPausedRecallTopics, 'main', security, async () => {
      return dataManager.learningService.getPausedTopics()
    })

    handleChannel(IpcChannels.GetLearningOffer, 'main', security, async (_e, topicId) => {
      if (typeof topicId !== 'string' || !topicId.trim()) throw new Error('Invalid topicId')
      return dataManager.learningService.getLearningOffer(topicId.trim())
    })

    handleChannel(IpcChannels.PlanLearningOffer, 'main', security, async (_e, payload) => {
      if (!payload || !isValidId(payload.offerId) || !isValidDateString(payload.day)) {
        throw new Error('Invalid plan offer payload')
      }
      const task = await dataManager.learningService.planLearningOffer(payload)
      const target: SyncTarget = { goalDates: [task.date], syncLearning: true }
      syncAfterWrite(target)
      broadcastUpdate(target)
      return task
    })

    handleChannel(IpcChannels.HideLearningOffer, 'main', security, async (_e, offerId) => {
      if (!isValidId(offerId)) throw new Error('Invalid offerId')
      dataManager.learningService.hideLearningOffer(offerId)
      syncAfterWrite({ syncLearning: true })
      return { success: true }
    })

    handleChannel(IpcChannels.SaveMissionReport, 'main', security, async (_e, payload) => {
      if (!payload || !isValidId(payload.offerId)) throw new Error('Invalid offerId')
      const report = validateOptionalText(payload.report ?? '', 'report', 4000) ?? ''
      dataManager.learningService.saveMissionReport({ offerId: payload.offerId, report })
      syncAfterWrite({ syncLearning: true })
      onMadWriteBack?.()
      return { success: true }
    })

    handleChannel(IpcChannels.GetStillKnown, 'main', security, async () => {
      return dataManager.learningService.getStillKnown()
    })

    handleChannel(IpcChannels.GetStillKnownEvidence, 'main', security, async (_e, itemId) => {
      if (!isValidId(itemId)) throw new Error('Invalid itemId')
      return dataManager.learningService.getStillKnownEvidence(itemId)
    })
  }

  public destroy(): void {
    removeHandlers(LEARNING_CHANNELS, 'ipc:learning')
  }
}
