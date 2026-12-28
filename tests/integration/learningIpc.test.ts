import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LearningIpcController } from '../../src/main/ipc/LearningIpcController'
import { MadLinkIpcController } from '../../src/main/ipc/MadLinkIpcController'
import { StudyIpcController } from '../../src/main/ipc/StudyIpcController'
import { MadLinkService } from '../../src/main/mad-link/MadLinkService'
import * as ipcSecurity from '../../src/main/platform/ipcSecurity'
import type { DataManager } from '../../src/main/db/dataManager'
import { IpcChannels } from '@shared/types/ipc'
import type { LearningOffer, RecallSessionData, StillKnownSummary } from '@shared/types/learning'
import type { MadPastePreview } from '@shared/types/madLink'
import { invoke, ipcMain as fakeIpc } from '../support/electron'
import { openData } from '../support/device'

type Win = Electron.BrowserWindow
const makeWindow = (id: number): Win =>
  ({ isDestroyed: () => false, webContents: { id, isDestroyed: () => false } }) as unknown as Win
const from = (id: number): unknown => ({ sender: { id }, senderFrame: { parent: null } })

const MAIN = from(1)
const STRANGER = from(99)

let data: DataManager
let learningCtrl: LearningIpcController
let madCtrl: MadLinkIpcController
let studyCtrl: StudyIpcController
let madSvc: MadLinkService

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-20T10:00:00'), toFake: ['Date'] })
  data = openData()
  const main = makeWindow(1)
  const security = {
    assertSenderIsMainWindow: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
      ipcSecurity.assertSenderIsMainWindow(e, () => main),
    assertSenderIsMainWindowOrPrompt: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
      ipcSecurity.assertSenderIsMainWindowOrPrompt(
        e,
        () => main,
        () => null
      ),
    assertSenderIsAppWindow: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
      ipcSecurity.assertSenderIsAppWindow(
        e,
        () => main,
        () => null,
        () => null
      )
  }
  madSvc = new MadLinkService({
    db: data.getDb(),
    learningRepo: data.learningRepo,
    offersRepo: data.learningOffersRepo,
    settingsRepo: data.settingsRepo,
    learningService: data.learningService,
    userDataPath: data.getDataPath(),
    onImported: async () => {
      await data.learningService.materializeForDate('2026-12-20')
    }
  })
  learningCtrl = new LearningIpcController({
    dataManager: data,
    syncAfterWrite: () => undefined,
    broadcastUpdate: () => undefined,
    security
  })
  madCtrl = new MadLinkIpcController({
    madLinkService: madSvc,
    getMainWindow: () => main,
    security
  })
  studyCtrl = new StudyIpcController({
    studyService: data.studyService,
    getMainWindow: () => main,
    security
  })
  learningCtrl.register()
  madCtrl.register()
  studyCtrl.register()
})

afterEach(() => {
  vi.useRealTimers()
  madSvc.stop()
  learningCtrl.destroy()
  madCtrl.destroy()
  studyCtrl.destroy()
  expect([...fakeIpc.handlers.keys()]).toEqual([])
})

