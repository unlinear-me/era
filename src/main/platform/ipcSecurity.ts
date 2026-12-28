import { type BrowserWindow, ipcMain } from 'electron'
import { DATE_RE } from '@shared/date'
import { type IpcInvokeMap } from '@shared/ipcContract'
import { type SessionTimerPayload } from '@shared/types/session'
import { logger } from './logger'

type AllowedSenderRole = 'main' | 'main_or_prompt' | 'app'

interface SecurityContext {
  assertSenderIsMainWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
  assertSenderIsMainWindowOrPrompt: (
    event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
  ) => void
  assertSenderIsAppWindow: (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => void
}

/**
 * Typed IPC dispatcher constrained by `IpcInvokeMap` so main-process handlers
 * get compile-time argument and return verification alongside sender authority checks.
 */
export function handleChannel<C extends keyof IpcInvokeMap>(
  channel: C,
  role: AllowedSenderRole,
  security: SecurityContext,
  handler: (
    event: Electron.IpcMainInvokeEvent,
    ...args: IpcInvokeMap[C]['args']
  ) => Promise<IpcInvokeMap[C]['return']> | IpcInvokeMap[C]['return']
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    switch (role) {
      case 'main':
        security.assertSenderIsMainWindow(event)
        break
      case 'main_or_prompt':
        security.assertSenderIsMainWindowOrPrompt(event)
        break
      case 'app':
        security.assertSenderIsAppWindow(event)
        break
    }
    try {
      return await handler(event, ...(args as IpcInvokeMap[C]['args']))
    } catch (err: unknown) {
      // A request still running while the app quits: the window is closing, so it is only noted.
      // It still fails, like on every other channel, rather than answering with a wrong type.
      const isClosedDatabase =
        err instanceof Error &&
        (err.message.includes('database connection is not open') ||
          err.message.includes('database is closed'))
      if (isClosedDatabase) {
        logger.debug('ipcSecurity', `IPC channel ${channel} invoked after database was closed`)
      } else {
        logger.error('ipcSecurity', `Unhandled error in IPC channel handler "${channel}":`, err)
      }
      throw err
    }
  })
}

export function removeHandlers(channels: readonly string[], tag: string): void {
  for (const channel of channels) {
    try {
      ipcMain.removeHandler(channel)
    } catch (err) {
      logger.warn(tag, `Failed to remove handler for ${channel}:`, err)
    }
  }
}

type IpcEvent = Electron.IpcMainInvokeEvent | Electron.IpcMainEvent
type WindowGetter = () => BrowserWindow | null

/** Throws unless the request comes from the main frame of one of the windows. */
function assertSender(event: IpcEvent, ...windows: WindowGetter[]): void {
  const isAllowed = windows.some((getWindow) => {
    const win = getWindow()
    return win && !win.isDestroyed() && win.webContents.id === event.sender.id
  })
  if (!isAllowed) throw new Error('Unauthorized IPC sender')
  if (event.senderFrame?.parent) {
    throw new Error('Unauthorized IPC sender: request from non-main frame')
  }
}

export function assertSenderIsMainWindow(event: IpcEvent, getMainWindow: WindowGetter): void {
  assertSender(event, getMainWindow)
}

export function assertSenderIsMainWindowOrPrompt(
  event: IpcEvent,
  getMainWindow: WindowGetter,
  getPromptWindow: WindowGetter
): void {
  assertSender(event, getMainWindow, getPromptWindow)
}

export function assertSenderIsAppWindow(
  event: IpcEvent,
  getMainWindow: WindowGetter,
  getPromptWindow: WindowGetter,
  getWidgetWindow: WindowGetter = () => null
): void {
  assertSender(event, getMainWindow, getPromptWindow, getWidgetWindow)
}

export function isValidSessionTimerPayload(payload: unknown): payload is SessionTimerPayload {
  if (!payload || typeof payload !== 'object') return false
  const p = payload as Partial<SessionTimerPayload>
  if (
    typeof p.isActive !== 'boolean' ||
    typeof p.isPaused !== 'boolean' ||
    typeof p.isBreak !== 'boolean' ||
    typeof p.isOvertime !== 'boolean' ||
    typeof p.secondsRemaining !== 'number' ||
    !Number.isFinite(p.secondsRemaining) ||
    typeof p.totalSeconds !== 'number' ||
    !Number.isFinite(p.totalSeconds)
  ) {
    return false
  }
  if (p.revision !== undefined && !Number.isSafeInteger(p.revision)) return false
  if (p.goalId !== undefined && p.goalId !== null && typeof p.goalId !== 'string') {
    return false
  }
  if (p.goalTitle !== undefined && p.goalTitle !== null && typeof p.goalTitle !== 'string') {
    return false
  }
  if (p.startedAt !== undefined && p.startedAt !== null && typeof p.startedAt !== 'string') {
    return false
  }
  if (
    p.roundingCarrySeconds !== undefined &&
    p.roundingCarrySeconds !== null &&
    (typeof p.roundingCarrySeconds !== 'number' || !Number.isFinite(p.roundingCarrySeconds))
  ) {
    return false
  }
  if (
    p.accumulatedPausedMs !== undefined &&
    p.accumulatedPausedMs !== null &&
    (typeof p.accumulatedPausedMs !== 'number' || !Number.isFinite(p.accumulatedPausedMs))
  ) {
    return false
  }
  if (
    p.pauseStartEpoch !== undefined &&
    p.pauseStartEpoch !== null &&
    (typeof p.pauseStartEpoch !== 'number' || !Number.isFinite(p.pauseStartEpoch))
  ) {
    return false
  }
  if (
    p.sessionNote !== undefined &&
    p.sessionNote !== null &&
    (typeof p.sessionNote !== 'string' || p.sessionNote.length > 10000)
  ) {
    return false
  }
  if (p.isAfk !== undefined && p.isAfk !== null && typeof p.isAfk !== 'boolean') {
    return false
  }
  if (
    p.afkBreakStartEpoch !== undefined &&
    p.afkBreakStartEpoch !== null &&
    (typeof p.afkBreakStartEpoch !== 'number' || !Number.isFinite(p.afkBreakStartEpoch))
  ) {
    return false
  }
  if (
    p.emptyInProgressStartEpoch !== undefined &&
    p.emptyInProgressStartEpoch !== null &&
    (typeof p.emptyInProgressStartEpoch !== 'number' ||
      !Number.isFinite(p.emptyInProgressStartEpoch))
  ) {
    return false
  }
  return true
}

export function isValidDateString(date: unknown): date is string {
  if (typeof date !== 'string' || !DATE_RE.test(date)) return false
  const d = new Date(date)
  if (isNaN(d.getTime())) return false
  const [year, month, day] = date.split('-').map(Number)
  return d.getUTCFullYear() === year && d.getUTCMonth() + 1 === month && d.getUTCDate() === day
}

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0 && id.length <= 256
}

export function isValidIdArray(arr: unknown): arr is string[] {
  return Array.isArray(arr) && arr.every((item) => isValidId(item))
}

export function isValidGoalObject(goal: unknown): boolean {
  if (!goal || typeof goal !== 'object') return false
  const g = goal as Record<string, unknown>
  return isValidId(g.id)
}
