import { app, screen } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync } from 'fs'
import { IpcChannels } from '@shared/types/ipc'
import { logger } from '../platform/logger'
import { atomicWriteJson } from '../sync/syncUtils'
import { ensureWidgetTopmost, widgetState } from './widgetState'
import {
  WINDOW_HEIGHT,
  WINDOW_WIDTH,
  clampPosition,
  getDefaultWidgetPosition,
  isPositionInsideAnyDisplay
} from './widgetGeometry'

const POS_VERSION = 3

function getPosFilePath(): string {
  return join(app.getPath('userData'), 'widget-pos.json')
}

let cachedSavedPosition: { x: number; y: number } | null = null

export function loadSavedPosition(): { x: number; y: number } | null {
  if (cachedSavedPosition) {
    return cachedSavedPosition
  }
  try {
    const file = getPosFilePath()
    if (existsSync(file)) {
      const data = JSON.parse(readFileSync(file, 'utf-8'))
      // Only restore if saved with valid version and currently inside a connected display
      if (
        data &&
        data.v === POS_VERSION &&
        typeof data.x === 'number' &&
        typeof data.y === 'number'
      ) {
        if (!isPositionInsideAnyDisplay(data.x, data.y)) {
          return null
        }
        cachedSavedPosition = clampPosition(data.x, data.y)
        return cachedSavedPosition
      }
    }
  } catch (err) {
    logger.warn('main:widget', 'Failed to read or parse saved widget position file:', err)
  }
  return null
}

let savePositionQueue: Promise<void> = Promise.resolve()
let pendingPositionToWrite: { x: number; y: number } | null = null

export async function savePosition(x: number, y: number): Promise<void> {
  const clamped = clampPosition(x, y)
  cachedSavedPosition = clamped
  pendingPositionToWrite = clamped

  const runWrite = async (): Promise<void> => {
    if (!pendingPositionToWrite) return
    const pos = pendingPositionToWrite
    pendingPositionToWrite = null
    try {
      const file = getPosFilePath()
      await atomicWriteJson(file, { ...pos, v: POS_VERSION })
    } catch (err) {
      logger.warn('main:widget', 'Failed to persist widget position:', err)
    }
  }

  savePositionQueue = savePositionQueue.then(runWrite, runWrite)
  return savePositionQueue
}

/**
 * Where the widget belongs on the connected monitors. Only the user changes the saved position, so
 * the widget returns to it when its monitor is plugged in again.
 */
export function getPositionForDisplays([x, y]: [number, number]): { x: number; y: number } {
  const saved = loadSavedPosition()
  if (saved && isPositionInsideAnyDisplay(saved.x, saved.y)) return clampPosition(saved.x, saved.y)
  if (!saved && isPositionInsideAnyDisplay(x, y)) return clampPosition(x, y)
  return getDefaultWidgetPosition(screen.getPrimaryDisplay())
}

let screenListenersInitialized = false

// Ensure widget remains within display bounds if resolution or monitor setup changes
export function setupScreenListeners(): void {
  if (screenListenersInitialized) return
  if (screen) {
    screenListenersInitialized = true
    const handleDisplayChange = (): void => {
      try {
        const win = widgetState.window
        if (!win || win.isDestroyed()) return
        const { x, y } = getPositionForDisplays(win.getPosition() as [number, number])
        win.setBounds({ x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT })
        win.webContents.send(IpcChannels.WidgetPositionUpdated, { x, y })
        ensureWidgetTopmost()
      } catch (err) {
        logger.warn('main:widget', 'Error handling screen display change:', err)
      }
    }
    screen.on('display-metrics-changed', handleDisplayChange)
    screen.on('display-added', handleDisplayChange)
    screen.on('display-removed', handleDisplayChange)
  }
}
