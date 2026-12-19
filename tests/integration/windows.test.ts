import { writeFileSync } from 'fs'
import { screen } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { WindowLayoutService } from '../../src/main/services/WindowLayoutService'
import { getPositionForDisplays, savePosition } from '../../src/main/windows/widgetPosition'
import { clampPosition } from '../../src/main/windows/widgetGeometry'

vi.mock('../../src/main/windows/prompt', () => ({
  getActiveDisplay: () => screen.getPrimaryDisplay()
}))

const layout = WindowLayoutService.getInstance()
const saved = (state: unknown): void => {
  const text = typeof state === 'string' ? state : JSON.stringify(state)
  writeFileSync(layout.getWindowStateFilePath(), text)
}

describe('where the main window opens', () => {
  it('is where it was closed', () => {
    const state = { x: 100, y: 80, width: 1000, height: 700, isMaximized: true }
    saved(state)
    expect(layout.loadWindowState()).toEqual(state)
  })

  it('is on a visible screen when its monitor is gone', () => {
    saved({ x: 2500, y: 100, width: 1000, height: 700 })
    const { x, y, width } = layout.loadWindowState()
    expect([x, y]).toEqual([undefined, undefined])
    expect(width).toBe(1000)
  })

  it('never exceeds the screen', () => {
    saved({ x: 1500, y: 900, width: 5000, height: 5000 })
    const state = layout.loadWindowState()
    expect(state.x! + state.width).toBeLessThanOrEqual(1920)
    expect(state.y! + state.height).toBeLessThanOrEqual(1040)
  })

  it.each(['{"width":', 'null', '{"width":"wide"}'])('survives a damaged file: %s', (text) => {
    saved(text)
    expect(layout.loadWindowState().width).toBeGreaterThan(0)
  })
})

it('the widget cannot be dragged off the screen', () => {
  expect(clampPosition(-500, 9000, 100, 32)).toEqual({ x: 0, y: 1048 })
  expect(clampPosition(NaN, Infinity, 100, 32)).toEqual({ x: 0, y: 0 })
  const left = { id: 2, bounds: { x: -1280, y: 0, width: 1280, height: 720 } }
  vi.spyOn(screen, 'getDisplayNearestPoint').mockReturnValue(left as Electron.Display)
  expect(clampPosition(-5000, 10, 100, 32)).toEqual({ x: -1280, y: 10 })
})

it('the widget returns to where the user put it once that monitor is back', async () => {
  const main = screen.getPrimaryDisplay()
  const second = { id: 2, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } } as Electron.Display
  const connected = vi.spyOn(screen, 'getAllDisplays').mockReturnValue([main, second])
  vi.spyOn(screen, 'getDisplayNearestPoint').mockImplementation(({ x }) =>
    x < 1920 ? main : second
  )
  await savePosition(2500, 300)

  connected.mockReturnValue([main])
  const fallback = getPositionForDisplays([2500, 300])
  expect(fallback.x).toBeLessThan(1920)
  connected.mockReturnValue([main, second])
  expect(getPositionForDisplays([fallback.x, fallback.y])).toEqual({ x: 2500, y: 300 })
})
