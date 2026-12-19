import { useState, useEffect, useCallback, useRef } from 'react'
import { type LogEntry, type DayReviewData, type HeatmapData } from '@shared/types/log'
import { type Task } from '@shared/types/task'
import { type SyncTarget } from '@shared/types/sync'
import { type ThemeMode } from '@shared/types/settings'
import { shiftDate } from '@shared/date'
import { hydrateSavedGroupColors, syncGroupColorsFromGoals } from '../lib/groupTheme'

export interface UseAppDataOrchestratorParams {
  getTodayStr: () => string
  selectedDayDateRef: React.MutableRefObject<string>
  checkDateRollover: () => void
  setTheme: (theme: ThemeMode, broadcast?: boolean) => void
  tab: 'today' | 'goals' | 'horizons' | 'review' | 'settings'
}

export interface AppDataOrchestratorResult {
  loading: boolean
  tabLoading: boolean
  setTabLoading: React.Dispatch<React.SetStateAction<boolean>>
  logs: LogEntry[]
  setLogs: React.Dispatch<React.SetStateAction<LogEntry[]>>
  heatmapData: HeatmapData
  setHeatmapData: React.Dispatch<React.SetStateAction<HeatmapData>>
  todayGoals: Task[]
  setTodayGoals: React.Dispatch<React.SetStateAction<Task[]>>
  todayReview: DayReviewData | null
  selectedDayReview: DayReviewData | null
  setSelectedDayReview: React.Dispatch<React.SetStateAction<DayReviewData | null>>
  interval: number
  setInterval_: React.Dispatch<React.SetStateAction<number>>
  dailyFocusTargetMinutes: number
  persistedLoggedMinutesMap: Record<string, number>
  loadHeatmap: () => Promise<void>
  loadDayReview: (date: string) => Promise<void>
  loadTodayData: () => Promise<void>
  loadReview: () => Promise<void>
  runCoordinatedRefresh: () => Promise<void>
  tabRef: React.MutableRefObject<'today' | 'goals' | 'horizons' | 'review' | 'settings'>
}

/** Reloads in a row while the user keeps changing tasks during a load. */
const MAX_LOAD_ATTEMPTS = 3

