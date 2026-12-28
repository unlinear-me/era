import { IpcChannels } from '@shared/types/ipc'
import { handleChannel, removeHandlers } from '../platform/ipcSecurity'
import type { UpdateService } from '../services/UpdateService'

export interface UpdateIpcDependencies {
  updateService: UpdateService
  security: {
    assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
    assertSenderIsMainWindowOrPrompt: (
      event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
    ) => void
    assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  }
  isQuitting?: () => boolean
}

const UPDATE_CHANNELS = [
  IpcChannels.UpdateGetState,
  IpcChannels.UpdateCheck,
  IpcChannels.UpdateDownload,
  IpcChannels.UpdateCancelDownload,
  IpcChannels.UpdateInstall
] as const

export class UpdateIpcController {
  private deps: UpdateIpcDependencies

  constructor(deps: UpdateIpcDependencies) {
    this.deps = deps
  }

  public register(): void {
    const { updateService, security, isQuitting } = this.deps

    this.destroy()

    const assertNotQuitting = (): void => {
      if (isQuitting?.()) throw new Error('Application is shutting down')
    }

    handleChannel(IpcChannels.UpdateGetState, 'app', security, () => updateService.getState())

    handleChannel(IpcChannels.UpdateCheck, 'main', security, async () => {
      assertNotQuitting()
      return await updateService.checkForUpdates()
    })

    handleChannel(IpcChannels.UpdateDownload, 'main', security, async () => {
      assertNotQuitting()
      return await updateService.downloadUpdate()
    })

    handleChannel(IpcChannels.UpdateCancelDownload, 'main', security, async () => {
      assertNotQuitting()
      return await updateService.cancelDownload()
    })

    handleChannel(IpcChannels.UpdateInstall, 'main', security, async (_event, options) => {
      assertNotQuitting()
      return await updateService.installUpdate(options)
    })
  }

  public destroy(): void {
    removeHandlers(UPDATE_CHANNELS, 'ipc:updater')
  }
}
