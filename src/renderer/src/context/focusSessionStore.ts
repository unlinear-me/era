import { create } from 'zustand'
import { type Task } from '@shared/types/task'
import { type SessionTimerPayload, MAX_SESSION_WORK_MS } from '@shared/types/session'

interface FocusSessionLifecycleState {
  isHydrated: boolean
  activeGoal: Task | null
  isActive: boolean
  isPaused: boolean
  isBreak: boolean
  isAfk: boolean
  isOvertime: boolean
  startedAt: string | null
  sessionNote: string
  snoozeCount: number
  /** Counts changes made here, so an update sent before the last one is recognised. */
  revision: number
}

interface FocusSessionTimerState {
  totalSeconds: number
  secondsRemaining: number
  secondsElapsed: number
}

interface FocusSessionTimingMeta {
  sessionStartEpoch: number
  pauseStartEpoch: number
  accumulatedPausedMs: number
  targetSeconds: number
  emptyInProgressStartEpoch: number
  afkBreakStartEpoch: number
  /** What rounding the session's logged stretches left over; see SessionTimerPayload. */
  roundingCarrySeconds: number
}

interface FocusSessionStoreState
  extends FocusSessionLifecycleState, FocusSessionTimerState, FocusSessionTimingMeta {
  // Atomic setters
  setTimer: (remaining: number, elapsed: number, total: number) => void
  setIsOvertime: (isOvertime: boolean) => void
  resetSession: (defaultTotalSeconds?: number) => void
}

const INITIAL_STATE = {
  isHydrated: !window.api?.session?.getState,
  activeGoal: null as Task | null,
  isActive: false,
  isPaused: false,
  isBreak: false,
  isAfk: false,
  isOvertime: false,
  startedAt: null as string | null,
  sessionNote: '',
  snoozeCount: 0,
  revision: 0,
  totalSeconds: 45 * 60,
  secondsRemaining: 45 * 60,
  secondsElapsed: 0,
  sessionStartEpoch: 0,
  pauseStartEpoch: 0,
  accumulatedPausedMs: 0,
  targetSeconds: 45 * 60,
  emptyInProgressStartEpoch: 0,
  afkBreakStartEpoch: 0,
  roundingCarrySeconds: 0
}

export const useFocusSessionStore = create<FocusSessionStoreState>((set) => ({
  ...INITIAL_STATE,

  setTimer: (remaining, elapsed, total) =>
    set({
      secondsRemaining: remaining,
      secondsElapsed: elapsed,
      totalSeconds: total
    }),

  setIsOvertime: (isOvertime) => set({ isOvertime }),

  resetSession: (defaultTotalSeconds?: number) =>
    set((state) => ({
      ...INITIAL_STATE,
      isHydrated: true,
      revision: state.revision,
      totalSeconds: defaultTotalSeconds ?? state.totalSeconds,
      targetSeconds: defaultTotalSeconds ?? state.targetSeconds,
      secondsRemaining: 0,
      secondsElapsed: 0
    }))
}))

/** A ref-like view of one store field, for code that must read the latest value. */
export function sessionRef<K extends keyof typeof INITIAL_STATE>(
  key: K
): { current: FocusSessionStoreState[K] } {
  return {
    get current() {
      return useFocusSessionStore.getState()[key]
    },
    set current(value) {
      useFocusSessionStore.setState({ [key]: value })
    }
  }
}

export interface SessionHydrationOptions {
  availableGoals?: Task[]
  defaultIntervalMinutes?: number
  pendingRestoredGoalRef?: { current: { id?: string; title?: string } | null }
}

/**
 * Consolidates session hydration logic from authoritative Electron main payloads.
 * Synchronizes store state while ensuring
 * isAfk, overtime, pause, and timing metadata remain consistent.
 */
