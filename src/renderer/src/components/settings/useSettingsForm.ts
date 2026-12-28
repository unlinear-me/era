import { useState, useEffect, useRef } from 'react'
import {
  DEFAULT_DAILY_FOCUS_TARGET_MINUTES,
  DEFAULT_RECALL_MINUTES_PER_DAY,
  DEFAULT_SESSION_MINUTES,
  type AppSettings,
  type ThemeMode
} from '@shared/types/settings'
import { type SyncTarget } from '@shared/types/sync'
import { useToast } from '@/lib/useToast'

interface SavedSettingsSnapshot {
  interval: number
  dailyFocusTarget: number
  recallMinutesPerDay: number
  openAtLogin: boolean
  showWidget: boolean
  theme: ThemeMode
  autoCheckUpdates: boolean
  autoDownloadUpdates: boolean
}

export interface UseSettingsFormOptions {
  theme: ThemeMode
  setTheme: (t: ThemeMode, broadcast?: boolean) => void
  onSettingsSaved: () => Promise<void>
  onIntervalChange: (n: number) => void
  onExternalSync?: () => void
}

export interface UseSettingsFormResult {
  interval: number
  setInterval: (value: number) => void
  dailyFocusTarget: number
  setDailyFocusTarget: (value: number) => void
  recallMinutesPerDay: number
  setRecallMinutesPerDay: (value: number) => void
  openAtLogin: boolean
  setOpenAtLogin: (value: boolean) => void
  showWidget: boolean
  setShowWidget: (value: boolean) => void
  lastUpdateCheck: number | undefined
}

