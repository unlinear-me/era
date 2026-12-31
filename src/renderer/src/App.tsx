import { lazy, Suspense, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Tabs, TabsContent } from './components/ui/tabs'
import { PageShell } from './components/DashboardLayout'
import { EraLogo } from './components/EraLogo'
import { TodayTabView } from './components/TodayTabView'
import { type AppTab } from '@shared/types/navigation'
import { cn, isFocusLog, isMacPlatform, isScheduledLater } from './lib/utils'
import { useTheme } from './lib/theme'
import { useToast } from './lib/useToast'
import { FocusSessionProvider } from './context/FocusSessionProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useDateRollover } from './hooks/useDateRollover'
import { useTabNavigation } from './hooks/useTabNavigation'
import { useTodayMetrics } from './hooks/useTodayMetrics'
import { useReviewMetrics } from './hooks/useReviewMetrics'
import { useGoalOperations } from './hooks/useGoalOperations'
import { useAppDataOrchestrator } from './hooks/useAppDataOrchestrator'
import { useAppGlobalListeners } from './hooks/useAppGlobalListeners'
import { useAppShellHandlers } from './hooks/useAppShellHandlers'
import { AppSidebar } from './components/AppSidebar'
import { GoalsPanel } from './components/GoalsPanel'
import { useWeeklyInsights } from './hooks/useWeeklyInsights'
import { type BreakNudgePayload } from '@shared/types/session'
import { parseLocalDate } from '@shared/date'
import { AppModals } from './components/AppModals'
import type { HorizonNavigationTarget } from './features/horizon-goals/types'

