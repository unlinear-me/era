import { useCallback, useRef } from 'react'
import { type AppSettings } from '@shared/types/settings'
import { type GoalType, type Task } from '@shared/types/task'
import { type useToast } from '@/lib/useToast'
import { isScheduledLater } from '@/lib/utils'
import type { OnboardingConfig } from '@/components/OnboardingModal'

export interface UseAppShellHandlersParams {
  todayDateStr: string
  getTodayStr: () => string
  hasUserSelectedDateRef: React.MutableRefObject<boolean>
  selectedDayDateRef: React.MutableRefObject<string>
  setSelectedDayDate: (date: string) => void
  setTab: (tab: 'today' | 'goals' | 'horizons' | 'review' | 'settings') => void
  setTabLoading: (loading: boolean) => void
  setTriggerAddGoal: React.Dispatch<React.SetStateAction<number>>
  setInterval_: (mins: number) => void
  setEditRequest: (req: { id: string } | null) => void
  setIsOnboardingOpen: (open: boolean) => void
  loadTodayData: () => Promise<void>
  loadDayReview: (date: string) => Promise<void>
  loadReview: () => Promise<void>
  handleAddGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType
  ) => Promise<unknown>
  toast: ReturnType<typeof useToast>
  toastRef: React.MutableRefObject<ReturnType<typeof useToast>>
}

export interface UseAppShellHandlersResult {
  handleTabChange: (
    targetTab: 'today' | 'goals' | 'horizons' | 'review' | 'settings'
  ) => Promise<void>
  handleDayClick: (dateStr: string) => Promise<void>
  handleReviewDateChange: (date: string) => Promise<void>
  handleQuickCapture: (title: string) => Promise<void>
  handleCreatePlannedTask: (title: string) => Promise<void>
  handleSettingsSaved: () => Promise<void>
  handleSyncComplete: () => Promise<void>
  handleIntervalChange: (n: number) => void
  handleOpenTask: (task: Task) => void
  handleSearchNewTask: () => void
  handleSkipOnboarding: () => void
  handleCompleteOnboarding: (config: OnboardingConfig) => Promise<void>
}

export function useAppShellHandlers({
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
  toast,
  toastRef
}: UseAppShellHandlersParams): UseAppShellHandlersResult {
  const tabChangeSeqRef = useRef(0)

  const handleTabChange = useCallback(
    async (targetTab: 'today' | 'goals' | 'horizons' | 'review' | 'settings') => {
      if (targetTab !== 'goals') setTriggerAddGoal(0)
      const seq = ++tabChangeSeqRef.current

      if (targetTab === 'settings' || targetTab === 'horizons') {
        setTabLoading(false)
        return
      }

      setTabLoading(true)
      try {
        if (targetTab === 'today' || targetTab === 'goals') {
          await loadTodayData()
        } else if (targetTab === 'review') {
          await loadReview()
        }
      } catch (err) {
        console.error('Failed to load tab data:', err)
      } finally {
        if (seq === tabChangeSeqRef.current) setTabLoading(false)
      }
    },
    [loadTodayData, loadReview, setTriggerAddGoal, setTabLoading]
  )

  const handleDayClick = useCallback(
    async (dateStr: string): Promise<void> => {
      hasUserSelectedDateRef.current = dateStr !== getTodayStr()
      selectedDayDateRef.current = dateStr
      setSelectedDayDate(dateStr)
      await loadDayReview(dateStr)
    },
    [loadDayReview, hasUserSelectedDateRef, selectedDayDateRef, setSelectedDayDate, getTodayStr]
  )

  const handleReviewDateChange = useCallback(
    async (date: string): Promise<void> => {
      hasUserSelectedDateRef.current = date !== getTodayStr()
      selectedDayDateRef.current = date
      setSelectedDayDate(date)
      await loadDayReview(date)
    },
    [loadDayReview, hasUserSelectedDateRef, selectedDayDateRef, setSelectedDayDate, getTodayStr]
  )

  const handleQuickCapture = useCallback(
    async (title: string) => {
      await handleAddGoal(title, undefined, undefined, undefined, undefined, 'planned', 'work')
      toast.success(`"${title}" added to Planned backlog.`, 'Stray thought captured')
    },
    [handleAddGoal, toast]
  )

  const handleCreatePlannedTask = useCallback(
    async (title: string) => {
      try {
        await handleAddGoal(title, undefined, undefined, undefined, undefined, 'planned')
        toastRef.current.success(`"${title}" is in your plan.`, 'Task added')
      } catch (err) {
        console.error('App: failed to add task from search:', err)
        toastRef.current.error('Could not add the task.', 'Try again')
      }
    },
    [handleAddGoal, toastRef]
  )

  const handleSettingsSaved = useCallback(async () => {
    try {
      const settings = await window.api.settings.get()
      if (typeof settings?.sessionDurationMinutes === 'number') {
        setInterval_(settings.sessionDurationMinutes)
      }
    } catch (e) {
      console.error('Failed to reload settings after save:', e)
    }
  }, [setInterval_])

  const handleSyncComplete = useCallback(async () => {
    await loadTodayData()
  }, [loadTodayData])

  const handleIntervalChange = useCallback((n: number) => setInterval_(n), [setInterval_])

  const handleOpenTask = useCallback(
    (task: Task) => {
      if (isScheduledLater(task, todayDateStr)) {
        setTab('goals')
        return
      }
      setTab('today')
      setEditRequest({ id: task.id })
    },
    [setTab, todayDateStr, setEditRequest]
  )

  const handleSearchNewTask = useCallback(() => {
    setTab('goals')
    setTriggerAddGoal((n) => n + 1)
  }, [setTab, setTriggerAddGoal])

  const handleSkipOnboarding = useCallback(() => {
    setIsOnboardingOpen(false)
    window.api.settings
      .patch({ hasCompletedOnboarding: true })
      .catch((err) => console.warn('App: failed to patch onboarding setting:', err))
  }, [setIsOnboardingOpen])

  const handleCompleteOnboarding = useCallback(
    async (config: OnboardingConfig) => {
      try {
        const patch: Partial<AppSettings> = {
          hasCompletedOnboarding: true,
          sessionDurationMinutes: config.intervalMinutes,
          dailyFocusTargetMinutes: config.dailyTargetMinutes
        }
        await window.api.settings.patch(patch)
        setInterval_(config.intervalMinutes)

        const task = config.initialTask
        setIsOnboardingOpen(false)
        setTab('today')
        if (task) {
          await handleAddGoal(
            task.title,
            task.deadline,
            task.note,
            task.groupTag,
            task.groupColor,
            'in_progress',
            task.goalType
          )
        }
        await loadTodayData()
      } catch (err) {
        console.error('Failed to complete onboarding:', err)
        throw err
      }
    },
    [handleAddGoal, loadTodayData, setInterval_, setTab, setIsOnboardingOpen]
  )

  return {
    handleTabChange,
    handleDayClick,
    handleReviewDateChange,
    handleQuickCapture,
    handleCreatePlannedTask,
    handleSettingsSaved,
    handleSyncComplete,
    handleIntervalChange,
    handleOpenTask,
    handleSearchNewTask,
    handleSkipOnboarding,
    handleCompleteOnboarding
  }
}