export function applyAuthoritativeSession(
  payload: Partial<SessionTimerPayload> | null | undefined,
  options?: SessionHydrationOptions
): boolean {
  const { revision } = useFocusSessionStore.getState()
  // Sent before the main process knew about the latest change made here
  if (payload && (payload.revision ?? 0) < revision) return false
  useFocusSessionStore.setState({ revision: payload?.revision ?? revision })

  if (!payload || !payload.isActive) {
    // A running idle break is not part of the session that ended
    const { emptyInProgressStartEpoch } = useFocusSessionStore.getState()
    useFocusSessionStore
      .getState()
      .resetSession(options?.defaultIntervalMinutes && options.defaultIntervalMinutes * 60)
    useFocusSessionStore.setState({
      emptyInProgressStartEpoch: payload?.emptyInProgressStartEpoch || emptyInProgressStartEpoch
    })
    return false
  }

  // A paused session keeps its logged time however old it is. A running one may have started long
  // ago, as time asleep counts as a pause; only a claim of more work than a session can hold is broken.
  if (payload.startedAt && !payload.isPaused) {
    const startMs = new Date(payload.startedAt).getTime()
    const workedMs = Date.now() - startMs - Math.max(0, payload.accumulatedPausedMs ?? 0)
    if (isNaN(startMs) || workedMs > MAX_SESSION_WORK_MS) {
      // Ended in the main process too, or it would keep counting it and hold back check-ins
      const ended = useFocusSessionStore.getState().revision + 1
      const { emptyInProgressStartEpoch } = useFocusSessionStore.getState()
      useFocusSessionStore
        .getState()
        .resetSession(options?.defaultIntervalMinutes && options.defaultIntervalMinutes * 60)
      useFocusSessionStore.setState({ revision: ended, emptyInProgressStartEpoch })
      window.api.session.updateTimer({
        isActive: false,
        isPaused: false,
        isBreak: false,
        isOvertime: false,
        secondsRemaining: 0,
        totalSeconds: 0,
        revision: ended,
        emptyInProgressStartEpoch: emptyInProgressStartEpoch || undefined
      })
      return false
    }
  }

  const currentStore = useFocusSessionStore.getState()
  const defaultSec = (options?.defaultIntervalMinutes || 45) * 60
  const totalSec =
    typeof payload.totalSeconds === 'number' && payload.totalSeconds > 0
      ? payload.totalSeconds
      : currentStore.totalSeconds || defaultSec
  const remainingSec =
    typeof payload.secondsRemaining === 'number' ? payload.secondsRemaining : totalSec
  const elapsed = Math.max(0, totalSec - remainingSec)
  const now = Date.now()

  const originalStartMs = payload.startedAt ? new Date(payload.startedAt).getTime() : NaN
  const accumulatedPause =
    typeof payload.accumulatedPausedMs === 'number' && Number.isFinite(payload.accumulatedPausedMs)
      ? Math.max(0, payload.accumulatedPausedMs)
      : 0

  const sessionStartEpoch =
    !isNaN(originalStartMs) && originalStartMs > 0
      ? originalStartMs
      : currentStore.sessionStartEpoch || now - elapsed * 1000 - accumulatedPause

  let pauseStart = 0
  if (payload.isPaused) {
    if (
      typeof payload.pauseStartEpoch === 'number' &&
      Number.isFinite(payload.pauseStartEpoch) &&
      payload.pauseStartEpoch > 0
    ) {
      pauseStart = payload.pauseStartEpoch
    } else {
      pauseStart = now
    }
  }

  const isOvertime =
    typeof payload.isOvertime === 'boolean'
      ? payload.isOvertime
      : !payload.isBreak && remainingSec <= 0

  const resolvedStart =
    payload.startedAt || currentStore.startedAt || new Date(sessionStartEpoch).toISOString()
  const resolvedSessionNote =
    payload.sessionNote !== undefined ? payload.sessionNote : currentStore.sessionNote || ''

  let goalToSet: Task | null = null
  if (payload.goalId || payload.goalTitle) {
    const availableGoals = options?.availableGoals
    const found = availableGoals?.find((g) =>
      payload.goalId ? g.id === payload.goalId : g.title === payload.goalTitle
    )
    if (found) {
      goalToSet = found
    } else if (
      currentStore.activeGoal &&
      (currentStore.activeGoal.id === payload.goalId ||
        currentStore.activeGoal.title === payload.goalTitle)
    ) {
      goalToSet = currentStore.activeGoal
    } else {
      goalToSet = null
      if (options?.pendingRestoredGoalRef) {
        options.pendingRestoredGoalRef.current = {
          id: payload.goalId,
          title: payload.goalTitle
        }
      }
    }
  } else if (payload.isBreak) {
    goalToSet = null
  }

  const isAfk = Boolean(payload.isAfk)
  const afkBreakStartEpoch = payload.afkBreakStartEpoch || 0
  const roundingCarrySeconds = payload.roundingCarrySeconds || 0

  const isRunningSameSession =
    currentStore.isActive &&
    !payload.isPaused &&
    !currentStore.isPaused &&
    payload.goalId === currentStore.activeGoal?.id
  const isSubsecondDrift =
    isRunningSameSession && Math.abs(currentStore.secondsRemaining - remainingSec) <= 1

  if (isSubsecondDrift) {
    // The seconds shown are left alone, so they do not flicker
    useFocusSessionStore.setState({
      sessionStartEpoch,
      afkBreakStartEpoch,
      roundingCarrySeconds,
      accumulatedPausedMs: accumulatedPause,
      totalSeconds: totalSec,
      targetSeconds: totalSec,
      startedAt: resolvedStart,
      emptyInProgressStartEpoch: 0
    })
  } else {
    useFocusSessionStore.setState({
      isHydrated: true,
      isActive: true,
      isPaused: Boolean(payload.isPaused),
      isBreak: Boolean(payload.isBreak),
      isAfk,
      isOvertime,
      totalSeconds: totalSec,
      secondsRemaining: remainingSec,
      secondsElapsed: elapsed,
      sessionStartEpoch,
      afkBreakStartEpoch,
      roundingCarrySeconds,
      pauseStartEpoch: pauseStart,
      accumulatedPausedMs: accumulatedPause,
      targetSeconds: totalSec,
      startedAt: resolvedStart,
      sessionNote: resolvedSessionNote,
      activeGoal: goalToSet,
      emptyInProgressStartEpoch: 0
    })
  }

  return true
}

// Atomic selector hooks for maximum rendering efficiency
export const useSessionIsActive = (): boolean => useFocusSessionStore((s) => s.isActive)
export const useSessionIsPaused = (): boolean => useFocusSessionStore((s) => s.isPaused)
export const useSessionIsAfk = (): boolean => useFocusSessionStore((s) => s.isAfk)
export const useSessionActiveGoal = (): Task | null => useFocusSessionStore((s) => s.activeGoal)
