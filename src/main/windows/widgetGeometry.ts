import { screen } from 'electron'
import os from 'os'
import { logger } from '../platform/logger'
import { WindowLayoutService } from '../services/WindowLayoutService'
import { getPrimaryTrayBounds } from './trayDetector'

/** Space left between the widget and the notification area when that area is measured. */
const TRAY_GAP = 8

export const WINDOW_WIDTH = 100
export const WINDOW_HEIGHT = 32

/**
 * Clamps widget coordinates strictly within the target display boundaries.
 * Allows hovering/dragging anywhere across the full display, including
 * inside the OS taskbar and beside system tray icons, while preventing
 * the widget from drifting off-screen.
 */
export function clampPosition(
  x: number,
  y: number,
  width = WINDOW_WIDTH,
  height = WINDOW_HEIGHT,
  display?: Electron.Display
): { x: number; y: number } {
  let targetDisplay: Electron.Display | null = display || null
  const validX = Number.isFinite(x) ? Math.round(x) : 0
  const validY = Number.isFinite(y) ? Math.round(y) : 0

  if (!targetDisplay) {
    try {
      targetDisplay = screen.getDisplayNearestPoint({
        x: validX,
        y: validY
      })
    } catch (err) {
      logger.debug('main:widget', 'getDisplayNearestPoint failed in clampPosition:', err)
    }
  }

  if (!targetDisplay) {
    targetDisplay = getActiveDisplay()
  }

  if (!targetDisplay || !targetDisplay.bounds || !Number.isFinite(targetDisplay.bounds.x)) {
    try {
      targetDisplay = screen.getPrimaryDisplay()
    } catch (err) {
      logger.debug('main:widget', 'getPrimaryDisplay failed in clampPosition fallback:', err)
    }
  }

  const rawBounds = targetDisplay?.bounds
  const bounds =
    rawBounds && Number.isFinite(rawBounds.x) && Number.isFinite(rawBounds.width)
      ? rawBounds
      : { x: 0, y: 0, width: 1920, height: 1080 }

  // Strictly clamp within display bounds (covers whole screen, including the taskbar)
  const minX = bounds.x
  const maxX = Math.max(bounds.x, bounds.x + bounds.width - width)
  const minY = bounds.y
  const maxY = Math.max(bounds.y, bounds.y + bounds.height - height)

  const clampedX = Math.min(maxX, Math.max(minX, validX))
  const clampedY = Math.min(maxY, Math.max(minY, validY))

  return { x: Math.round(clampedX), y: Math.round(clampedY) }
}

/**
 * Checks whether the given coordinates intersect any active connected display.
 * Prevents orphaned coordinates when an external display has been unplugged.
 */
export function isPositionInsideAnyDisplay(
  x: number,
  y: number,
  width = WINDOW_WIDTH,
  height = WINDOW_HEIGHT
): boolean {
  return WindowLayoutService.getInstance().isPositionInsideAnyDisplay(x, y, width, height)
}

/** Height of the tray icons on a vertical taskbar. */
const TRAY_CLUSTER_HEIGHT = 90

function isWindows11OrGreater(): boolean {
  if (process.platform !== 'win32') return false
  const parts = os.release().split('.')
  const build = parseInt(parts[2] || '0', 10)
  return build >= 22000
}

/**
 * Returns the active display where the user's cursor currently resides.
 * Falls back to primary display if cursor coordinates cannot be resolved.
 */
function getActiveDisplay(): Electron.Display {
  try {
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    if (display) return display
  } catch (err) {
    logger.debug(
      'main:widget',
      'getActiveDisplay failed to resolve cursor display, falling back:',
      err
    )
  }
  return screen.getPrimaryDisplay()
}

type TaskbarOrientation = 'bottom' | 'top' | 'left' | 'right'

interface TaskbarInfo {
  position: TaskbarOrientation
  bounds: { x: number; y: number; width: number; height: number }
  thickness: number
  hasTaskbar: boolean
}

/**
 * Checks whether the given display is the primary system display.
 */
function isPrimaryDisplay(display?: Electron.Display): boolean {
  if (!display) return true
  try {
    const primary = screen.getPrimaryDisplay()
    if (primary) {
      if (display.id !== undefined && primary.id !== undefined) {
        return display.id === primary.id
      }
      if (display.bounds && primary.bounds) {
        return display.bounds.x === primary.bounds.x && display.bounds.y === primary.bounds.y
      }
    }
  } catch (err) {
    logger.debug('main:widget', 'isPrimaryDisplay check failed:', err)
  }
  return (display.bounds?.x ?? 0) === 0 && (display.bounds?.y ?? 0) === 0
}

/**
 * Detects the taskbar position (bottom, top, left, right) and dimensions for a given display
 * by comparing display.bounds with display.workArea.
 */
