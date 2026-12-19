import type { BrowserWindow } from 'electron'
import { logger } from '../platform/logger'
import { showNativeNotification } from '../platform/notifications'

/** Crashes closer together than this count as one run of crashes. */
const CRASH_WINDOW_MS = 30_000
const MAX_CRASHES_IN_A_ROW = 5
const MAX_RELOAD_DELAY_MS = 30_000

/**
 * Reloads a window's page when its renderer crashes. A page that keeps crashing is reloaded with a
 * growing delay, and given up on after a few quick crashes in a row, so it cannot spin. Then a
 * notification says so, and clicking it tries again. `onReloaded` runs once the page has loaded again.
 */
export function reloadAfterCrash(win: BrowserWindow, label: string, onReloaded?: () => void): void {
  let crashesInARow = 0
  let lastCrashAt = 0
  let timer: NodeJS.Timeout | null = null

  const reload = (): void => {
    if (win.isDestroyed()) return
    if (onReloaded) win.webContents.once('did-finish-load', onReloaded)
    win.webContents.reload()
  }

  win.webContents.on('render-process-gone', (_, details) => {
    logger.error('main:window', `${label} render process gone:`, details)
    if (details.reason === 'clean-exit') return

    const now = Date.now()
    crashesInARow = now - lastCrashAt < CRASH_WINDOW_MS ? crashesInARow + 1 : 1
    lastCrashAt = now
    if (crashesInARow > MAX_CRASHES_IN_A_ROW) {
      logger.error('main:window', `${label} keeps crashing; not reloading it again`)
      showNativeNotification({
        kind: 'crash',
        title: 'era stopped working',
        body: `The ${label.toLowerCase()} kept crashing and was left blank. Click to reload it.`,
        onClick: () => {
          crashesInARow = 0
          lastCrashAt = 0
          reload()
          if (!win.isDestroyed() && win.isVisible()) win.focus()
        }
      })
      return
    }

    const delay =
      crashesInARow === 1 ? 0 : Math.min(MAX_RELOAD_DELAY_MS, 1000 * 2 ** (crashesInARow - 1))
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      reload()
    }, delay)
  })

  win.on('closed', () => {
    if (timer) clearTimeout(timer)
  })
}
