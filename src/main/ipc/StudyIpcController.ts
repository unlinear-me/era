import fs from 'fs'
import { dialog, type BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { handleChannel, isValidId, removeHandlers } from '../platform/ipcSecurity'
import type { StudyService } from '../services/StudyService'

const STUDY_CHANNELS = [
  IpcChannels.ImportStudy,
  IpcChannels.ListStudies,
  IpcChannels.GetStudy,
  IpcChannels.LogStudyTime,
  IpcChannels.GetStudyQuiz,
  IpcChannels.SubmitStudyAnswer,
  IpcChannels.PreviewStudyExport,
  IpcChannels.ExportStudy
] as const

export interface StudyIpcDependencies {
  studyService: StudyService
  getMainWindow: () => BrowserWindow | null
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
}

export class StudyIpcController {
  private readonly deps: StudyIpcDependencies

  constructor(deps: StudyIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { studyService, getMainWindow, security } = this.deps

    handleChannel(IpcChannels.ImportStudy, 'main', security, async () => {
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        title: 'Import study file',
        filters: [{ name: 'JSON files', extensions: ['json'] }],
        properties: ['openFile']
      }
      const picked = win
        ? await dialog.showOpenDialog(win, opts)
        : await dialog.showOpenDialog(opts)
      if (picked.canceled || picked.filePaths.length === 0) {
        return { success: false, canceled: true, error: 'Canceled' }
      }
      try {
        const raw = await fs.promises.readFile(picked.filePaths[0], 'utf-8')
        const study = studyService.importFromJson(raw)
        return { success: true, study }
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to import study file.'
        }
      }
    })

    handleChannel(IpcChannels.ListStudies, 'main', security, () => studyService.listStudies())

    handleChannel(IpcChannels.GetStudy, 'main', security, (_, studyId) => {
      if (!isValidId(studyId)) throw new Error('Invalid GetStudy payload')
      return studyService.getStudy(studyId)
    })

    handleChannel(IpcChannels.LogStudyTime, 'main', security, (_, payload) => {
      if (
        !payload ||
        !isValidId(payload.studyId) ||
        !isValidId(payload.ideaId) ||
        typeof payload.seconds !== 'number' ||
        !Number.isFinite(payload.seconds) ||
        payload.seconds < 0
      ) {
        throw new Error('Invalid LogStudyTime payload')
      }
      return studyService.logStudyTime(payload)
    })

    handleChannel(IpcChannels.GetStudyQuiz, 'main', security, (_, studyId) => {
      if (!isValidId(studyId)) throw new Error('Invalid GetStudyQuiz payload')
      return studyService.getStudyQuiz(studyId)
    })

    handleChannel(IpcChannels.SubmitStudyAnswer, 'main', security, (_, payload) => {
      if (
        !payload ||
        !isValidId(payload.studyId) ||
        !isValidId(payload.ideaId) ||
        !Number.isInteger(payload.questionIndex) ||
        payload.questionIndex < 0 ||
        typeof payload.said !== 'string' ||
        payload.said.length > 4000
      ) {
        throw new Error('Invalid SubmitStudyAnswer payload')
      }
      return studyService.submitStudyAnswer(payload)
    })

    handleChannel(IpcChannels.PreviewStudyExport, 'main', security, (_, studyId) => {
      if (!isValidId(studyId)) throw new Error('Invalid PreviewStudyExport payload')
      return studyService.buildExportPreview(studyId)
    })

    handleChannel(IpcChannels.ExportStudy, 'main', security, async (_, studyId) => {
      if (!isValidId(studyId)) return { success: false, error: 'Invalid study ID' }
      const preview = studyService.buildExportPreview(studyId)
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        title: 'Choose folder to save study export',
        properties: ['openDirectory', 'createDirectory']
      }
      const picked = win
        ? await dialog.showOpenDialog(win, opts)
        : await dialog.showOpenDialog(opts)
      if (picked.canceled || picked.filePaths.length === 0) {
        return { success: false, canceled: true }
      }
      const dir = picked.filePaths[0]
      const answersPath = `${dir}/study-${studyId.slice(0, 8)}-answers.json`
      const keyPath = `${dir}/study-${studyId.slice(0, 8)}-key.json`
      try {
        await fs.promises.writeFile(answersPath, preview.answersJson, 'utf-8')
        await fs.promises.writeFile(keyPath, preview.keyJson, 'utf-8')
        return { success: true, answersPath, keyPath }
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to write export files.'
        }
      }
    })
  }

  public destroy(): void {
    removeHandlers(STUDY_CHANNELS, 'study:ipc')
  }
}
