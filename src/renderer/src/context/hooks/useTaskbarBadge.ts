import { useRef, useCallback, useLayoutEffect } from 'react'
import { type Task } from '@shared/types/task'
import { type SessionTimerPayload } from '@shared/types/session'
import { useFocusSessionStore } from '../focusSessionStore'

export interface TaskbarTimerMetadata {
  startedAt?: string | null
  sessionStartEpoch?: number
  accumulatedPausedMs?: number
  pauseStartEpoch?: number
  sessionNote?: string
  emptyInProgressStartEpoch?: number
  isAfk?: boolean
  afkBreakStartEpoch?: number
  roundingCarrySeconds?: number
}

export interface TaskbarBadgeHookResult {
  broadcastTaskbarTimer: (
    active: boolean,
    paused: boolean,
    isBreakSession: boolean,
    remainingSec: number,
    totalSec: number,
    goal?: Task | null,
    metaOverride?: TaskbarTimerMetadata
  ) => void
  /** Reports the clock without claiming a change to the session. */
  broadcastTick: TaskbarBadgeHookResult['broadcastTaskbarTimer']
}

export function useTaskbarBadge(getMetadata?: () => TaskbarTimerMetadata): TaskbarBadgeHookResult {
  const getMetadataRef = useRef(getMetadata)
  useLayoutEffect(() => {
    getMetadataRef.current = getMetadata
  })

  const broadcastTick = useCallback(
    (
      active: boolean,
      paused: boolean,
      isBreakSession: boolean,
      remainingSec: number,
      totalSec: number,
      goal?: Task | null,
      metaOverride?: TaskbarTimerMetadata
    ) => {
      if (!active) {
        const meta = metaOverride ?? getMetadataRef.current?.()
        const inactivePayload: SessionTimerPayload = {
          isActive: false,
          isPaused: false,
          isBreak: false,
          isOvertime: false,
          secondsRemaining: 0,
          totalSeconds: 0,
          revision: useFocusSessionStore.getState().revision,
          emptyInProgressStartEpoch: meta?.emptyInProgressStartEpoch
        }
        window.api.session.updateTimer(inactivePayload)
        return
      }

      const isOt = !isBreakSession && remainingSec <= 0

      const meta = metaOverride ?? getMetadataRef.current?.()

      const activePayload: SessionTimerPayload = {
        isActive: true,
        isPaused: paused,
        isBreak: isBreakSession,
        isAfk: Boolean(meta?.isAfk),
        isOvertime: isOt,
        goalId: goal?.id,
        goalTitle: goal?.title,
        secondsRemaining: remainingSec,
        totalSeconds: totalSec,
        revision: useFocusSessionStore.getState().revision,
        startedAt:
          meta?.startedAt ||
          (meta?.sessionStartEpoch ? new Date(meta.sessionStartEpoch).toISOString() : undefined),
        accumulatedPausedMs: meta?.accumulatedPausedMs ?? 0,
        pauseStartEpoch: meta?.pauseStartEpoch || undefined,
        sessionNote: meta?.sessionNote || undefined,
        afkBreakStartEpoch: meta?.afkBreakStartEpoch || undefined,
        roundingCarrySeconds: meta?.roundingCarrySeconds || undefined
      }
      window.api.session.updateTimer(activePayload)
    },
    []
  )

  const broadcastTaskbarTimer = useCallback<TaskbarBadgeHookResult['broadcastTaskbarTimer']>(
    (...args) => {
      useFocusSessionStore.setState((s) => ({ revision: s.revision + 1 }))
      broadcastTick(...args)
    },
    [broadcastTick]
  )

  return { broadcastTaskbarTimer, broadcastTick }
}
