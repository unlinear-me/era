import { app, type BrowserWindow, screen, type Display } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { atomicWriteJson } from '../platform/atomicWrite'
import { getActiveDisplay } from '../windows/prompt'
import { logger } from '../platform/logger'

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized: boolean
}

const DEFAULT_MAIN_WIDTH = 1280
const DEFAULT_MAIN_HEIGHT = 840
export const MIN_MAIN_WIDTH = 780
export const MIN_MAIN_HEIGHT = 560

export class WindowLayoutService {
  private static instance: WindowLayoutService | null = null
  private displayListenersAttached = false
  private saveDebounceTimer: NodeJS.Timeout | null = null

  public static getInstance(): WindowLayoutService {
    if (!WindowLayoutService.instance) {
      WindowLayoutService.instance = new WindowLayoutService()
    }
    return WindowLayoutService.instance
  }

  public getWindowStateFilePath(): string {
    return join(app.getPath('userData'), 'window-state.json')
  }

  /**
   * Checks whether the given rectangle intersects any active connected display.
   * Leeway of 10px ensures window borders touching edges are preserved.
   */
  public isPositionInsideAnyDisplay(x: number, y: number, width = 1, height = 1): boolean {
    try {
      const displays = screen.getAllDisplays()
      if (Array.isArray(displays) && displays.length > 0) {
        return displays.some((d) => {
          const b = d?.bounds
          if (!b) return false
          const minOverlap = Math.min(10, Math.min(width, height))
          return (
            x + width - minOverlap >= b.x &&
            x + minOverlap <= b.x + b.width &&
            y + height - minOverlap >= b.y &&
            y + minOverlap <= b.y + b.height
          )
        })
      }
    } catch (err) {
      logger.debug('layout', 'isPositionInsideAnyDisplay check failed:', err)
    }
    return true
  }

  /**
   * Finds the best matching display for given coordinates or bounds using
   * screen.getDisplayMatching, falling back to screen.getDisplayNearestPoint,
   * active display, and primary display.
   */
  public resolveTargetDisplay(x?: number, y?: number, width = 1, height = 1): Display {
    const validX = typeof x === 'number' && Number.isFinite(x) ? x : undefined
    const validY = typeof y === 'number' && Number.isFinite(y) ? y : undefined
    const validW = typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : 1
    const validH = typeof height === 'number' && Number.isFinite(height) && height > 0 ? height : 1

    if (validX !== undefined && validY !== undefined) {
      try {
        const match = screen.getDisplayMatching({
          x: validX,
          y: validY,
          width: validW,
          height: validH
        })
        if (
          match &&
          match.bounds &&
          Number.isFinite(match.bounds.x) &&
          Number.isFinite(match.bounds.width)
        ) {
          return match
        }
      } catch (err) {
        logger.debug('layout', 'getDisplayMatching failed in resolveTargetDisplay:', err)
      }

      try {
        const nearest = screen.getDisplayNearestPoint({ x: validX, y: validY })
        if (
          nearest &&
          nearest.bounds &&
          Number.isFinite(nearest.bounds.x) &&
          Number.isFinite(nearest.bounds.width)
        ) {
          return nearest
        }
      } catch (err) {
        logger.debug('layout', 'getDisplayNearestPoint failed in resolveTargetDisplay:', err)
      }
    }

    try {
      const active = getActiveDisplay()
      if (
        active &&
        active.bounds &&
        Number.isFinite(active.bounds.x) &&
        Number.isFinite(active.bounds.width)
      ) {
        return active
      }
    } catch (err) {
      logger.debug('layout', 'getActiveDisplay failed in resolveTargetDisplay:', err)
    }

    try {
      const primary = screen.getPrimaryDisplay()
      if (
        primary &&
        primary.bounds &&
        Number.isFinite(primary.bounds.x) &&
        Number.isFinite(primary.bounds.width)
      ) {
        return primary
      }
    } catch (err) {
      logger.debug('layout', 'getPrimaryDisplay failed in resolveTargetDisplay:', err)
    }

    return {
      id: 0,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      workAreaSize: { width: 1920, height: 1040 },
      scaleFactor: 1.0,
      rotation: 0,
      internal: false,
      touchSupport: 'unknown',
      accelerometerSupport: 'unknown',
      monochrome: false,
      colorDepth: 24,
      colorSpace: 'srgb',
      depthPerComponent: 8,
      size: { width: 1920, height: 1080 },
      displayFrequency: 60
    } as unknown as Display
  }

