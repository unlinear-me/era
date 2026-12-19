import { applyTheme, getStoredTheme } from './theme'
import { type ThemeMode } from '@shared/types/settings'

function initializeTheme(): void {
  // Apply stored theme synchronously to avoid any dark/light flicker
  try {
    const currentTheme = getStoredTheme()
    applyTheme(currentTheme, false)
  } catch (err) {
    console.warn('initTheme: Failed to initialize stored theme:', err)
    document.documentElement.classList.add('dark')
  }

  // Subscribe to live multi-window theme broadcasts from main process
  if (window.api?.theme?.onThemeUpdated) {
    window.api.theme.onThemeUpdated((nextTheme: ThemeMode) => {
      applyTheme(nextTheme, false)
    })
  }

  // Prevent accidental drop navigation across all renderer windows
  window.addEventListener('dragover', (e) => e.preventDefault())
  window.addEventListener('drop', (e) => e.preventDefault())
}

initializeTheme()
