import { useState, useEffect, useCallback } from 'react'
import { type ThemeMode } from '@shared/types/settings'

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

function resolveIsDark(theme: ThemeMode): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return true
}

export function applyTheme(theme: ThemeMode, broadcast = false): void {
  inMemoryTheme = theme
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('era-theme', theme)
    }
  } catch (err) {
    console.warn('theme: localStorage.setItem era-theme failed:', err)
  }
  const isDark = resolveIsDark(theme)
  if (isDark) {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }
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
  const [isDark, setIsDark] = useState<boolean>(() => resolveIsDark(getStoredTheme()))

  const setTheme = useCallback((newTheme: ThemeMode, broadcast = true) => {
    let changed = false
    setThemeState((prev) => {
      if (prev === newTheme) return prev
      changed = true
      setIsDark(resolveIsDark(newTheme))
      return newTheme
    })
    if (changed || inMemoryTheme !== newTheme) {
      applyTheme(newTheme, broadcast)
    }
  }, [])

  useEffect(() => {
    const handleThemeChange = (e: Event): void => {
      const customEvent = e as CustomEvent<ThemeMode>
      if (customEvent.detail) {
        setThemeState((prev) => {
          if (prev === customEvent.detail) return prev
          setIsDark(resolveIsDark(customEvent.detail))
          return customEvent.detail
        })
      }
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleMediaChange = (): void => {
      const current = getStoredTheme()
      if (current === 'system') {
        const nextDark = mediaQuery.matches
        setIsDark(nextDark)
        if (nextDark) {
          document.documentElement.classList.add('dark')
        } else {
          document.documentElement.classList.remove('dark')
        }
      }
    }

    window.addEventListener('era-theme-change', handleThemeChange)
    mediaQuery.addEventListener('change', handleMediaChange)

    let cleanupIpc: (() => void) | undefined
    if (window.api?.theme?.onThemeUpdated) {
      cleanupIpc = window.api.theme.onThemeUpdated((nextTheme: ThemeMode) => {
        setThemeState((prev) => {
          if (prev === nextTheme) return prev
          setIsDark(resolveIsDark(nextTheme))
          return nextTheme
        })
        applyTheme(nextTheme, false)
      })
    }

    return () => {
      window.removeEventListener('era-theme-change', handleThemeChange)
      mediaQuery.removeEventListener('change', handleMediaChange)
      cleanupIpc?.()
    }
  }, [])

  return [theme, setTheme, isDark]
}
