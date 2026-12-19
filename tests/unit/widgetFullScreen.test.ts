import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

let fullScreen = false
vi.mock('../../src/main/windows/fullScreenDetector', () => ({
  isOtherAppFullScreen: () => fullScreen,
  loadFullScreenDetector: () => Promise.resolve()
}))

const { ensureWidgetTopmost, widgetState } = await import('../../src/main/windows/widgetState')

/** A widget window that only remembers whether it is visible and how often it was raised. */
function fakeWindow(): { win: BrowserWindow; raised: () => number } {
  let visible = true
  let raised = 0
  const win = {
    isDestroyed: () => false,
    isMinimized: () => false,
    isVisible: () => visible,
    showInactive: () => void (visible = true),
    hide: () => void (visible = false),
    restore: () => undefined,
    setAlwaysOnTop: () => undefined,
    setVisibleOnAllWorkspaces: () => undefined,
    moveTop: () => void raised++
  } as unknown as BrowserWindow
  return { win, raised: () => raised }
}

describe('the widget while another app is full screen', () => {
  beforeEach(() => {
    fullScreen = false
    widgetState.isUserInitiatedHide = false
    widgetState.isHiddenForFullScreen = false
    widgetState.options = {}
  })

  it('hides and is not raised, then comes back', () => {
    const { win, raised } = fakeWindow()
    widgetState.window = win

    fullScreen = true
    ensureWidgetTopmost()
    expect(win.isVisible()).toBe(false)
    expect(raised()).toBe(0)

    // Shown by something else meanwhile, it is hidden again
    win.showInactive()
    ensureWidgetTopmost()
    expect(win.isVisible()).toBe(false)

    fullScreen = false
    ensureWidgetTopmost()
    expect(win.isVisible()).toBe(true)
    expect(raised()).toBe(1)
    expect(widgetState.isHiddenForFullScreen).toBe(false)
  })
})