  /**
   * Clamps window bounds within display boundaries.
   * If useWorkArea is true, respects taskbar/dock insets (standard for windows).
   * If false, respects full display bounds.
   */
  public clampBounds(
    bounds: { x: number; y: number; width: number; height: number },
    targetDisplay?: Display,
    useWorkArea = true
  ): { x: number; y: number; width: number; height: number } {
    let display = targetDisplay
    if (!display || !display.bounds || !Number.isFinite(display.bounds.x)) {
      try {
        display = screen.getDisplayMatching({
          x: Number.isFinite(bounds?.x) ? bounds.x : 0,
          y: Number.isFinite(bounds?.y) ? bounds.y : 0,
          width: Number.isFinite(bounds?.width) && bounds.width > 0 ? bounds.width : 1,
          height: Number.isFinite(bounds?.height) && bounds.height > 0 ? bounds.height : 1
        })
      } catch (err) {
        logger.debug('layout', 'getDisplayMatching failed in clampBounds:', err)
      }
      if (!display || !display.bounds) {
        display = this.resolveTargetDisplay(bounds?.x, bounds?.y, bounds?.width, bounds?.height)
      }
    }

    const rawArea = useWorkArea ? display.workArea || display.bounds : display.bounds
    const area =
      rawArea && Number.isFinite(rawArea.x) && Number.isFinite(rawArea.width)
        ? rawArea
        : { x: 0, y: 0, width: 1920, height: 1080 }

    const isMainWindow = !bounds?.width || bounds.width >= MIN_MAIN_WIDTH
    const minW = useWorkArea && isMainWindow ? MIN_MAIN_WIDTH : 1
    const minH = useWorkArea && isMainWindow ? MIN_MAIN_HEIGHT : 1

    const reqW =
      Number.isFinite(bounds?.width) && bounds.width > 0
        ? bounds.width
        : useWorkArea
          ? DEFAULT_MAIN_WIDTH
          : 260
    const reqH =
      Number.isFinite(bounds?.height) && bounds.height > 0
        ? bounds.height
        : useWorkArea
          ? DEFAULT_MAIN_HEIGHT
          : 72

    const width = Math.min(area.width, Math.max(minW, reqW))
    const height = Math.min(area.height, Math.max(minH, reqH))

    const rawX = Number.isFinite(bounds?.x) ? bounds.x : area.x
    const rawY = Number.isFinite(bounds?.y) ? bounds.y : area.y

    const clampedX = Math.max(area.x, Math.min(rawX, area.x + area.width - width))
    const clampedY = Math.max(area.y, Math.min(rawY, area.y + area.height - height))

    return {
      x: Math.round(clampedX),
      y: Math.round(clampedY),
      width: Math.round(width),
      height: Math.round(height)
    }
  }

  /**
   * Loads saved main window state with multi-monitor disconnection protection.
   */
  public loadWindowState(): WindowState {
    try {
      const file = this.getWindowStateFilePath()
      if (existsSync(file)) {
        const raw = readFileSync(file, 'utf-8')
        const data = JSON.parse(raw)
        if (typeof data.width === 'number' && typeof data.height === 'number') {
          const hasPos =
            typeof data.x === 'number' &&
            typeof data.y === 'number' &&
            this.isPositionInsideAnyDisplay(data.x, data.y, data.width, data.height)

          const targetDisplay = this.resolveTargetDisplay(
            hasPos ? data.x : undefined,
            hasPos ? data.y : undefined,
            data.width,
            data.height
          )

          const workArea = targetDisplay.workArea || targetDisplay.bounds
          const width = Math.min(workArea.width, Math.max(MIN_MAIN_WIDTH, data.width))
          const height = Math.min(workArea.height, Math.max(MIN_MAIN_HEIGHT, data.height))

          if (hasPos) {
            return {
              x: Math.max(workArea.x, Math.min(data.x, workArea.x + workArea.width - width)),
              y: Math.max(workArea.y, Math.min(data.y, workArea.y + workArea.height - height)),
              width,
              height,
              isMaximized: typeof data.isMaximized === 'boolean' ? data.isMaximized : false
            }
          }

          // Off-screen / monitor disconnected: omit x,y to center on active display
          return {
            width,
            height,
            isMaximized: typeof data.isMaximized === 'boolean' ? data.isMaximized : false
          }
        }
      }
    } catch (err) {
      logger.debug(
        'window:layout',
        'Failed to read persisted main window bounds, using defaults:',
        err
      )
    }

    const targetDisplay = getActiveDisplay()
    const workArea = targetDisplay.workArea || targetDisplay.bounds
    const defaultWidth = Math.min(
      DEFAULT_MAIN_WIDTH,
      Math.max(MIN_MAIN_WIDTH, Math.round(workArea.width * 0.85))
    )
    const defaultHeight = Math.min(
      DEFAULT_MAIN_HEIGHT,
      Math.max(MIN_MAIN_HEIGHT, Math.round(workArea.height * 0.85))
    )

    return {
      width: defaultWidth,
      height: defaultHeight,
      isMaximized: false
    }
  }

