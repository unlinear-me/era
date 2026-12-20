import type React from 'react'
import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { type Task } from '@shared/types/task'
import { type ReminderStatus, type SessionTimerPayload } from '@shared/types/session'
import { type SyncTarget } from '@shared/types/sync'
import { localDateStr } from '@shared/date'
import { focusMinutesOf } from '@shared/logMinutes'
import { getPauseClockStart } from '@shared/sessionWork'
import { cn } from '../lib/utils'
import { useWidgetDrag } from './widget/useWidgetDrag'
import { deriveWidgetDisplay } from './widget/widgetDisplay'

export function TaskbarWidget(): React.JSX.Element {
  const [session, setSession] = useState<SessionTimerPayload | null>(null)
  const [reminderStatus, setReminderStatus] = useState<ReminderStatus | null>(null)
  const [dailyGoals, setDailyGoals] = useState<Task[]>([])
  const [displaySeconds, setDisplaySeconds] = useState<number>(0)
  const [pauseSeconds, setPauseSeconds] = useState<number>(0)
  const [emptyInProgressSeconds, setEmptyInProgressSeconds] = useState<number>(0)
  // Focus on an in-progress task without a running timer, counted from the check-in block's start
  const [taskFocusSeconds, setTaskFocusSeconds] = useState<number>(0)
  const [todayProductiveMinutes, setTodayProductiveMinutes] = useState<number>(0)
  const [dailyFocusTargetMinutes, setDailyFocusTargetMinutes] = useState<number>(480)

  const targetEpochRef = useRef<number>(0)
  const emptyInProgressStartEpochRef = useRef<number>(0)
  const dailyGoalsRef = useRef<Task[]>([])
  const sessionRef = useRef<SessionTimerPayload | null>(session)
  const reminderStatusRef = useRef<ReminderStatus | null>(null)
  useLayoutEffect(() => {
    dailyGoalsRef.current = dailyGoals
    sessionRef.current = session
    reminderStatusRef.current = reminderStatus
  }, [dailyGoals, session, reminderStatus])
  const lastDateRef = useRef<string>(localDateStr(new Date()))

  const { hasMovedRef, handlePointerDown, handlePointerMove, handlePointerUp } = useWidgetDrag()

  const fetchTodayMinutes = useCallback(async (): Promise<void> => {
    try {
      const todayStr = localDateStr(new Date())
      const review = await window.api.logs.getDayReview(todayStr)
      if (review && typeof review.totalProductiveMinutes === 'number') {
        setTodayProductiveMinutes(review.totalProductiveMinutes)
        return
      }
      const logs = await window.api.logs.get(todayStr)
      if (Array.isArray(logs)) {
        setTodayProductiveMinutes(logs.reduce((sum, l) => sum + Math.round(focusMinutesOf(l)), 0))
      }
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch today logs:', err)
    }
  }, [])

  const fetchGoals = useCallback(async (): Promise<void> => {
    try {
      const goals = await window.api.goals.get(localDateStr(new Date()))
      if (Array.isArray(goals)) setDailyGoals(goals)
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch goals:', err)
    }
  }, [])

  const fetchSession = useCallback(async (): Promise<void> => {
    try {
      const state = await window.api.session.getState()
      if (state) setSession(state)
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch session state:', err)
    }
  }, [])

  const fetchDailyTarget = useCallback(async (): Promise<void> => {
    try {
      const settings = await window.api.settings.get()
      if (typeof settings?.dailyFocusTargetMinutes === 'number') {
        setDailyFocusTargetMinutes(settings.dailyFocusTargetMinutes)
      }
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch daily target:', err)
    }
  }, [])

  const checkDayRollover = useCallback((): boolean => {
    const todayStr = localDateStr(new Date())
    if (lastDateRef.current && todayStr !== lastDateRef.current) {
      lastDateRef.current = todayStr
      void fetchTodayMinutes()
      void fetchGoals()
      return true
    }
    lastDateRef.current = todayStr
    return false
  }, [fetchGoals, fetchTodayMinutes])

  const fetchReminderStatus = useCallback(async (): Promise<void> => {
    try {
      const status = await window.api.scheduler.getStatus()
      reminderStatusRef.current = status
      setReminderStatus(status)
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch reminder status:', err)
    }
  }, [])

  const fetchStatus = useCallback(async (): Promise<void> => {
    try {
      const status = await window.api.scheduler.getStatus()
      reminderStatusRef.current = status
      setReminderStatus(status)
      void fetchTodayMinutes()
      void fetchGoals()
      void fetchSession()
      void fetchDailyTarget()
      checkDayRollover()
      if (status?.nextPromptTime) {
        targetEpochRef.current = new Date(status.nextPromptTime).getTime()
      }
    } catch (err) {
      console.warn('TaskbarWidget: Failed to fetch reminder status:', err)
    }
  }, [fetchGoals, fetchSession, fetchDailyTarget, checkDayRollover, fetchTodayMinutes])

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void fetchStatus()
      void fetchSession()
    }, 0)

    const onVisibilityStatus = (): void => {
      if (!document.hidden) {
        void fetchStatus()
        void fetchSession()
        checkDayRollover()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityStatus)
    return () => {
      window.clearTimeout(initialTimer)
      document.removeEventListener('visibilitychange', onVisibilityStatus)
    }
  }, [fetchStatus, fetchSession, checkDayRollover])

  const updateCountdown = useCallback((): void => {
    if (document.hidden) return
    const curSession = sessionRef.current
    const curGoals = dailyGoalsRef.current
    const hasInProgress = Boolean(
      curGoals.some((g) => !g.deletedAt && g.status === 'in_progress') || curSession?.isActive
    )

    if (curSession && curSession.isActive) {
      emptyInProgressStartEpochRef.current = 0
      setEmptyInProgressSeconds(0)

      if (curSession.isAfk) {
        const afkStart =
          curSession.afkBreakStartEpoch ||
          (curSession.startedAt ? new Date(curSession.startedAt).getTime() : 0) ||
          Date.now()
        setDisplaySeconds(Math.max(0, Math.floor((Date.now() - afkStart) / 1000)))
        setPauseSeconds(0)
      } else if (curSession.isPaused) {
        setDisplaySeconds(curSession.secondsRemaining)
        const pauseStart = getPauseClockStart(curSession)
        setPauseSeconds(
          pauseStart > 0 ? Math.max(0, Math.floor((Date.now() - pauseStart) / 1000)) : 0
        )
      } else if (curSession.startedAt) {
        const startMs = new Date(curSession.startedAt).getTime()
        if (!isNaN(startMs) && startMs > 0 && curSession.totalSeconds > 0) {
          const elapsedSec = Math.floor(
            (Date.now() - startMs - (curSession.accumulatedPausedMs || 0)) / 1000
          )
          setDisplaySeconds(curSession.totalSeconds - elapsedSec)
        } else {
          setDisplaySeconds(curSession.secondsRemaining)
        }
        setPauseSeconds(0)
      } else {
        setDisplaySeconds(curSession.secondsRemaining)
        setPauseSeconds(0)
      }
    } else {
      setDisplaySeconds(0)
      setPauseSeconds(0)

      const sessionEpoch = curSession?.emptyInProgressStartEpoch
      const hasSessionBreak = typeof sessionEpoch === 'number' && sessionEpoch > 0

      if (hasSessionBreak || !hasInProgress) {
        if (hasSessionBreak) {
          emptyInProgressStartEpochRef.current = sessionEpoch
        } else if (!emptyInProgressStartEpochRef.current) {
          emptyInProgressStartEpochRef.current = Date.now()
        }
        setEmptyInProgressSeconds(
          Math.max(0, Math.floor((Date.now() - emptyInProgressStartEpochRef.current) / 1000))
        )
      } else {
        emptyInProgressStartEpochRef.current = 0
        setEmptyInProgressSeconds(0)
      }
    }

    const status = reminderStatusRef.current
    const blockStartMs = Date.parse(status?.currentBlockStartedAt ?? '')
    setTaskFocusSeconds(
      blockStartMs > 0
        ? Math.max(0, Math.floor((Date.now() - blockStartMs - (status?.awayMs ?? 0)) / 1000))
        : 0
    )
  }, [])

  useEffect(() => {
    const cleanup = window.api.events.onDataUpdated((target?: SyncTarget) => {
      if (typeof target?.todayMinutes === 'number') {
        setTodayProductiveMinutes(target.todayMinutes)
      } else if (!target?.syncSettings) {
        void fetchTodayMinutes()
      }

      if (target?.syncSettings) {
        void fetchStatus()
        void fetchDailyTarget()
      } else {
        fetchGoals()
          .then(() => updateCountdown())
          .catch((err) => console.warn('TaskbarWidget: fetchGoals failed:', err))
        fetchSession()
          .then(() => updateCountdown())
          .catch((err) => console.warn('TaskbarWidget: fetchSession failed:', err))
        void fetchReminderStatus()
      }
    })
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  }, [
    fetchStatus,
    fetchReminderStatus,
    fetchGoals,
    fetchSession,
    fetchDailyTarget,
    fetchTodayMinutes,
    updateCountdown
  ])

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void fetchSession()
    }, 0)
    const cleanup = window.api.session.onSessionUpdate((payload) => setSession(payload))
    return () => {
      window.clearTimeout(initialTimer)
      if (typeof cleanup === 'function') cleanup()
    }
  }, [fetchSession])

  useEffect(() => {
    updateCountdown()
  }, [session, reminderStatus, dailyGoals, updateCountdown])

  useEffect(() => {
    updateCountdown()
    checkDayRollover()
    const timer = setInterval(() => {
      updateCountdown()
      checkDayRollover()
    }, 500)
    const statusTimer = setInterval(() => {
      if (!document.hidden) void fetchReminderStatus()
    }, 10_000)

    const onVisibilityTimer = (): void => {
      if (!document.hidden) {
        updateCountdown()
        checkDayRollover()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityTimer)

    return () => {
      clearInterval(timer)
      clearInterval(statusTimer)
      document.removeEventListener('visibilitychange', onVisibilityTimer)
    }
  }, [updateCountdown, checkDayRollover, fetchReminderStatus])

  const handleClick = (e?: React.MouseEvent | React.KeyboardEvent): void => {
    if ((e?.target as HTMLElement)?.closest('button')) return
    if (hasMovedRef.current) {
      e?.preventDefault()
      return
    }
    window.api.widget.showApp()
  }

  const handleTogglePause = (e?: React.SyntheticEvent): void => {
    e?.stopPropagation()
    e?.preventDefault()
    if (session?.isAfk) {
      window.api.session.quickAction('restart-session')
      return
    }
    window.api.widget.toggleSession()
  }

  const handleContextMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    window.api.widget.contextMenu()
  }

  const {
    timerText,
    stage,
    progressFraction,
    actionTitle,
    tooltipText,
    isRunning,
    timerSizeClass
  } = deriveWidgetDisplay({
    session,
    reminderStatus,
    dailyGoals,
    displaySeconds,
    pauseSeconds,
    emptyInProgressSeconds,
    taskFocusSeconds,
    todayProductiveMinutes,
    dailyFocusTargetMinutes
  })

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      style={{ width: 100, height: 32, maxHeight: 32 }}
      className="relative overflow-hidden flex items-center justify-center select-none bg-transparent cursor-pointer"
    >
      <div
        tabIndex={0}
        role="button"
        aria-label={tooltipText}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key.toLowerCase() === 'p') {
            e.preventDefault()
            handleTogglePause(e)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            handleClick()
          }
        }}
        style={{ width: 96, height: 28, maxHeight: 28 }}
        className={cn(
          'relative isolate flex shrink-0 items-center overflow-hidden rounded-full transition-colors duration-500 focus-visible:-outline-offset-2',
          stage === 'focus' && 'bg-stage-focus text-white',
          stage === 'rest' && 'bg-stage-rest text-white'
        )}
        title={tooltipText}
      >
        <div
          aria-hidden="true"
          className={cn(
            'absolute inset-0 -z-10 origin-left transition-transform duration-500 ease-linear motion-reduce:transition-none',
            stage === 'focus' ? 'bg-stage-focus-fill' : 'bg-stage-rest-fill'
          )}
          style={{ transform: `scaleX(${progressFraction})` }}
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full border border-white/15"
        />

        <button
          type="button"
          onClick={handleTogglePause}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="flex h-full w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/80 transition-colors duration-150 hover:bg-white/15 hover:text-white focus:outline-none"
          title={actionTitle}
          aria-label={actionTitle}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            {isRunning ? (
              <>
                <rect x="4" y="3" width="5.5" height="18" rx="2" />
                <rect x="14.5" y="3" width="5.5" height="18" rx="2" />
              </>
            ) : (
              <path
                d="M7.5 4.5v15l12-7.5z"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </button>

        <span
          className={cn(
            'min-w-0 flex-1 whitespace-nowrap pr-2.5 text-center font-medium leading-none tracking-tight tabular-nums',
            timerSizeClass
          )}
        >
          {timerText}
        </span>
      </div>
    </div>
  )
}
