import { screen } from 'electron'
import { logger } from '../platform/logger'

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

type MeasureTray = () => Rect | null

let measure: MeasureTray | null = null
let loading: Promise<void> | null = null

/**
 * Loads the Windows lookup of the notification area once. koffi is imported only here and only on
 * Windows, so other platforms never load its native code. Without it, nothing is measured.
 */
export function loadTrayDetector(): Promise<void> {
  if (process.platform !== 'win32') return Promise.resolve()
  loading ??= import('koffi')
    .then(({ default: koffi }) => {
      const user32 = koffi.load('user32.dll')
      koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
      const findWindowEx = user32.func(
        'void * __stdcall FindWindowExW(void *parent, void *after, const char16_t *cls, const char16_t *name)'
      ) as (parent: unknown, after: unknown, cls: string, name: string | null) => unknown
      const getWindowRect = user32.func(
        'bool __stdcall GetWindowRect(void *hwnd, _Out_ RECT *rect)'
      ) as (hwnd: unknown, rect: Partial<Rect>) => boolean

      measure = () => {
        // The primary taskbar, and in it the notification area with its icons and the clock
        const taskbar = findWindowEx(null, null, 'Shell_TrayWnd', null)
        if (!taskbar) return null
        const tray = findWindowEx(taskbar, null, 'TrayNotifyWnd', null)
        if (!tray) return null
        const rect: Partial<Rect> = {}
        return getWindowRect(tray, rect) ? (rect as Rect) : null
      }
    })
    .catch((err) => {
      logger.warn('main:widget', 'Tray measurement is unavailable:', err)
    })
  return loading
}

/**
 * Where the primary taskbar's notification area is, in screen coordinates; null when it cannot be
 * measured or the reading does not lie on that taskbar.
 */
export function getPrimaryTrayBounds(taskbar: Electron.Rectangle): Electron.Rectangle | null {
  if (!measure) return null
  try {
    const rect = measure()
    if (!rect || rect.right <= rect.left || rect.bottom <= rect.top) return null
    // Windows reports physical pixels; window positions are in scale-independent units
    const tray = screen.screenToDipRect(null, {
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top
    })
    const slack = 4
    const inside =
      tray.x >= taskbar.x - slack &&
      tray.y >= taskbar.y - slack &&
      tray.x + tray.width <= taskbar.x + taskbar.width + slack &&
      tray.y + tray.height <= taskbar.y + taskbar.height + slack
    // A reading that covers most of the taskbar is not the notification area
    const isHorizontal = taskbar.width >= taskbar.height
    const share = isHorizontal ? tray.width / taskbar.width : tray.height / taskbar.height
    return inside && share < 0.6 ? tray : null
  } catch (err) {
    logger.debug('main:widget', 'Measuring the notification area failed:', err)
    return null
  }
}
