import { type BrowserWindow } from 'electron'
import { IpcChannels } from '@shared/types/ipc'
import { type SessionTimerPayload } from '@shared/types/session'
import { stopTopmostMonitoring, widgetState } from './widgetState'

export function getWidgetWindow(): BrowserWindow | null {
  return widgetState.window && !widgetState.window.isDestroyed() ? widgetState.window : null
}

export function hideWidgetWindow(): void {
  widgetState.isUserInitiatedHide = true
  stopTopmostMonitoring()
  if (widgetState.window && !widgetState.window.isDestroyed()) {
    widgetState.window.hide()
  }
}

export function broadcastToWidget(payload: SessionTimerPayload): void {
  widgetState.sessionPayload = payload
  if (widgetState.window && !widgetState.window.isDestroyed() && widgetState.window.webContents) {
    widgetState.window.webContents.send(IpcChannels.UpdateSessionTimer, payload)
  }
}