function detectTaskbar(display: Electron.Display): TaskbarInfo {
  const bounds = display.bounds
  const workArea = display.workArea || bounds
  const isWin11 = isWindows11OrGreater()
  const defaultThickness = isWin11 ? 44 : 38

  // macOS Dock / Menu bar detection: macOS does not feature a Windows-style taskbar tray.
  // Returning hasTaskbar: false ensures the widget floats cleanly in the user's workArea on macOS.
  if (process.platform === 'darwin') {
    return {
      position: 'bottom',
      bounds: {
        x: bounds.x,
        y: bounds.y + bounds.height - defaultThickness,
        width: bounds.width,
        height: defaultThickness
      },
      thickness: defaultThickness,
      hasTaskbar: false
    }
  }

  // Calculate work area insets relative to display bounds
  const topDiff = Math.max(0, workArea.y - bounds.y)
  const bottomDiff = Math.max(0, bounds.y + bounds.height - (workArea.y + workArea.height))
  const leftDiff = Math.max(0, workArea.x - bounds.x)
  const rightDiff = Math.max(0, bounds.x + bounds.width - (workArea.x + workArea.width))

  const MIN_TASKBAR_THICKNESS = 12

  // Find the edge with the largest inset
  if (
    topDiff >= MIN_TASKBAR_THICKNESS &&
    topDiff >= bottomDiff &&
    topDiff >= leftDiff &&
    topDiff >= rightDiff
  ) {
    return {
      position: 'top',
      bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: topDiff },
      thickness: topDiff,
      hasTaskbar: true
    }
  }

  if (
    leftDiff >= MIN_TASKBAR_THICKNESS &&
    leftDiff >= bottomDiff &&
    leftDiff >= topDiff &&
    leftDiff >= rightDiff
  ) {
    return {
      position: 'left',
      bounds: { x: bounds.x, y: bounds.y, width: leftDiff, height: bounds.height },
      thickness: leftDiff,
      hasTaskbar: true
    }
  }

  if (
    rightDiff >= MIN_TASKBAR_THICKNESS &&
    rightDiff >= bottomDiff &&
    rightDiff >= topDiff &&
    rightDiff >= leftDiff
  ) {
    return {
      position: 'right',
      bounds: {
        x: bounds.x + bounds.width - rightDiff,
        y: bounds.y,
        width: rightDiff,
        height: bounds.height
      },
      thickness: rightDiff,
      hasTaskbar: true
    }
  }

  if (bottomDiff >= MIN_TASKBAR_THICKNESS) {
    return {
      position: 'bottom',
      bounds: {
        x: bounds.x,
        y: bounds.y + bounds.height - bottomDiff,
        width: bounds.width,
        height: bottomDiff
      },
      thickness: bottomDiff,
      hasTaskbar: true
    }
  }

  // Bottom taskbar fallback (for displays with auto-hidden taskbars or no secondary taskbar)
  return {
    position: 'bottom',
    bounds: {
      x: bounds.x,
      y: bounds.y + bounds.height - defaultThickness,
      width: bounds.width,
      height: defaultThickness
    },
    thickness: defaultThickness,
    hasTaskbar: false
  }
}

/**
 * Adaptive system tray cluster width: accounts for OS version (Windows 11 adds
 * Quick Settings, Action Center pills, and larger icon spacing), primary vs secondary displays,
 * and display DPI scaling. The tray sits on the right whatever the taskbar's alignment.
 */
function getAdaptiveTrayClusterWidth(display?: Electron.Display): number {
  const targetDisplay = display || getActiveDisplay()
  const scale = targetDisplay?.scaleFactor || 1.0

  // Secondary displays on Windows only display the clock (Windows 11) or minimal padding (Windows 10).
  // The full system notification icon overflow cluster ONLY exists on the primary taskbar.
  if (!isPrimaryDisplay(targetDisplay)) {
    const secondaryBase = isWindows11OrGreater() ? 72 : 24
    return Math.round(secondaryBase * (scale > 1 ? 1 + (scale - 1) * 0.15 : 1))
  }

  const baseWidth = isWindows11OrGreater() ? 260 : 220

  // High-DPI displays require extra clearance due to expanded system font & tray padding
  const dpiMultiplier = scale > 1 ? 1 + (scale - 1) * 0.12 : 1
  return Math.round(baseWidth * dpiMultiplier)
}

/**
 * Default position: inside the Windows taskbar, positioned adaptively according to
 * taskbar orientation (bottom, top, left, right) and multi-monitor active displays.
 */
