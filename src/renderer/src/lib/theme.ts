import { useState, useEffect, useCallback } from 'react'
import { THEME_STORAGE_KEY, type ThemeMode } from '@shared/types/settings'

let inMemoryTheme: ThemeMode | null = null

export function getStoredTheme(): ThemeMode {
  if (inMemoryTheme !== null) {
    return inMemoryTheme
  }
  if (window.api?.theme?.getInitialTheme) {
    try {
      const initial = window.api.theme.getInitialTheme()
      if (initial === 'light' || initial === 'dark' || initial === 'system') {
        inMemoryTheme = initial
        return initial
      }
    } catch (err) {
      console.warn('theme: getInitialTheme failed:', err)
    }
  }
  return 'system'
}

function resolveIsDark(theme: ThemeMode, systemPrefersDark?: boolean): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (systemPrefersDark !== undefined) return systemPrefersDark
  if (window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return true
}

export function applyTheme(theme: ThemeMode, broadcast = false): void {
  inMemoryTheme = theme
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    }
  } catch (err) {
    console.warn(`theme: localStorage.setItem ${THEME_STORAGE_KEY} failed:`, err)
  }
  const isDark = resolveIsDark(theme)
  document.documentElement.classList.toggle('dark', isDark)
  if (broadcast) {
    window.dispatchEvent(new CustomEvent('era-theme-change', { detail: theme }))
    const isSecondaryWindow =
      typeof window.location?.pathname === 'string' &&
      (window.location.pathname.includes('widget.html') ||
        window.location.pathname.includes('prompt.html'))
    if (!isSecondaryWindow && window.api?.settings?.patch) {
      window.api.settings
        .patch({ theme })
        .catch((err) => console.warn('theme: patch theme setting failed:', err))
    }
  }
}

export function useTheme(): [ThemeMode, (theme: ThemeMode, broadcast?: boolean) => void, boolean] {
  const [theme, setThemeState] = useState<ThemeMode>(getStoredTheme)
  const [systemDark, setSystemDark] = useState<boolean>(() => resolveIsDark('system'))

  const setTheme = useCallback((newTheme: ThemeMode, broadcast = true) => {
    setThemeState(newTheme)
    if (inMemoryTheme !== newTheme) {
      applyTheme(newTheme, broadcast)
    }
  }, [])

  useEffect(() => {
    const handleThemeChange = (e: Event): void => {
      const customEvent = e as CustomEvent<ThemeMode>
      if (customEvent.detail) {
        setThemeState(customEvent.detail)
      }
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleMediaChange = (): void => {
      setSystemDark(mediaQuery.matches)
      if (getStoredTheme() === 'system') {
        document.documentElement.classList.toggle('dark', mediaQuery.matches)
      }
    }

    window.addEventListener('era-theme-change', handleThemeChange)
    mediaQuery.addEventListener('change', handleMediaChange)

    let cleanupIpc: (() => void) | undefined
    if (window.api?.theme?.onThemeUpdated) {
      cleanupIpc = window.api.theme.onThemeUpdated((nextTheme: ThemeMode) => {
        setThemeState(nextTheme)
        applyTheme(nextTheme, false)
      })
    }

    return () => {
      window.removeEventListener('era-theme-change', handleThemeChange)
      mediaQuery.removeEventListener('change', handleMediaChange)
      cleanupIpc?.()
    }
  }, [])

  return [theme, setTheme, resolveIsDark(theme, systemDark)]
}