describe('Learning / MAD / Study IPC controllers', () => {
  it('enforces main-window authority and input validation across learning channels', async () => {
    await expect(invoke(IpcChannels.GetStillKnown, STRANGER)).rejects.toThrow(/Unauthorized/)
    await expect(invoke(IpcChannels.GetRecallSession, MAIN, '')).rejects.toThrow(/Invalid/)
    await expect(
      invoke(IpcChannels.SubmitRecall, MAIN, {
        id: 'r1',
        goalId: 'g1',
        itemId: 'i1',
        result: 'maybe',
        retry: false
      })
    ).rejects.toThrow(/pass or miss/)
    await expect(
      invoke(IpcChannels.SubmitRecall, MAIN, {
        id: 'r1',
        goalId: 'g1',
        itemId: 'i1',
        result: 'pass',
        seconds: 999,
        retry: false
      })
    ).rejects.toThrow(/seconds/)
    await expect(
      invoke(IpcChannels.ChangeRecallMark, MAIN, { reviewId: '', result: 'pass' })
    ).rejects.toThrow(/Invalid/)
    await expect(
      invoke(IpcChannels.SaveRecallNote, MAIN, { itemId: '', note: 'x' })
    ).rejects.toThrow(/Invalid/)
    await expect(
      invoke(IpcChannels.PlanLearningOffer, MAIN, { offerId: 'o1', day: 'bad-date' })
    ).rejects.toThrow(/Invalid/)
  })

  it('exercises recall session, mark change, pause/resume, offers, and still-known IPC', async () => {
    const item = data.learningRepo.createEraItem({
      id: 'item-ipc',
      title: 'Binary search',
      originDate: '2026-12-19',
      note: 'Halve sorted array'
    })
    await data.learningService.materializeForDate('2026-12-20')
    const [task] = (await data.goalsRepo.getGoals('2026-12-20')).filter(
      (g) => g.recallTaskKind === 'recall'
    )
    const session = (await invoke(IpcChannels.GetRecallSession, MAIN, task.id)) as RecallSessionData
    expect(session.items).toHaveLength(1)

    await invoke(IpcChannels.SaveRecallNote, MAIN, {
      itemId: item.id,
      note: 'O(log n) halve sorted range'
    })

    const submitted = (await invoke(IpcChannels.SubmitRecall, MAIN, {
      id: 'rev-ipc-1',
      goalId: task.id,
      itemId: item.id,
      said: 'halve it',
      sure: true,
      result: 'pass',
      seconds: 30,
      retry: false
    })) as { remainingCount: number }
    expect(submitted.remainingCount).toBe(0)

    await invoke(IpcChannels.ChangeRecallMark, MAIN, {
      reviewId: 'rev-ipc-1',
      result: 'miss'
    })
    expect(data.learningRepo.getItemById(item.id)?.step).toBe(1)

    await invoke(IpcChannels.SetRecallTopicPaused, MAIN, { topicId: item.topicId, paused: true })
    expect(await invoke(IpcChannels.GetPausedRecallTopics, MAIN)).toHaveLength(1)
    await invoke(IpcChannels.SetRecallTopicPaused, MAIN, { topicId: item.topicId, paused: false })
    expect(await invoke(IpcChannels.GetPausedRecallTopics, MAIN)).toHaveLength(0)

    data.learningOffersRepo.upsertOffer({
      id: 'offer-1',
      topicId: item.topicId,
      kind: 'mission',
      title: 'Implement binary search',
      task: 'Write it from scratch',
      ask: 'Did you hit off-by-one bugs?',
      createdAt: '2026-12-20T09:00:00Z',
      updatedAt: '2026-12-20T09:00:00Z'
    })
    const offer = (await invoke(
      IpcChannels.GetLearningOffer,
      MAIN,
      item.topicId
    )) as LearningOffer | null
    expect(offer?.id).toBe('offer-1')
    await invoke(IpcChannels.PlanLearningOffer, MAIN, { offerId: 'offer-1', day: '2026-12-21' })
    await invoke(IpcChannels.SaveMissionReport, MAIN, { offerId: 'offer-1', report: 'Clean run' })
    await invoke(IpcChannels.HideLearningOffer, MAIN, 'offer-1')

    const stillKnown = (await invoke(IpcChannels.GetStillKnown, MAIN)) as StillKnownSummary
    expect(stillKnown.topics).toBeDefined()
    expect(await invoke(IpcChannels.GetStillKnownEvidence, MAIN, item.id)).toBeNull()
  })

  it('exercises MAD link paste preview/import/copy and study list IPC', async () => {
    const status = await invoke(IpcChannels.GetMadLinkStatus, MAIN)
    expect(status).toMatchObject({ connected: false })

    const block = [
      'MAD v1 | graphs | Graphs | 2026-12-20',
      '| ID | Concept | Uses | State | Box | Next Review | Gap |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| C1 | BFS | — | Exposed | 1 | 2026-12-21 | — |',
      'Q | C1 | What data structure does BFS use? | A queue.'
    ].join('\n')
    const preview = (await invoke(IpcChannels.PreviewMadPaste, MAIN, block)) as MadPastePreview
    expect(preview).toMatchObject({ valid: true, newConceptCount: 1, newQuestionCount: 1 })
    expect(
      await invoke(IpcChannels.ImportMadPaste, MAIN, { text: block, day: '2026-12-20' })
    ).toMatchObject({ success: true, conceptsAdded: 1 })
    expect(await invoke(IpcChannels.GetMadCopyText, MAIN, 'mad:graphs')).toContain(
      'MAD v1 | graphs'
    )
    await invoke(IpcChannels.DisconnectMad, MAIN, { removeImported: true })
    expect(data.learningRepo.getAllItems()).toHaveLength(0)

    expect(await invoke(IpcChannels.ListStudies, MAIN)).toEqual([])
    expect(await invoke(IpcChannels.GetStudy, MAIN, 'missing')).toBeNull()
  })
})
