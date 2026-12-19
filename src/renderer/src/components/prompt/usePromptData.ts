import type React from 'react'
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import { type ReminderStatus, type SessionTimerPayload } from '@shared/types/session'
import { type SyncTarget } from '@shared/types/sync'
import { localDateStr } from '@shared/date'
import { isScheduledLater } from '../../lib/utils'
import { type PromptOption, type PromptStep } from './types'

export interface UsePromptDataResult {
  goals: Task[]
  goalsRef: React.MutableRefObject<Task[]>
  reminderStatus: ReminderStatus | null
  session: SessionTimerPayload | null
  setSession: React.Dispatch<React.SetStateAction<SessionTimerPayload | null>>
  step: PromptStep
  setStep: React.Dispatch<React.SetStateAction<PromptStep>>
  stepRef: React.MutableRefObject<PromptStep>
  selectedGoalIds: string[]
  selectedGoalIdsRef: React.MutableRefObject<string[]>
  note: string
  setNote: React.Dispatch<React.SetStateAction<string>>
  noteRef: React.MutableRefObject<string>
  validationError: string | null
  setValidationError: React.Dispatch<React.SetStateAction<string | null>>
  status: 'idle' | 'saving' | 'error'
  setStatus: React.Dispatch<React.SetStateAction<'idle' | 'saving' | 'error'>>
  statusRef: React.MutableRefObject<'idle' | 'saving' | 'error'>
  options: PromptOption[]
  selectedIndex: number
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>
  safeSelectedIndexMemo: number
  currentOption: PromptOption | undefined
  inFlightEntryIdRef: React.MutableRefObject<string | null>
  afkBreakStartEpochRef: React.MutableRefObject<number>
  afkBreakSeconds: number
  setAfkBreakSeconds: React.Dispatch<React.SetStateAction<number>>
  loadPromptData: () => Promise<void>
  resetPrompt: (options?: { keepNote?: boolean }) => void
  handleToggleGoalId: (id: string) => void
  handleToggleOption: (index: number) => void
}