const HorizonsTab = lazy(() =>
  import('./features/horizon-goals/components/HorizonsTab').then((m) => ({
    default: m.HorizonsTab
  }))
)
const StillKnownTab = lazy(() =>
  import('./features/still-known/StillKnownTab').then((m) => ({
    default: m.StillKnownTab
  }))
)
const ReviewTab = lazy(() =>
  import('./components/ReviewTab').then((m) => ({ default: m.ReviewTab }))
)
const SettingsPanel = lazy(() =>
  import('./components/SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
)

function App(): React.JSX.Element {
  const isMac = useMemo(() => isMacPlatform(), [])
  const [theme, setTheme] = useTheme()
  const toast = useToast()

  const [isShortcutGuideOpen, setIsShortcutGuideOpen] = useState(false)
  const [isCustomizeShortcutsOpen, setIsCustomizeShortcutsOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = useState(false)
  const [isConditioningOpen, setIsConditioningOpen] = useState(false)
  const [editRequest, setEditRequest] = useState<{ id: string } | null>(null)
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false)
  const [activeBreakNudge, setActiveBreakNudge] = useState<BreakNudgePayload | null>(null)
  const [horizonNavTarget, setHorizonNavTarget] = useState<HorizonNavigationTarget | null>(null)
  const onboardingCheckDoneRef = useRef(false)
  const rolloverHandlerRef = useRef<(() => void) | null>(null)
  const tabChangeHandlerRef = useRef<((targetTab: AppTab) => Promise<void>) | null>(null)

  const {
    todayDateStr,
    selectedDayDate,
    selectedDayDateRef,
    setSelectedDayDate,
    hasUserSelectedDateRef,
    getTodayStr,
    checkDateRollover
  } = useDateRollover({ onRollover: () => rolloverHandlerRef.current?.() })

  const { tab, setTab, visitedTabs, triggerAddGoal, setTriggerAddGoal } = useTabNavigation({
    onTabChange: (targetTab) => tabChangeHandlerRef.current?.(targetTab)
  })

  const {
    loading,
    tabLoading,
    setTabLoading,
    logs,
    heatmapData,
    todayGoals,
    setTodayGoals,
    todayReview,
    selectedDayReview,
    interval,
    setInterval_,
    dailyFocusTargetMinutes,
    persistedLoggedMinutesMap,
    loadHeatmap,
    loadDayReview,
    loadTodayData,
    loadReview,
    tabRef
  } = useAppDataOrchestrator({ getTodayStr, selectedDayDateRef, checkDateRollover, setTheme, tab })

  useEffect(() => {
    rolloverHandlerRef.current = () => {
      onboardingCheckDoneRef.current = false
      loadTodayData()
      loadHeatmap()
    }
  }, [loadTodayData, loadHeatmap])

  useAppGlobalListeners({
    loading,
    logsLength: logs.length,
    todayGoals,
    heatmapData,
    toast,
    setTab,
    setIsShortcutGuideOpen,
    setIsSearchOpen,
    setIsQuickCaptureOpen,
    setIsOnboardingOpen,
    setActiveBreakNudge,
    onboardingCheckDoneRef
  })

  const {
    handleAddGoal,
    handleFocusOnly,
    handleUpdateGoal,
    handleUpdateGoals,
    handlePromoteGoal,
    handleDeleteGoal,
    handleDeleteGoals,
    handleGoalRestored,
    handleCarryGoal,
    handleCarryAllGoals,
    handleReopenGoal,
    handleResetTriggerAdd,
    handleNavigateToToday,
    handleOpenPlanner,
    ambiguityGate,
    openAmbiguityGate
  } = useGoalOperations({
    getTodayStr,
    todayGoals,
    setTodayGoals,
    loadTodayData,
    toast,
    setTab,
    setTriggerAddGoal,
    loadHeatmap,
    loadDayReview,
    selectedDayDateRef,
    tabRef
  })

  const handlers = useAppShellHandlers({
    todayDateStr,
    getTodayStr,
    hasUserSelectedDateRef,
    selectedDayDateRef,
    setSelectedDayDate,
    setTab,
    setTabLoading,
    setTriggerAddGoal,
    setInterval_,
    setEditRequest,
    setIsOnboardingOpen,
    loadTodayData,
    loadDayReview,
    loadReview,
    handleAddGoal,
    toast
  })

  useEffect(() => {
    tabChangeHandlerRef.current = handlers.handleTabChange
  }, [handlers.handleTabChange])

  const handleCloseNudge = useCallback(() => setActiveBreakNudge(null), [])
  const handleOpenSearch = useCallback(() => setIsSearchOpen(true), [])
  const handleCloseSearch = useCallback(() => setIsSearchOpen(false), [])

  const dueGoals = useMemo(
    () => todayGoals.filter((g) => !isScheduledLater(g, todayDateStr)),
    [todayGoals, todayDateStr]
  )

  const {
    activeTodayGoals,
    plannedTodayGoals,
    todayDoneGoals,
    productiveToday,
    goalLoggedMinutesMap,
    heatmapStats,
    streakHint
  } = useTodayMetrics({
    todayGoals: dueGoals,
    logs,
    todayReview,
    persistedLoggedMinutesMap,
    heatmapData,
    todayDateStr,
    dailyFocusTargetMinutes
  })

  const { reviewSessionCount, reviewProductiveMins, reviewFocusHint, reviewSessionsHint } =
    useReviewMetrics({
      selectedDayDate,
      todayDateStr: getTodayStr(),
      selectedDayReview,
      todayReview,
      productiveToday
    })

  const todayLabel = useMemo(
    () =>
      parseLocalDate(todayDateStr).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric'
      }),
    [todayDateStr]
  )
  const todaySessionCount = useMemo(() => logs.filter(isFocusLog).length, [logs])
  const weeklyInsights = useWeeklyInsights(getTodayStr(), tab === 'review')

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-muted-foreground">
        <div className="flex flex-col items-center gap-4">
          <EraLogo size={52} variant="tile" animated />
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold tracking-tight text-foreground/80">era</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <FocusSessionProvider
      onUpdateDailyGoal={handleUpdateGoal}
      onDataRefresh={loadTodayData}
      availableGoals={dueGoals}
      defaultIntervalMinutes={interval}
    >
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as AppTab)}
        orientation="vertical"
        className="flex h-screen w-screen overflow-hidden bg-background font-sans text-foreground"
      >
        <a href="#main-content" className="skip-to-content">
          Skip to content
        </a>
        <div
          className={cn('absolute right-0 top-0 z-20 h-9', isMac ? 'left-20' : 'left-0')}
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        />
        {isMac && (
          <div
            className="absolute left-0 top-0 z-50 h-8.5 w-20"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            aria-hidden="true"
          />
        )}
        <AppSidebar isMac={isMac} onOpenSearch={handleOpenSearch} />
        <div
          id="main-content"
          role="main"
          className="relative mb-2 mr-2 mt-9 min-w-0 flex-1 overflow-hidden rounded-2xl border border-border bg-card"
        >
          {tabLoading && (
            <div className="absolute top-0 left-0 right-0 z-40 h-0.5 overflow-hidden">
              <div className="h-full w-1/3 bg-primary/70 rounded-full animate-[shimmer_1s_ease-in-out_infinite]" />
            </div>
          )}
          <TabsContent
            value="today"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            <ErrorBoundary fallbackTitle="Today panel encountered an error">
              <TodayTabView
                todayLabel={todayLabel}
                activeTodayGoals={activeTodayGoals}
                plannedTodayGoals={plannedTodayGoals}
                todayDoneGoals={todayDoneGoals}
                dueGoals={dueGoals}
                todayGoals={todayGoals}
                logs={logs}
                interval={interval}
                goalLoggedMinutesMap={goalLoggedMinutesMap}
                productiveToday={productiveToday}
                todaySessionCount={todaySessionCount}
                currentStreak={heatmapStats.currentStreak}
                streakHint={streakHint}
                dailyFocusTargetMinutes={dailyFocusTargetMinutes}
                editRequest={editRequest}
                triggerAdd={tab === 'today' ? triggerAddGoal : 0}
                onResetTriggerAdd={handleResetTriggerAdd}
                onPromoteGoal={handlePromoteGoal}
                onFocusOnly={handleFocusOnly}
                onOpenPlanner={handleOpenPlanner}
                onUpdateGoal={handleUpdateGoal}
                onDeleteGoal={handleDeleteGoal}
                onAddGoal={handleAddGoal}
              />
            </ErrorBoundary>
          </TabsContent>
          <TabsContent
            value="goals"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            {visitedTabs.has('goals') && (
              <ErrorBoundary fallbackTitle="Goals panel encountered an error">
                <PageShell className="flex max-w-none flex-col overflow-hidden">
                  <GoalsPanel
                    dailyGoals={todayGoals}
                    onAddDailyGoal={handleAddGoal}
                    onUpdateDailyGoal={handleUpdateGoal}
                    onUpdateDailyGoals={handleUpdateGoals}
                    onDeleteDailyGoal={handleDeleteGoal}
                    onDeleteDailyGoals={handleDeleteGoals}
                    onGoalRestored={handleGoalRestored}
                    onCarryDailyGoal={handleCarryGoal}
                    triggerAdd={tab === 'goals' ? triggerAddGoal : 0}
                    onResetTriggerAdd={handleResetTriggerAdd}
                    isActive={tab === 'goals'}
                    onNavigateToToday={handleNavigateToToday}
                    onOpenShortcuts={() => setIsShortcutGuideOpen(true)}
                    onOpenCustomizeShortcuts={() => {
                      setTab('settings')
                      setIsCustomizeShortcutsOpen(true)
                    }}
                    onOpenAmbiguityGate={openAmbiguityGate}
                  />
                </PageShell>
              </ErrorBoundary>
            )}
          </TabsContent>
          <TabsContent
            value="horizons"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            {visitedTabs.has('horizons') && (
              <ErrorBoundary fallbackTitle="Horizons panel encountered an error">
                <Suspense fallback={null}>
                  <HorizonsTab
                    navigationTarget={horizonNavTarget}
                    onNavigationHandled={() => setHorizonNavTarget(null)}
                    onOpenToday={handleNavigateToToday}
                    onTodayTaskCreated={(title, startNow) => {
                      void loadTodayData()
                      toast.success(
                        startNow
                          ? `"${title}" added and moved to In Progress.`
                          : `"${title}" added to Today.`,
                        'Step grounded'
                      )
                      if (startNow) setTab('today')
                    }}
                  />
                </Suspense>
              </ErrorBoundary>
            )}
          </TabsContent>
          <TabsContent
            value="still-known"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            {visitedTabs.has('still-known') && (
              <ErrorBoundary fallbackTitle="Still known panel encountered an error">
                <Suspense fallback={null}>
                  <StillKnownTab />
                </Suspense>
              </ErrorBoundary>
            )}
          </TabsContent>
          <TabsContent
            value="review"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            {visitedTabs.has('review') && (
              <ErrorBoundary fallbackTitle="Review panel encountered an error">
                <Suspense fallback={null}>
                  <ReviewTab
                    selectedDayDate={selectedDayDate}
                    todayStr={getTodayStr()}
                    review={selectedDayReview}
                    productiveMinutes={reviewProductiveMins}
                    sessionCount={reviewSessionCount}
                    focusHint={reviewFocusHint}
                    sessionsHint={reviewSessionsHint}
                    currentStreak={heatmapStats.currentStreak}
                    streakHint={streakHint}
                    heatmapData={heatmapData}
                    dailyTargetMinutes={dailyFocusTargetMinutes}
                    insights={weeklyInsights}
                    onDateChange={handlers.handleReviewDateChange}
                    onDayClick={handlers.handleDayClick}
                    onCarryGoal={handleCarryGoal}
                    onCarryAllGoals={handleCarryAllGoals}
                    onReopenGoal={handleReopenGoal}
                  />
                </Suspense>
              </ErrorBoundary>
            )}
          </TabsContent>
          <TabsContent
            value="settings"
            className="h-full mt-0 data-[state=inactive]:hidden outline-none"
          >
            {tab === 'settings' && (
              <ErrorBoundary fallbackTitle="Settings panel encountered an error">
                <Suspense fallback={null}>
                  <SettingsPanel
                    theme={theme}
                    setTheme={setTheme}
                    onSettingsSaved={handlers.handleSettingsSaved}
                    onSyncComplete={handlers.handleSyncComplete}
                    onIntervalChange={handlers.handleIntervalChange}
                    onOpenShortcuts={() => setIsCustomizeShortcutsOpen(true)}
                  />
                </Suspense>
              </ErrorBoundary>
            )}
          </TabsContent>
        </div>
      </Tabs>
      <AppModals
        isMac={isMac}
        tab={tab}
        setTab={setTab}
        todayGoals={todayGoals}
        nextGoal={activeTodayGoals[0] ?? plannedTodayGoals[0]}
        interval={interval}
        dailyFocusTargetMinutes={dailyFocusTargetMinutes}
        isSearchOpen={isSearchOpen}
        onCloseSearch={handleCloseSearch}
        onOpenTask={handlers.handleOpenTask}
        onCreateTask={handlers.handleCreatePlannedTask}
        onNewTask={handlers.handleSearchNewTask}
        onOpenHorizonGoal={(target) => {
          setHorizonNavTarget(target)
          setTab('horizons')
        }}
        isShortcutGuideOpen={isShortcutGuideOpen}
        setIsShortcutGuideOpen={setIsShortcutGuideOpen}
        isCustomizeShortcutsOpen={isCustomizeShortcutsOpen}
        setIsCustomizeShortcutsOpen={setIsCustomizeShortcutsOpen}
        activeBreakNudge={activeBreakNudge}
        onCloseNudge={handleCloseNudge}
        isOnboardingOpen={isOnboardingOpen}
        onSkipOnboarding={handlers.handleSkipOnboarding}
        onCompleteOnboarding={handlers.handleCompleteOnboarding}
        ambiguityGate={ambiguityGate}
        isQuickCaptureOpen={isQuickCaptureOpen}
        setIsQuickCaptureOpen={setIsQuickCaptureOpen}
        onQuickCapture={handlers.handleQuickCapture}
        isConditioningOpen={isConditioningOpen}
        setIsConditioningOpen={setIsConditioningOpen}
      />
    </FocusSessionProvider>
  )
}

export default App
