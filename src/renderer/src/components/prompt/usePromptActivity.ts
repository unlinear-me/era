import type React from 'react'
import { useEffect, useRef, useCallback } from 'react'
import { type PromptStep } from './types'
import { getAwayStart, getPromptInactivity } from './inactivity'
import { playBreakAlarm } from '@/lib/audio/chimes'

/** How often an unanswered prompt checks again whether the user has left the computer. */
const AWAY_RECHECK_MS = 15_000
/** How often an unanswered prompt sounds its alarm. */
const ALARM_EVERY_MS = 4_000

export interface UsePromptActivityParams {
  step: PromptStep
  setStep: React.Dispatch<React.SetStateAction<PromptStep>>
  stepRef: React.MutableRefObject<PromptStep>
  noteRef: React.MutableRefObject<string>
  status: 'idle' | 'saving' | 'error'
  statusRef: React.MutableRefObject<'idle' | 'saving' | 'error'>
  goalsCount: number
  containerRef: React.RefObject<HTMLDivElement | null>
  detailInputRef: React.RefObject<HTMLInputElement | null>
  afkBreakStartEpochRef: React.MutableRefObject<number>
  setAfkBreakSeconds: React.Dispatch<React.SetStateAction<number>>
  loadPromptData: () => Promise<void>
  resetPrompt: (options?: { keepNote?: boolean }) => void
}

export interface UsePromptActivityResult {
  promptAppearedAtRef: React.MutableRefObject<number>
  promptAnsweredAtRef: React.MutableRefObject<number>
  noteActivity: () => void
}