export function useSettingsForm({
  theme,
  setTheme,
  onSettingsSaved,
  onIntervalChange,
  onExternalSync
}: UseSettingsFormOptions): UseSettingsFormResult {
  const toast = useToast()

  const [interval, setInterval_] = useState(DEFAULT_SESSION_MINUTES)
  const [dailyFocusTarget, setDailyFocusTarget] = useState(DEFAULT_DAILY_FOCUS_TARGET_MINUTES)
  const [recallMinutesPerDay, setRecallMinutesPerDay] = useState(DEFAULT_RECALL_MINUTES_PER_DAY)
  const [openAtLogin, setOpenAtLogin] = useState(true)
  const [showWidget, setShowWidget] = useState(true)
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(true)
  const [autoDownloadUpdates, setAutoDownloadUpdates] = useState(false)
  const [lastUpdateCheck, setLastUpdateCheck] = useState<number | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)

  const lastSavedSettingsRef = useRef<SavedSettingsSnapshot | null>(null)
  const pendingPatchRef = useRef<Partial<AppSettings>>({})
  const pendingSaveRef = useRef<(() => Promise<void>) | null>(null)

  // Flush pending debounced settings on unmount or beforeunload so tab switches or rapid quits keep edits
  useEffect(() => {
    const handleBeforeUnload = (): void => {
      if (pendingSaveRef.current) {
        pendingSaveRef.current().catch((err) => {
          console.error('Failed to flush settings on beforeunload:', err)
        })
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (pendingSaveRef.current) {
        pendingSaveRef.current().catch((err) => {
          console.error('Failed to flush settings on unmount:', err)
        })
      }
    }
  }, [])

  useEffect(() => {
    window.api.settings
      .get()
      .then((settings: AppSettings) => {
        const loadedInterval = settings.sessionDurationMinutes || 45
        const loadedDailyTarget =
          typeof settings.dailyFocusTargetMinutes === 'number'
            ? settings.dailyFocusTargetMinutes
            : 480
        const loadedRecallMinutes =
          typeof settings.recallMinutesPerDay === 'number'
            ? settings.recallMinutesPerDay
            : DEFAULT_RECALL_MINUTES_PER_DAY
        const loadedOpen = settings.openAtLogin ?? true
        const loadedShowWidget = settings.showWidget !== false
        const loadedTheme = settings.theme || 'system'
        const loadedAutoCheck = settings.autoCheckUpdates !== false
        const loadedAutoDownload = settings.autoDownloadUpdates || false

        setInterval_(loadedInterval)
        setDailyFocusTarget(loadedDailyTarget)
        setRecallMinutesPerDay(loadedRecallMinutes)
        setOpenAtLogin(loadedOpen)
        setShowWidget(loadedShowWidget)
        setAutoCheckUpdates(loadedAutoCheck)
        setAutoDownloadUpdates(loadedAutoDownload)
        setLastUpdateCheck(settings.lastUpdateCheck)
        onIntervalChange(loadedInterval)

        lastSavedSettingsRef.current = {
          interval: loadedInterval,
          dailyFocusTarget: loadedDailyTarget,
          recallMinutesPerDay: loadedRecallMinutes,
          openAtLogin: loadedOpen,
          showWidget: loadedShowWidget,
          theme: loadedTheme,
          autoCheckUpdates: loadedAutoCheck,
          autoDownloadUpdates: loadedAutoDownload
        }
        setLoaded(true)
      })
      .catch((err) => {
        console.error('Failed to load settings:', err)
        setLoaded(true)
      })
  }, [onIntervalChange])

  useEffect(() => {
    const unsub = window.api.events.onDataUpdated(async (target?: SyncTarget) => {
      if (target && !target.syncSettings) return
      try {
        const latest = await window.api.settings.get()
        if (!latest) return

        const pending = pendingPatchRef.current
        if (
          typeof latest.sessionDurationMinutes === 'number' &&
          pending.sessionDurationMinutes === undefined
        ) {
          setInterval_(latest.sessionDurationMinutes)
        }
        if (
          typeof latest.dailyFocusTargetMinutes === 'number' &&
          pending.dailyFocusTargetMinutes === undefined
        ) {
          setDailyFocusTarget(latest.dailyFocusTargetMinutes)
        }
        if (
          typeof latest.recallMinutesPerDay === 'number' &&
          pending.recallMinutesPerDay === undefined
        ) {
          setRecallMinutesPerDay(latest.recallMinutesPerDay)
        }
        if (typeof latest.openAtLogin === 'boolean') setOpenAtLogin(latest.openAtLogin)
        if (typeof latest.showWidget === 'boolean') setShowWidget(latest.showWidget)
        if (typeof latest.autoCheckUpdates === 'boolean')
          setAutoCheckUpdates(latest.autoCheckUpdates)
        if (typeof latest.autoDownloadUpdates === 'boolean')
          setAutoDownloadUpdates(latest.autoDownloadUpdates)
        if (typeof latest.lastUpdateCheck === 'number') setLastUpdateCheck(latest.lastUpdateCheck)
        if (latest.theme && latest.theme !== theme) setTheme(latest.theme, false)
        onExternalSync?.()

        if (lastSavedSettingsRef.current) {
          lastSavedSettingsRef.current = {
            interval:
              typeof latest.sessionDurationMinutes === 'number'
                ? latest.sessionDurationMinutes
                : lastSavedSettingsRef.current.interval,
            dailyFocusTarget:
              typeof latest.dailyFocusTargetMinutes === 'number'
                ? latest.dailyFocusTargetMinutes
                : lastSavedSettingsRef.current.dailyFocusTarget,
            recallMinutesPerDay:
              typeof latest.recallMinutesPerDay === 'number'
                ? latest.recallMinutesPerDay
                : lastSavedSettingsRef.current.recallMinutesPerDay,
            openAtLogin:
              typeof latest.openAtLogin === 'boolean'
                ? latest.openAtLogin
                : lastSavedSettingsRef.current.openAtLogin,
            showWidget:
              typeof latest.showWidget === 'boolean'
                ? latest.showWidget
                : lastSavedSettingsRef.current.showWidget,
            theme: latest.theme || lastSavedSettingsRef.current.theme,
            autoCheckUpdates:
              typeof latest.autoCheckUpdates === 'boolean'
                ? latest.autoCheckUpdates
                : lastSavedSettingsRef.current.autoCheckUpdates,
            autoDownloadUpdates:
              typeof latest.autoDownloadUpdates === 'boolean'
                ? latest.autoDownloadUpdates
                : lastSavedSettingsRef.current.autoDownloadUpdates
          }
        }
      } catch (err) {
        console.warn('SettingsPanel: Failed to process settings update event:', err)
      }
    })
    return () => {
      if (typeof unsub === 'function') unsub()
    }
  }, [theme, setTheme, onExternalSync])

  useEffect(() => {
    if (!loaded || !lastSavedSettingsRef.current) return

    const last = lastSavedSettingsRef.current
    const isDifferent =
      last.interval !== interval ||
      last.dailyFocusTarget !== dailyFocusTarget ||
      last.recallMinutesPerDay !== recallMinutesPerDay ||
      last.openAtLogin !== openAtLogin ||
      last.showWidget !== showWidget ||
      last.theme !== theme ||
      last.autoCheckUpdates !== autoCheckUpdates ||
      last.autoDownloadUpdates !== autoDownloadUpdates

    if (!isDifferent) return

    const isDiscreteChange =
      last.openAtLogin !== openAtLogin ||
      last.showWidget !== showWidget ||
      last.theme !== theme ||
      last.autoCheckUpdates !== autoCheckUpdates ||
      last.autoDownloadUpdates !== autoDownloadUpdates

    lastSavedSettingsRef.current = {
      interval,
      dailyFocusTarget,
      recallMinutesPerDay,
      openAtLogin,
      showWidget,
      theme,
      autoCheckUpdates,
      autoDownloadUpdates
    }

    if (last.interval !== interval) {
      onIntervalChange(interval)
    }

    const patch = pendingPatchRef.current
    if (last.interval !== interval) patch.sessionDurationMinutes = interval
    if (last.dailyFocusTarget !== dailyFocusTarget) patch.dailyFocusTargetMinutes = dailyFocusTarget
    if (last.recallMinutesPerDay !== recallMinutesPerDay)
      patch.recallMinutesPerDay = recallMinutesPerDay
    if (last.openAtLogin !== openAtLogin) patch.openAtLogin = openAtLogin
    if (last.showWidget !== showWidget) patch.showWidget = showWidget
    if (last.theme !== theme) patch.theme = theme
    if (last.autoCheckUpdates !== autoCheckUpdates) patch.autoCheckUpdates = autoCheckUpdates
    if (last.autoDownloadUpdates !== autoDownloadUpdates)
      patch.autoDownloadUpdates = autoDownloadUpdates

    const saveAction = async (): Promise<void> => {
      const currentPatch = pendingPatchRef.current
      pendingPatchRef.current = {}
      pendingSaveRef.current = null
      try {
        await window.api.settings.patch(currentPatch)
        await onSettingsSaved()
        onIntervalChange(interval)
      } catch (err) {
        pendingPatchRef.current = { ...currentPatch, ...pendingPatchRef.current }
        console.error('Failed to save settings:', err)
        toast.error('Failed to save settings', 'Settings')
      }
    }

    pendingSaveRef.current = saveAction

    const delay = isDiscreteChange ? 0 : 1000
    const timer = setTimeout(() => {
      void saveAction()
    }, delay)

    return () => clearTimeout(timer)
  }, [
    interval,
    dailyFocusTarget,
    recallMinutesPerDay,
    openAtLogin,
    showWidget,
    theme,
    autoCheckUpdates,
    autoDownloadUpdates,
    loaded,
    onSettingsSaved,
    onIntervalChange,
    toast
  ])

  return {
    interval,
    setInterval: setInterval_,
    dailyFocusTarget,
    setDailyFocusTarget,
    recallMinutesPerDay,
    setRecallMinutesPerDay,
    openAtLogin,
    setOpenAtLogin,
    showWidget,
    setShowWidget,
    lastUpdateCheck
  }
}
