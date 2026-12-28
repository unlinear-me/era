import { useCallback, useEffect, useState } from 'react'
import { currentPeriodKey, shiftPeriodKey } from '@shared/horizonPeriod'
import type {
  Horizon,
  HorizonGoal,
  HorizonGoalStatus,
  HorizonGoalWithRollup
} from '@shared/types/horizonGoal'
import { useToast } from '@/lib/useToast'
import type { HorizonGoalFormValues } from '../types'

export interface UseHorizonGoalsResult {
  horizon: Horizon
  periodKey: string
  goals: HorizonGoalWithRollup[]
  previousIncomplete: HorizonGoalWithRollup[]
  allGoals: HorizonGoal[]
  deletedGoals: HorizonGoal[]
  loading: boolean
  selectHorizon: (next: Horizon) => void
  shiftPeriod: (delta: number) => void
  jumpToCurrent: () => void
  navigateTo: (nextHorizon: Horizon, nextPeriodKey: string) => void
  addGoal: (values: HorizonGoalFormValues) => Promise<void>
  updateGoal: (goal: HorizonGoal) => Promise<void>
  toggleComplete: (goal: HorizonGoal) => Promise<void>
  carryGoal: (goalId: string) => Promise<void>
  carryAllPrevious: () => Promise<void>
  softDeleteGoal: (goalId: string) => Promise<void>
  restoreGoal: (goalId: string) => Promise<void>
  hardDeleteGoal: (goalId: string) => Promise<void>
  refresh: () => Promise<void>
}

export function useHorizonGoals(): UseHorizonGoalsResult {
  const toast = useToast()
  const [horizon, setHorizon] = useState<Horizon>('week')
  const [periodByHorizon, setPeriodByHorizon] = useState<Record<Horizon, string>>(() => ({
    life: 'life',
    thirty_years: currentPeriodKey('thirty_years'),
    decade: currentPeriodKey('decade'),
    year: currentPeriodKey('year'),
    half_year: currentPeriodKey('half_year'),
    quarter: currentPeriodKey('quarter'),
    month: currentPeriodKey('month'),
    week: currentPeriodKey('week')
  }))
  const [goals, setGoals] = useState<HorizonGoalWithRollup[]>([])
  const [previousIncomplete, setPreviousIncomplete] = useState<HorizonGoalWithRollup[]>([])
  const [allGoals, setAllGoals] = useState<HorizonGoal[]>([])
  const [deletedGoals, setDeletedGoals] = useState<HorizonGoal[]>([])
  const [loading, setLoading] = useState(true)

  const periodKey = periodByHorizon[horizon]

  const refresh = useCallback(async () => {
    try {
      const prevKey = horizon === 'life' ? null : shiftPeriodKey(horizon, periodKey, -1)
      const [scoped, all, deleted, prev] = await Promise.all([
        window.api.horizonGoals.get(horizon, periodKey),
        window.api.horizonGoals.getAll(),
        window.api.horizonGoals.getDeleted(),
        prevKey ? window.api.horizonGoals.get(horizon, prevKey) : Promise.resolve([])
      ])
      setGoals(scoped)
      setAllGoals(all)
      setDeletedGoals(deleted)
      setPreviousIncomplete(prev.filter((g) => g.status !== 'done'))
    } catch (err) {
      console.error('Failed to load horizon goals:', err)
    } finally {
      setLoading(false)
    }
  }, [horizon, periodKey])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refresh()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  useEffect(() => {
    const unsub = window.api.events.onDataUpdated(() => {
      void refresh()
    })
    return () => {
      unsub?.()
    }
  }, [refresh])

  const selectHorizon = useCallback((next: Horizon) => {
    setHorizon(next)
  }, [])

  const shiftPeriod = useCallback(
    (delta: number) => {
      if (horizon === 'life') return
      setPeriodByHorizon((prev) => ({
        ...prev,
        [horizon]: shiftPeriodKey(horizon, prev[horizon], delta)
      }))
    },
    [horizon]
  )

  const jumpToCurrent = useCallback(() => {
    setPeriodByHorizon((prev) => ({
      ...prev,
      [horizon]: currentPeriodKey(horizon)
    }))
  }, [horizon])

  const navigateTo = useCallback((nextHorizon: Horizon, nextPeriodKey: string) => {
    setHorizon(nextHorizon)
    setPeriodByHorizon((prev) => ({
      ...prev,
      [nextHorizon]: nextPeriodKey
    }))
  }, [])

  const addGoal = useCallback(
    async (values: HorizonGoalFormValues) => {
      await window.api.horizonGoals.add({
        horizon,
        periodKey,
        title: values.title,
        note: values.note,
        status: values.status,
        parentGoalId: values.parentGoalId,
        groupTag: values.groupTag,
        groupColor: values.groupColor
      })
      toast.success('Goal added')
      await refresh()
    },
    [horizon, periodKey, refresh, toast]
  )

  const updateGoal = useCallback(
    async (goal: HorizonGoal) => {
      await window.api.horizonGoals.update(goal)
      await refresh()
    },
    [refresh]
  )

  const toggleComplete = useCallback(
    async (goal: HorizonGoal) => {
      if (goal.status === 'done') {
        await window.api.horizonGoals.reopen(goal.id, 'in_progress')
      } else {
        const nextStatus: HorizonGoalStatus = 'done'
        await window.api.horizonGoals.update({ ...goal, status: nextStatus })
      }
      await refresh()
    },
    [refresh]
  )

  const carryGoal = useCallback(
    async (goalId: string) => {
      if (horizon === 'life') return
      await window.api.horizonGoals.carry(goalId, periodKey)
      toast.success('Carried forward')
      await refresh()
    },
    [horizon, periodKey, refresh, toast]
  )

  const carryAllPrevious = useCallback(async () => {
    if (horizon === 'life' || previousIncomplete.length === 0) return
    await Promise.all(previousIncomplete.map((g) => window.api.horizonGoals.carry(g.id, periodKey)))
    toast.success(`Carried ${previousIncomplete.length} goals forward`)
    await refresh()
  }, [horizon, periodKey, previousIncomplete, refresh, toast])

  const softDeleteGoal = useCallback(
    async (goalId: string) => {
      await window.api.horizonGoals.delete(goalId)
      toast.info('Moved to trash')
      await refresh()
    },
    [refresh, toast]
  )

  const restoreGoal = useCallback(
    async (goalId: string) => {
      await window.api.horizonGoals.restore(goalId)
      toast.success('Goal restored')
      await refresh()
    },
    [refresh, toast]
  )

  const hardDeleteGoal = useCallback(
    async (goalId: string) => {
      await window.api.horizonGoals.hardDelete(goalId)
      toast.info('Deleted permanently')
      await refresh()
    },
    [refresh, toast]
  )

  return {
    horizon,
    periodKey,
    goals,
    previousIncomplete,
    allGoals,
    deletedGoals,
    loading,
    selectHorizon,
    shiftPeriod,
    jumpToCurrent,
    navigateTo,
    addGoal,
    updateGoal,
    toggleComplete,
    carryGoal,
    carryAllPrevious,
    softDeleteGoal,
    restoreGoal,
    hardDeleteGoal,
    refresh
  }
}