  /**
   * Extracts normal bounds from a window (handling maximized/minimized states).
   */
  private extractWindowBounds(win: BrowserWindow): WindowState | null {
    if (!win || win.isDestroyed()) return null
    const isMaximized = win.isMaximized()
    const isMinimized = win.isMinimized()
    let bounds: { x: number; y: number; width: number; height: number }
    if (isMaximized || isMinimized) {
      bounds = win.getNormalBounds()
    } else {
      bounds = win.getBounds()
    }

    return {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(MIN_MAIN_WIDTH, bounds.width),
      height: Math.max(MIN_MAIN_HEIGHT, bounds.height),
      isMaximized
    }
  }

  /**
   * Synchronously saves window state (guaranteeing flush on app close).
   */
  public saveWindowStateSync(win: BrowserWindow): void {
    try {
      const state = this.extractWindowBounds(win)
      if (!state) return
      writeFileSync(this.getWindowStateFilePath(), JSON.stringify(state, null, 2), 'utf-8')
    } catch (err) {
      logger.warn('layout', 'Failed to synchronously write window state:', err)
    }
  }

  /**
   * Asynchronously saves window state using atomic write.
   */
  private async saveWindowStateAsync(win: BrowserWindow): Promise<void> {
    try {
      const state = this.extractWindowBounds(win)
      if (!state) return
      await atomicWriteJson(this.getWindowStateFilePath(), state)
    } catch (err) {
      logger.warn('layout', 'Failed to asynchronously write window state:', err)
    }
  }

  /**
   * Debounced save to prevent disk thrashing during window resize/drag.
   */
  public scheduleSaveWindowState(win: BrowserWindow, delayMs = 400): void {
    if (this.saveDebounceTimer) {
      clearTimeout(this.saveDebounceTimer)
    }
    this.saveDebounceTimer = setTimeout(() => {
      this.saveDebounceTimer = null
      this.saveWindowStateAsync(win).catch((err) => {
        logger.warn('layout', 'scheduleSaveWindowState failed in saveWindowStateAsync:', err)
      })
    }, delayMs)
  }

  /**
   * Re-clamps a live window onto an active display if its position has become off-screen
   * (e.g. after an external display is disconnected or resolution/DPI scale changes).
   */
  public ensureWindowOnScreen(win: BrowserWindow, useWorkArea = true): boolean {
    if (!win || win.isDestroyed()) return false
    try {
      const bounds = win.getBounds()
      const targetDisplay = this.resolveTargetDisplay(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height
      )
      const clamped = this.clampBounds(bounds, targetDisplay, useWorkArea)

      if (
        clamped.x !== bounds.x ||
        clamped.y !== bounds.y ||
        clamped.width !== bounds.width ||
        clamped.height !== bounds.height
      ) {
        win.setBounds(clamped)
        return true
      }
    } catch (err) {
      logger.debug('layout', 'ensureWindowOnScreen failed:', err)
    }
    return false
  }

  /**
   * Registers global screen event listeners to automatically re-clamp managed windows
   * when displays are added, removed, or monitor resolution/metrics change.
   */
  public setupScreenChangeListeners(options: {
    getMainWindow?: () => BrowserWindow | null
  }): () => void {
    if (this.displayListenersAttached) {
      return () => {}
    }
    this.displayListenersAttached = true

    const handleDisplayChange = (): void => {
      try {
        const mainWin = options.getMainWindow?.()
        if (mainWin && !mainWin.isDestroyed()) {
          this.ensureWindowOnScreen(mainWin, true)
        }
      } catch (err) {
        logger.warn('layout', 'Error in display change handler:', err)
      }
    }

    try {
      screen.on('display-added', handleDisplayChange)
      screen.on('display-removed', handleDisplayChange)
      screen.on('display-metrics-changed', handleDisplayChange)
    } catch (err) {
      logger.warn('layout', 'Failed to attach screen change listeners:', err)
    }

    return () => {
      try {
        screen.removeListener('display-added', handleDisplayChange)
        screen.removeListener('display-removed', handleDisplayChange)
        screen.removeListener('display-metrics-changed', handleDisplayChange)
      } catch (err) {
        logger.warn('layout', 'Failed to remove screen change listeners:', err)
      }
      this.displayListenersAttached = false
    }
  }
}