export function usePromptData(): UsePromptDataResult {
  const [goals, setGoals] = useState<Task[]>([])
  const [reminderStatus, setReminderStatus] = useState<ReminderStatus | null>(null)
  const [session, setSession] = useState<SessionTimerPayload | null>(null)
  const [step, setStep] = useState<PromptStep>('select')
  // By id: the list can be refreshed while the user is answering. null is the first option.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedGoalIds, setSelectedGoalIds] = useState<string[]>([])
  const selectedGoalIdsRef = useRef<string[]>([])
  const [note, setNote] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle')
  const [afkBreakSeconds, setAfkBreakSeconds] = useState<number>(0)

  const inFlightEntryIdRef = useRef<string | null>(null)
  const goalsRef = useRef<Task[]>(goals)
  const stepRef = useRef<PromptStep>(step)
  const noteRef = useRef<string>(note)
  const statusRef = useRef<'idle' | 'saving' | 'error'>(status)
  const loadRequestIdRef = useRef(0)
  const isMountedRef = useRef(true)
  const afkBreakStartEpochRef = useRef<number>(0)

  // Synchronously update refs after commit so event handlers never see stale state
  useLayoutEffect(() => {
    goalsRef.current = goals
    stepRef.current = step
    noteRef.current = note
    statusRef.current = status
  }, [goals, step, note, status])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const loadPromptData = useCallback(async () => {
    const requestId = ++loadRequestIdRef.current
    try {
      const today = localDateStr(new Date())
      const [dailyGoals, schedulerStatus, sessionState] = await Promise.all([
        window.api.goals.get(today),
        window.api.scheduler.getStatus(),
        window.api.session.getState().catch(() => null)
      ])

      if (!isMountedRef.current || requestId !== loadRequestIdRef.current) return

      const activeGoals = (dailyGoals || [])
        .filter(
          (goal: Task) =>
            goal.status === 'in_progress' ||
            (goal.status === 'planned' && !isScheduledLater(goal, today))
        )
        .sort((a: Task, b: Task) => {
          if (a.status === 'in_progress' && b.status !== 'in_progress') return -1
          if (b.status === 'in_progress' && a.status !== 'in_progress') return 1
          const orderA = typeof a.sortOrder === 'number' ? a.sortOrder : DEFAULT_SORT_ORDER
          const orderB = typeof b.sortOrder === 'number' ? b.sortOrder : DEFAULT_SORT_ORDER
          if (orderA !== orderB) return orderA - orderB
          return (a.createdAt || '').localeCompare(b.createdAt || '')
        })
      setGoals(activeGoals)
      setReminderStatus(schedulerStatus)
      setSession(sessionState ?? null)
    } catch (err) {
      if (requestId === loadRequestIdRef.current) {
        console.error('Failed to load prompt data:', err)
      }
    }
  }, [])

  /**
   * Starts the prompt over. `keepNote` is for resets nobody asked for (the prompt timed out into
   * an away break, or came back from one): a note the user typed is kept for the next answer.
   */
  const resetPrompt = useCallback(
    (options?: { keepNote?: boolean }) => {
      inFlightEntryIdRef.current = null
      setStatus('idle')
      setStep('select')
      setSelectedId(null)
      selectedGoalIdsRef.current = []
      setSelectedGoalIds([])
      if (!options?.keepNote) setNote('')
      setValidationError(null)
      afkBreakStartEpochRef.current = 0
      setAfkBreakSeconds(0)
      loadPromptData()
    },
    [loadPromptData]
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      resetPrompt()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [resetPrompt])

  // Listen for data:updated broadcast to keep prompt window synchronized with dashboard changes
  useEffect(() => {
    const cleanup = window.api.events.onDataUpdated((target?: SyncTarget) => {
      if (target?.syncSettings && !target?.logDates?.length && !target?.goalDates?.length) {
        return
      }
      loadPromptData()
    })
    return () => {
      cleanup?.()
    }
  }, [loadPromptData])

  // Listen for session timer updates to stay in lockstep synchronization with authoritative session and taskbar widget
  useEffect(() => {
    const cleanup = window.api.session.onSessionUpdate((payload) => {
      if (payload) setSession(payload)
      if (payload?.isAfk && payload.afkBreakStartEpoch) {
        afkBreakStartEpochRef.current = payload.afkBreakStartEpoch
        const elapsed = Math.max(0, Math.floor((Date.now() - payload.afkBreakStartEpoch) / 1000))
        setAfkBreakSeconds(elapsed)
      }
    })
    return () => {
      if (typeof cleanup === 'function') cleanup()
    }
  }, [])

  const options = useMemo<PromptOption[]>(() => {
    const list: PromptOption[] = goals.map((goal) => ({
      type: 'goal',
      goal,
      id: goal.id,
      title: goal.title
    }))
    list.push({ type: 'other', id: 'other', title: 'Something Else' })
    list.push({ type: 'break', id: 'break', title: 'Break' })
    return list
  }, [goals])

  const foundIndex = selectedId === null ? 0 : options.findIndex((o) => o.id === selectedId)
  const selectedIndex = Math.max(0, foundIndex)
  const setSelectedIndex = useCallback<React.Dispatch<React.SetStateAction<number>>>(
    (action) => {
      setSelectedId((prev) => {
        const index = Math.max(
          0,
          options.findIndex((o) => o.id === prev)
        )
        const next = typeof action === 'function' ? action(index) : action
        return options[next]?.id ?? null
      })
    },
    [options]
  )

  // The chosen task is gone: ask again instead of answering for another one
  const shouldClearSelection = foundIndex < 0 && status !== 'saving'
  const [prevShouldClear, setPrevShouldClear] = useState(shouldClearSelection)
  if (shouldClearSelection !== prevShouldClear) {
    setPrevShouldClear(shouldClearSelection)
    if (shouldClearSelection) {
      setSelectedId(null)
      setStep((current) => (current === 'detail' ? 'select' : current))
    }
  }

  const handleToggleGoalId = useCallback((id: string) => {
    setSelectedGoalIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      selectedGoalIdsRef.current = next
      return next
    })
  }, [])

  const handleToggleOption = useCallback(
    (index: number) => {
      const opt = options[index]
      if (opt?.type === 'goal') {
        handleToggleGoalId(opt.goal.id)
      }
    },
    [options, handleToggleGoalId]
  )

  const safeSelectedIndexMemo = useMemo(() => {
    if (options.length === 0) return 0
    return Math.min(Math.max(0, selectedIndex), options.length - 1)
  }, [selectedIndex, options.length])

  const currentOption = options[safeSelectedIndexMemo]

  return {
    goals,
    goalsRef,
    reminderStatus,
    session,
    setSession,
    step,
    setStep,
    stepRef,
    selectedGoalIds,
    selectedGoalIdsRef,
    note,
    setNote,
    noteRef,
    validationError,
    setValidationError,
    status,
    setStatus,
    statusRef,
    options,
    selectedIndex,
    setSelectedIndex,
    safeSelectedIndexMemo,
    currentOption,
    inFlightEntryIdRef,
    afkBreakStartEpochRef,
    afkBreakSeconds,
    setAfkBreakSeconds,
    loadPromptData,
    resetPrompt,
    handleToggleGoalId,
    handleToggleOption
  }
}
