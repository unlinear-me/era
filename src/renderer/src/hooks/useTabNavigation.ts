import { useState, useRef, useEffect, useCallback } from 'react'
import { type AppTab } from '@shared/types/navigation'

interface UseTabNavigationOptions {
  onTabChange?: (tab: AppTab) => void
}

interface UseTabNavigationReturn {
  tab: AppTab
  setTab: React.Dispatch<React.SetStateAction<AppTab>>
  visitedTabs: Set<string>
  triggerAddGoal: number
  setTriggerAddGoal: React.Dispatch<React.SetStateAction<number>>
}

export function useTabNavigation({
  onTabChange
}: UseTabNavigationOptions = {}): UseTabNavigationReturn {
  const [{ tab, visitedTabs }, setNavState] = useState<{ tab: AppTab; visitedTabs: Set<string> }>(
    () => ({ tab: 'today', visitedTabs: new Set(['today']) })
  )
  const [triggerAddGoal, setTriggerAddGoal] = useState<number>(0)

  const tabRef = useRef<AppTab>(tab)
  useEffect(() => {
    tabRef.current = tab
  }, [tab])

  const onTabChangeRef = useRef(onTabChange)
  useEffect(() => {
    onTabChangeRef.current = onTabChange
  }, [onTabChange])

  const setTab = useCallback((nextTabOrFn: React.SetStateAction<AppTab>) => {
    setNavState((prev) => {
      const nextTab = typeof nextTabOrFn === 'function' ? nextTabOrFn(prev.tab) : nextTabOrFn
      if (nextTab === prev.tab && prev.visitedTabs.has(nextTab)) return prev
      const nextVisited = prev.visitedTabs.has(nextTab)
        ? prev.visitedTabs
        : new Set(prev.visitedTabs).add(nextTab)
      return { tab: nextTab, visitedTabs: nextVisited }
    })
  }, [])

  // Single unified effect that notifies onTabChange whenever the active tab changes (skipping initial mount)
  const isFirstMountRef = useRef(true)
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false
      return
    }
    onTabChangeRef.current?.(tab)
  }, [tab])

  // Global Ctrl+N / Cmd+N adds a task: in place on Today and Planner, otherwise in Planner
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        if (
          e.target instanceof HTMLElement &&
          (e.target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(e.target.tagName))
        ) {
          return
        }
        e.preventDefault()
        if (tabRef.current !== 'goals' && tabRef.current !== 'today') {
          setTab('goals')
        }
        setTriggerAddGoal((prev) => prev + 1)
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown)
    }
  }, [setTab])

  // IPC navigation listener
  useEffect(() => {
    const cleanup = window.api.events.onNavigateTab((targetTab: AppTab) => {
      setTab(targetTab)
      if (targetTab === 'goals') {
        setTriggerAddGoal((prev) => prev + 1)
      } else {
        setTriggerAddGoal(0)
      }
    })
    return () => {
      cleanup?.()
    }
  }, [setTab])

  return {
    tab,
    setTab,
    visitedTabs,
    triggerAddGoal,
    setTriggerAddGoal
  }
}
