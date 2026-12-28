import { dialog, type BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { PASTE_MAX_BYTES } from '../mad-link/parsePaste'
import { handleChannel, isValidDateString, removeHandlers } from '../platform/ipcSecurity'
import type { MadLinkService } from '../mad-link/MadLinkService'
import { getDefaultMadFolderPath } from '../mad-link/MadLinkService'
import type { LearningIpcSecurity } from './LearningIpcController'

export interface MadLinkIpcDeps {
  madLinkService: MadLinkService
  getMainWindow: () => BrowserWindow | null
  security: LearningIpcSecurity
}

const MAD_LINK_CHANNELS = [
  IpcChannels.GetMadLinkStatus,
  IpcChannels.ConnectMad,
  IpcChannels.DisconnectMad,
  IpcChannels.PreviewMadPaste,
  IpcChannels.ImportMadPaste,
  IpcChannels.GetMadCopyText
] as const

export class MadLinkIpcController {
  private readonly deps: MadLinkIpcDeps

  constructor(deps: MadLinkIpcDeps) {
    this.deps = deps
  }

  public register(): void {
    const { madLinkService, getMainWindow, security } = this.deps

    handleChannel(IpcChannels.GetMadLinkStatus, 'main', security, async () => {
      return madLinkService.getStatus()
    })

    handleChannel(IpcChannels.ConnectMad, 'main', security, async (_e, payload) => {
      let folderPath: string
      if (payload?.useDefault) {
        folderPath = getDefaultMadFolderPath()
      } else {
        const win = getMainWindow()
        const opts: Electron.OpenDialogOptions = {
          title: 'Choose your MAD learning folder',
          properties: ['openDirectory', 'createDirectory']
        }
        const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
        if (res.canceled || !res.filePaths[0]) {
          return { success: false, canceled: true, error: 'Canceled' }
        }
        folderPath = res.filePaths[0]
      }
      return madLinkService.connect(folderPath)
    })

    handleChannel(IpcChannels.DisconnectMad, 'main', security, async (_e, payload) => {
      await madLinkService.disconnect(Boolean(payload?.removeImported))
      return { success: true }
    })

    handleChannel(IpcChannels.PreviewMadPaste, 'main', security, async (_e, text) => {
      if (typeof text !== 'string') throw new Error('Paste text must be a string')
      if (Buffer.byteLength(text, 'utf8') > PASTE_MAX_BYTES) {
        return {
          valid: false,
          error: 'Pasted block exceeds 100 KB limit',
          conceptCount: 0,
          newConceptCount: 0,
          questionCount: 0,
          newQuestionCount: 0,
          answerCount: 0,
          newAnswerCount: 0,
          alreadyImported: false,
          rejected: []
        }
      }
      return madLinkService.previewPaste(text)
    })

    handleChannel(IpcChannels.ImportMadPaste, 'main', security, async (_e, payload) => {
      if (!payload || typeof payload.text !== 'string' || !isValidDateString(payload.day)) {
        return { success: false, error: 'Invalid import payload' }
      }
      return madLinkService.importPaste(payload.text, payload.day)
    })

    handleChannel(IpcChannels.GetMadCopyText, 'main', security, async (_e, topicId) => {
      if (typeof topicId !== 'string' || !topicId.trim()) {
        throw new Error('Invalid topicId')
      }
      return madLinkService.getCopyText(topicId.trim())
    })
  }

  public destroy(): void {
    removeHandlers(MAD_LINK_CHANNELS, 'ipc:mad-link')
  }
}