export function getDefaultWidgetPosition(display?: Electron.Display): { x: number; y: number } {
  let targetDisplay = display || getActiveDisplay()
  let taskbar = detectTaskbar(targetDisplay)

  // If the target display has no taskbar (e.g. secondary monitor with taskbar disabled in Windows settings),
  // and caller did not explicitly request that display, fall back to the primary display taskbar.
  if (!taskbar.hasTaskbar && !display) {
    try {
      const primary = screen.getPrimaryDisplay()
      if (primary && primary.id !== targetDisplay.id) {
        targetDisplay = primary
        taskbar = detectTaskbar(targetDisplay)
      }
    } catch (err) {
      logger.debug(
        'main:widget',
        'Error resolving primary display in getDefaultWidgetPosition:',
        err
      )
    }
  }

  const bounds = targetDisplay.bounds
  const workArea = targetDisplay.workArea || bounds

  let x = bounds.x
  let y = bounds.y

  if (!taskbar.hasTaskbar) {
    // If display has no taskbar or auto-hidden taskbar, position as a clean floating desktop pill
    // in bottom-right corner of the work area, leaving standard desktop margins
    const bottomDiff = Math.max(0, bounds.y + bounds.height - (workArea.y + workArea.height))
    const isAutohideTaskbar = bottomDiff > 0 && bottomDiff < 12
    const defaultThickness = isWindows11OrGreater() ? 44 : 38
    const margin = isAutohideTaskbar ? defaultThickness + 12 : 20
    x = Math.max(bounds.x, workArea.x + workArea.width - WINDOW_WIDTH - margin)
    y = Math.max(bounds.y, workArea.y + workArea.height - WINDOW_HEIGHT - margin)
    return clampPosition(x, y, WINDOW_WIDTH, WINDOW_HEIGHT, targetDisplay)
  }

  // Measured where possible; the widths and heights below are estimates for when it is not
  const tray = isPrimaryDisplay(targetDisplay) ? getPrimaryTrayBounds(taskbar.bounds) : null

  if (taskbar.position === 'bottom') {
    const trayClusterWidth = getAdaptiveTrayClusterWidth(targetDisplay)
    const rightBound = Math.min(bounds.x + bounds.width, taskbar.bounds.x + taskbar.bounds.width)
    x = Math.max(
      taskbar.bounds.x,
      tray ? tray.x - WINDOW_WIDTH - TRAY_GAP : rightBound - WINDOW_WIDTH - trayClusterWidth
    )
    x = Math.min(x, bounds.x + bounds.width - WINDOW_WIDTH)
    const verticalOffset = Math.max(0, Math.floor((taskbar.thickness - WINDOW_HEIGHT) / 2))
    y = Math.max(
      bounds.y,
      Math.min(bounds.y + bounds.height - WINDOW_HEIGHT, taskbar.bounds.y + verticalOffset)
    )
  } else if (taskbar.position === 'top') {
    const trayClusterWidth = getAdaptiveTrayClusterWidth(targetDisplay)
    const rightBound = Math.min(bounds.x + bounds.width, taskbar.bounds.x + taskbar.bounds.width)
    x = Math.max(
      taskbar.bounds.x,
      tray ? tray.x - WINDOW_WIDTH - TRAY_GAP : rightBound - WINDOW_WIDTH - trayClusterWidth
    )
    x = Math.min(x, bounds.x + bounds.width - WINDOW_WIDTH)
    const verticalOffset = Math.max(0, Math.floor((taskbar.thickness - WINDOW_HEIGHT) / 2))
    y = Math.max(
      bounds.y,
      Math.min(bounds.y + bounds.height - WINDOW_HEIGHT, taskbar.bounds.y + verticalOffset)
    )
  } else if (taskbar.position === 'left') {
    if (taskbar.thickness >= WINDOW_WIDTH) {
      x = taskbar.bounds.x + Math.floor((taskbar.thickness - WINDOW_WIDTH) / 2)
      // Screen positions are already in scale-independent units
      const trayClusterHeight = TRAY_CLUSTER_HEIGHT
      const bottomBound = Math.min(
        bounds.y + bounds.height,
        taskbar.bounds.y + taskbar.bounds.height
      )
      y = Math.max(
        bounds.y,
        tray ? tray.y - WINDOW_HEIGHT - TRAY_GAP : bottomBound - WINDOW_HEIGHT - trayClusterHeight
      )
    } else {
      const margin = 12
      x = Math.max(bounds.x, workArea.x + margin)
      y = Math.max(bounds.y, workArea.y + workArea.height - WINDOW_HEIGHT - margin)
    }
  } else if (taskbar.position === 'right') {
    if (taskbar.thickness >= WINDOW_WIDTH) {
      x = taskbar.bounds.x + Math.floor((taskbar.thickness - WINDOW_WIDTH) / 2)
      // Screen positions are already in scale-independent units
      const trayClusterHeight = TRAY_CLUSTER_HEIGHT
      const bottomBound = Math.min(
        bounds.y + bounds.height,
        taskbar.bounds.y + taskbar.bounds.height
      )
      y = Math.max(
        bounds.y,
        tray ? tray.y - WINDOW_HEIGHT - TRAY_GAP : bottomBound - WINDOW_HEIGHT - trayClusterHeight
      )
    } else {
      const margin = 12
      x = Math.max(bounds.x, workArea.x + workArea.width - WINDOW_WIDTH - margin)
      y = Math.max(bounds.y, workArea.y + workArea.height - WINDOW_HEIGHT - margin)
    }
  }

  return clampPosition(x, y, WINDOW_WIDTH, WINDOW_HEIGHT, targetDisplay)
}