export function usePromptActivity(params: UsePromptActivityParams): UsePromptActivityResult {
  const {
    step,
    setStep,
    stepRef,
    noteRef,
    status,
    statusRef,
    goalsCount,
    containerRef,
    detailInputRef,
    afkBreakStartEpochRef,
    setAfkBreakSeconds,
    loadPromptData,
    resetPrompt
  } = params

  // When the visible prompt appeared; 0 while the prompt is hidden
  const promptAppearedAtRef = useRef<number>(0)
  /** The user's first reaction to the visible prompt; 0 until then. */
  const promptAnsweredAtRef = useRef<number>(0)
  /** Last time the prompt appeared or was used; 0 while it is hidden. */
  const lastActivityAtRef = useRef<number>(0)
  useEffect(() => {
    if (promptAppearedAtRef.current === 0) {
      const now = Date.now()
      promptAppearedAtRef.current = now
      lastActivityAtRef.current = now
    }
  }, [])
  const awayCheckInFlightRef = useRef(false)
  /** An unanswered prompt asks again whether the user is away no sooner than this. */
  const nextAwayCheckAtRef = useRef(0)

  const noteActivity = useCallback((): void => {
    const now = Date.now()
    lastActivityAtRef.current = now
    if (!promptAnsweredAtRef.current) promptAnsweredAtRef.current = now
  }, [])

  // The note's text cursor in the detail step, the prompt itself otherwise, so keys work at once
  const focusForStep = useCallback((): void => {
    if (stepRef.current === 'detail') detailInputRef.current?.focus()
    else containerRef.current?.focus()
  }, [stepRef, detailInputRef, containerRef])

  useEffect(() => {
    focusForStep()
  }, [step, focusForStep])

  // Listen for prompt:shown from main process to refresh data non-intrusively
  useEffect(() => {
    const cleanup = window.api.scheduler.onPromptShown(() => {
      promptAppearedAtRef.current = Date.now()
      lastActivityAtRef.current = promptAppearedAtRef.current
      promptAnsweredAtRef.current = 0
      nextAwayCheckAtRef.current = 0
      if (
        stepRef.current === 'detail' ||
        stepRef.current === 'afk' ||
        noteRef.current.trim().length > 0 ||
        statusRef.current === 'saving'
      ) {
        loadPromptData()
      } else {
        resetPrompt()
      }
      requestAnimationFrame(focusForStep)
    })
    const cleanupHidden = window.api.scheduler.onPromptHidden(() => {
      promptAppearedAtRef.current = 0
      lastActivityAtRef.current = 0
      promptAnsweredAtRef.current = 0
      if (stepRef.current === 'afk') resetPrompt({ keepNote: true })
    })
    const handleWindowFocus = (): void => {
      // A click lands where it was aimed; otherwise the prompt picks up the keyboard
      if (document.activeElement === document.body) focusForStep()
      // Note: Do NOT reset promptAppearedAtRef here. Resetting on DOM window focus drops keystrokes
      // when user clicks into the text input field. promptAppearedAtRef is only set on initial show/mount.
      if (statusRef.current !== 'saving' && stepRef.current !== 'afk') {
        loadPromptData()
      }
    }
    window.addEventListener('focus', handleWindowFocus)
    return () => {
      cleanup?.()
      cleanupHidden?.()
      window.removeEventListener('focus', handleWindowFocus)
    }
  }, [resetPrompt, loadPromptData, focusForStep, stepRef, noteRef, statusRef])

  // Auto-resize window to fit content
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    let lastSentHeight = 0
    let resizeTimer: ReturnType<typeof setTimeout> | null = null

    const sendResize = (): void => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const neededHeight =
        Math.ceil(
          Math.max(
            containerRef.current.scrollHeight,
            containerRef.current.offsetHeight,
            rect.height
          )
        ) + 16
      // Jitter dampening: only notify main process if height delta is at least 6px
      if (Math.abs(neededHeight - lastSentHeight) >= 6) {
        lastSentHeight = neededHeight
        window.api.scheduler.resizePrompt(neededHeight)
      }
    }

    const debouncedSendResize = (): void => {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(sendResize, 60)
    }

    const observer = new ResizeObserver(() => {
      debouncedSendResize()
    })
    observer.observe(el)

    sendResize()

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      observer.disconnect()
    }
  }, [step, goalsCount, containerRef])

  // Count up AFK break timer in seconds from 0, strictly synchronized with taskbar deskband
  useEffect(() => {
    if (step !== 'afk') return

    const updateAfkTimer = (): void => {
      const start = afkBreakStartEpochRef.current || Date.now()
      const elapsed = Math.max(0, Math.floor((Date.now() - start) / 1000))
      setAfkBreakSeconds(elapsed)
    }

    updateAfkTimer()
    let timerId: number | null = null
    let active = true

    const scheduleAfk = (): void => {
      if (!active) return
      const now = Date.now()
      const delay = Math.max(25, 500 - (now % 500))
      timerId = window.setTimeout(() => {
        updateAfkTimer()
        scheduleAfk()
      }, delay)
    }
    scheduleAfk()

    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && !document.hidden) updateAfkTimer()
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibility)
    }

    return () => {
      active = false
      if (timerId !== null) clearTimeout(timerId)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisibility)
      }
    }
  }, [step, afkBreakStartEpochRef, setAfkBreakSeconds])

  // Inactivity tracking: alert sound between min 3 and 5, then an away break once the system is idle too
  useEffect(() => {
    if (step === 'afk' || status === 'saving') return

    const clearUnanswered = (): void => {
      promptAppearedAtRef.current = 0
      lastActivityAtRef.current = 0
      promptAnsweredAtRef.current = 0
      nextAwayCheckAtRef.current = 0
    }

    let lastAlarmAt = 0
    const interval = setInterval(() => {
      const { state } = getPromptInactivity(lastActivityAtRef.current, Date.now())

      // Play alert sound between 3rd min (180s) and 5th min (300s) to draw user's focus.
      // Timed from the last one, as the interval's ticks drift and would skip or repeat beeps.
      if (state === 'alert') {
        if (Date.now() - lastAlarmAt >= ALARM_EVERY_MS) {
          lastAlarmAt = Date.now()
          try {
            playBreakAlarm(2)
          } catch (err) {
            console.warn('PromptWindow: playBreakAlarm failed:', err)
          }
        }
      } else if (state === 'timeout') {
        if (awayCheckInFlightRef.current || Date.now() < nextAwayCheckAtRef.current) return
        awayCheckInFlightRef.current = true
        const lastSeenAt = lastActivityAtRef.current
        const startAway = async (): Promise<void> => {
          const [session, idleSeconds] = await Promise.all([
            window.api.session.getState(),
            window.api.scheduler.getIdleSeconds()
          ])
          // The prompt was used, answered or closed meanwhile
          if (lastActivityAtRef.current !== lastSeenAt) return
          // A session that is still running or paused records its own time
          if (session?.isActive && !session.isBreak && session.secondsRemaining > 0) {
            clearUnanswered()
            window.api.scheduler.hidePrompt()
            resetPrompt({ keepNote: true })
            return
          }
          // Someone still using the computer is ignoring the prompt, not away; it waits quietly
          const awayStart = getAwayStart(lastSeenAt, Date.now(), idleSeconds)
          if (awayStart === null) {
            nextAwayCheckAtRef.current = Date.now() + AWAY_RECHECK_MS
            return
          }
          clearUnanswered()
          afkBreakStartEpochRef.current = awayStart
          setAfkBreakSeconds(Math.max(0, Math.floor((Date.now() - awayStart) / 1000)))
          setStep('afk')
          window.api.session.quickAction('start-afk-break', String(awayStart))
        }
        startAway()
          .catch((err) => console.error('PromptWindow: failed to start break:', err))
          .finally(() => {
            awayCheckInFlightRef.current = false
          })
      }
    }, 1000)

    return () => {
      clearInterval(interval)
    }
  }, [step, status, resetPrompt, setStep, afkBreakStartEpochRef, setAfkBreakSeconds])

  return { promptAppearedAtRef, promptAnsweredAtRef, noteActivity }
}