export function useAppDataOrchestrator({
  getTodayStr,
  selectedDayDateRef,
  checkDateRollover,
  setTheme,
  tab
}: UseAppDataOrchestratorParams): AppDataOrchestratorResult {
  const [loading, setLoading] = useState(true)
  const [tabLoading, setTabLoading] = useState(false)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [heatmapData, setHeatmapData] = useState<HeatmapData>({})
  const [todayGoals, setTodayGoals] = useState<Task[]>([])
  const [todayReview, setTodayReview] = useState<DayReviewData | null>(null)
  const [selectedDayReview, setSelectedDayReview] = useState<DayReviewData | null>(null)
  const [interval, setInterval_] = useState(45)
  const [dailyFocusTargetMinutes, setDailyFocusTargetMinutes] = useState(480)
  const [persistedLoggedMinutesMap, setPersistedLoggedMinutesMap] = useState<
    Record<string, number>
  >({})

  const tabRef = useRef(tab)
  tabRef.current = tab
  useEffect(() => {
    tabRef.current = tab
  }, [tab])

  const loadHeatmap = useCallback(async () => {
    try {
      const startDate = shiftDate(getTodayStr(), -380)
      const data = await window.api.logs.getHeatmap(startDate)
      setHeatmapData(data || {})
    } catch (err) {
      console.error('Failed to load heatmap:', err)
    }
  }, [getTodayStr])

  // A slower, older response must not replace a newer one
  const dayReviewRequestRef = useRef(0)
  const todayRequestRef = useRef(0)
  const goalEditsRef = useRef(0)

  /** Changes made here, as opposed to loaded ones. */
  const editTodayGoals = useCallback<typeof setTodayGoals>((action) => {
    goalEditsRef.current++
    setTodayGoals(action)
  }, [])

  const loadDayReview = useCallback(async (date: string) => {
    const request = ++dayReviewRequestRef.current
    try {
      const data = await window.api.logs.getDayReview(date)
      if (request !== dayReviewRequestRef.current) return
      setSelectedDayReview(data)
    } catch (err) {
      console.error('Failed to load day review:', err)
    }
  }, [])

  const loadTodayAttempt = useCallback(
    async (attempt: number): Promise<void> => {
      const request = ++todayRequestRef.current
      const edits = goalEditsRef.current
      try {
        const today = getTodayStr()
        const goalsData = await window.api.goals.get(today)
        const goalIds = goalsData && goalsData.length > 0 ? goalsData.map((g: Task) => g.id) : []
        const [reviewData, loggedMinutesMap] = await Promise.all([
          window.api.logs.getDayReview(today),
          goalIds.length > 0
            ? window.api.goals.getLoggedMinutes(goalIds).catch(() => ({}))
            : Promise.resolve({})
        ])
        if (request !== todayRequestRef.current) return
        // Read before a change made meanwhile, which it would take back. Each change is saved and
        // then announced, which loads again, so giving up after a few tries loses nothing.
        if (edits !== goalEditsRef.current) {
          if (attempt < MAX_LOAD_ATTEMPTS) await loadTodayAttempt(attempt + 1)
          return
        }
        if (goalsData && goalsData.length > 0) {
          syncGroupColorsFromGoals(goalsData)
        }
        setTodayGoals(goalsData || [])
        setTodayReview(reviewData)
        if (reviewData?.logs) {
          setLogs(reviewData.logs)
        }
        if (loggedMinutesMap) {
          setPersistedLoggedMinutesMap(loggedMinutesMap)
        }
        if (selectedDayDateRef.current === today) setSelectedDayReview(reviewData)
      } catch (err) {
        console.error('Failed to load today data:', err)
      }
    },
    [getTodayStr, selectedDayDateRef]
  )
  const loadTodayData = useCallback(() => loadTodayAttempt(1), [loadTodayAttempt])

  const loadReview = useCallback(async () => {
    await Promise.all([loadHeatmap(), loadDayReview(selectedDayDateRef.current)])
  }, [loadHeatmap, loadDayReview, selectedDayDateRef])

  const applySettings = useCallback(async (): Promise<void> => {
    try {
      const settings = await window.api.settings.get()
      if (settings.theme) {
        setTheme(settings.theme, false)
      }
      if (settings.groupColors) {
        hydrateSavedGroupColors(settings.groupColors, true)
      }
      if (typeof settings.sessionDurationMinutes === 'number') {
        setInterval_(settings.sessionDurationMinutes)
      }
      if (typeof settings.dailyFocusTargetMinutes === 'number') {
        setDailyFocusTargetMinutes(settings.dailyFocusTargetMinutes)
      }
    } catch (err) {
      console.warn('useAppDataOrchestrator: Failed to apply settings:', err)
    }
  }, [setTheme])

  // loadTodayData sets today's logs too; loading them twice let an older answer win
  const runCoordinatedRefresh = useCallback(async (): Promise<void> => {
    await Promise.all([
      loadTodayData(),
      loadHeatmap(),
      tabRef.current === 'review' ? loadDayReview(selectedDayDateRef.current) : Promise.resolve(),
      applySettings()
    ])
  }, [loadTodayData, loadHeatmap, loadDayReview, selectedDayDateRef, applySettings])

  useEffect(() => {
    let isCancelled = false

    const initApp = async (): Promise<void> => {
      try {
        const [settings] = await Promise.all([
          window.api.settings.get(),
          loadTodayData(),
          loadHeatmap()
        ])
        if (isCancelled) return

        if (settings) {
          if (settings.theme) {
            setTheme(settings.theme, false)
          }
          setInterval_(settings.sessionDurationMinutes || 45)
          setDailyFocusTargetMinutes(
            typeof settings.dailyFocusTargetMinutes === 'number'
              ? settings.dailyFocusTargetMinutes
              : 480
          )
          if (settings.groupColors) {
            hydrateSavedGroupColors(settings.groupColors, true)
          }
        }
      } catch (err) {
        console.error('Failed to initialize app data:', err)
      } finally {
        if (!isCancelled) {
          setLoading(false)
        }
      }
    }

    void initApp()

    return () => {
      isCancelled = true
    }
  }, [loadTodayData, loadHeatmap, setTheme, setInterval_, setDailyFocusTargetMinutes])

  useEffect(() => {
    let debounceTimer: NodeJS.Timeout | null = null
    let isRefreshing = false
    let pendingRefresh = false

    const executeRefresh = async (): Promise<void> => {
      if (isRefreshing) {
        pendingRefresh = true
        return
      }
      isRefreshing = true
      try {
        await runCoordinatedRefresh()
      } finally {
        isRefreshing = false
        if (pendingRefresh) {
          pendingRefresh = false
          executeRefresh()
        }
      }
    }

    // Collected until the refresh runs, so that a later event does not replace an earlier one
    const pendingDates = new Set<string>()
    let pendingAll = false

    const onDataUpdated = (target?: SyncTarget): void => {
      if (target?.syncSettings) void applySettings()
      const dates = [...(target?.logDates ?? []), ...(target?.goalDates ?? [])]
      const hasDataChanges = dates.length > 0 || target?.syncPurged
      if (target?.syncSettings && !hasDataChanges) return

      dates.forEach((date) => pendingDates.add(date))
      if (!target || !hasDataChanges || target.syncPurged) pendingAll = true

      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        const refreshAll = pendingAll
        const refreshDay = pendingDates.has(selectedDayDateRef.current)
        pendingAll = false
        pendingDates.clear()
        if (refreshAll) {
          void executeRefresh()
          return
        }
        void loadTodayData()
        void loadHeatmap()
        if (tabRef.current === 'review' && refreshDay)
          void loadDayReview(selectedDayDateRef.current)
      }, 150)
    }

    const cleanup = window.api.events.onDataUpdated(onDataUpdated)

    const fallbackTimer = window.setInterval(() => {
      checkDateRollover()
      if (tabRef.current === 'review') loadDayReview(selectedDayDateRef.current)
    }, 30000)

    const handleFocus = (): void => {
      checkDateRollover()
    }
    const handleVisibility = (): void => {
      if (typeof document !== 'undefined' && !document.hidden) {
        checkDateRollover()
      }
    }
    window.addEventListener('focus', handleFocus)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility)
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      cleanup()
      window.clearInterval(fallbackTimer)
      window.removeEventListener('focus', handleFocus)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility)
      }
    }
  }, [
    loadTodayData,
    loadHeatmap,
    loadDayReview,
    runCoordinatedRefresh,
    applySettings,
    checkDateRollover,
    selectedDayDateRef
  ])

  return {
    loading,
    tabLoading,
    setTabLoading,
    logs,
    setLogs,
    heatmapData,
    setHeatmapData,
    todayGoals,
    setTodayGoals: editTodayGoals,
    todayReview,
    selectedDayReview,
    setSelectedDayReview,
    interval,
    setInterval_,
    dailyFocusTargetMinutes,
    persistedLoggedMinutesMap,
    loadHeatmap,
    loadDayReview,
    loadTodayData,
    loadReview,
    runCoordinatedRefresh,
    tabRef
  }
}
