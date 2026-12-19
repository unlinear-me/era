import { useEffect, useRef } from 'react'
import { type BreakNudgePayload } from '@shared/types/session'
import { type Task } from '@shared/types/task'
import { type useToast } from '@/lib/useToast'
import { playBreakAlarm } from '@/lib/audio/chimes'

export interface UseAppGlobalListenersParams {
  loading: boolean
  logsLength: number
  todayGoals: Task[]
  heatmapData: Record<string, unknown> | null | undefined
  toastRef: React.MutableRefObject<ReturnType<typeof useToast>>
  setTab: (tab: 'today' | 'goals' | 'horizons' | 'review' | 'settings') => void
  setIsShortcutGuideOpen: React.Dispatch<React.SetStateAction<boolean>>
  setIsSearchOpen: React.Dispatch<React.SetStateAction<boolean>>
  setIsQuickCaptureOpen: React.Dispatch<React.SetStateAction<boolean>>
  setIsOnboardingOpen: React.Dispatch<React.SetStateAction<boolean>>
  setActiveBreakNudge: React.Dispatch<React.SetStateAction<BreakNudgePayload | null>>
  onboardingCheckDoneRef: React.MutableRefObject<boolean>
}

export function useAppGlobalListeners({
  loading,
  logsLength,
  todayGoals,
  heatmapData,
  toastRef,
  setTab,
  setIsShortcutGuideOpen,
  setIsSearchOpen,
  setIsQuickCaptureOpen,
  setIsOnboardingOpen,
  setActiveBreakNudge,
  onboardingCheckDoneRef
}: UseAppGlobalListenersParams): void {
  const lastNotifiedVersionRef = useRef('')

  // Global hotkey to open shortcut guide (? or Ctrl+/)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.getAttribute?.('role') === 'textbox')

      if (
        !isInput &&
        ((e.key === '?' && !e.ctrlKey && !e.metaKey) || ((e.ctrlKey || e.metaKey) && e.key === '/'))
      ) {
        e.preventDefault()
        setIsShortcutGuideOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setIsShortcutGuideOpen])

  // Ctrl+K / Cmd+K opens search. Capture phase, so the board's own "k" key never sees it.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
      e.preventDefault()
      e.stopPropagation()
      setIsSearchOpen((open) => !open && !document.querySelector('[aria-modal="true"]'))
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [setIsSearchOpen])

  // Quick capture shortcut + IPC trigger
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault()
        setIsQuickCaptureOpen(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    const cleanupIpc = window.api.events.onQuickCapture?.(() => {
      setIsQuickCaptureOpen(true)
    })
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      cleanupIpc?.()
    }
  }, [setIsQuickCaptureOpen])

  // Escalating break nudges from scheduler (when break > 2x interval)
  useEffect(() => {
    const cleanup = window.api.scheduler.onBreakNudge((payload: BreakNudgePayload) => {
      try {
        playBreakAlarm(payload.urgency).catch((err) =>
          console.warn('App: playBreakAlarm failed:', err)
        )
      } catch (err) {
        console.warn('App: Failed to trigger break alarm:', err)
      }
      setActiveBreakNudge(payload)
    })
    return () => {
      cleanup?.()
    }
  }, [setActiveBreakNudge])

  // Software update availability and ready-to-install notifications
  useEffect(() => {
    const cleanup = window.api.updater.onStatusChange((updateState) => {
      if (updateState.status === 'available' && updateState.availableUpdate?.version) {
        const ver = updateState.availableUpdate.version
        if (ver !== lastNotifiedVersionRef.current) {
          lastNotifiedVersionRef.current = ver
          toastRef.current.show(`era v${ver} is now available.`, {
            title: 'Update Available',
            type: 'info',
            action: {
              label: 'View in Settings',
              onClick: () => setTab('settings')
            }
          })
        }
      } else if (updateState.status === 'downloaded' && updateState.availableUpdate?.version) {
        toastRef.current.show(`era v${updateState.availableUpdate.version} is ready to install.`, {
          title: 'Update Ready',
          type: 'success',
          action: {
            label: 'Restart & Install',
            onClick: () => {
              window.api.updater
                .installUpdate()
                .catch((err) => console.error('App: installUpdate failed:', err))
            }
          }
        })
      }
    })
    return () => {
      cleanup?.()
    }
  }, [setTab, toastRef])

  // Automatic detection of onboarding
  useEffect(() => {
    if (loading || onboardingCheckDoneRef.current) return
    onboardingCheckDoneRef.current = true

    window.api.settings
      .get()
      .then((settings) => {
        const hasLogs = logsLength > 0
        const hasGoals = todayGoals.length > 0
        const hasHeatmap = heatmapData && Object.keys(heatmapData).length > 0
        const isNewUser = !settings?.hasCompletedOnboarding && !hasLogs && !hasGoals && !hasHeatmap

        if (isNewUser) {
          setIsOnboardingOpen(true)
        } else if (!settings?.hasCompletedOnboarding) {
          window.api.settings
            .patch({ hasCompletedOnboarding: true })
            .catch((err) => console.warn('App: failed to patch onboarding setting:', err))
        }
      })
      .catch((err) => console.warn('App: failed to load settings for onboarding check:', err))
  }, [
    loading,
    logsLength,
    todayGoals.length,
    heatmapData,
    onboardingCheckDoneRef,
    setIsOnboardingOpen
  ])
}
