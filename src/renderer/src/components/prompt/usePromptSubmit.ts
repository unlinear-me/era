import type React from 'react'
import { useCallback } from 'react'
import { type Task, DEFAULT_SORT_ORDER } from '@shared/types/task'
import { type ActivityType, type LogEntry } from '@shared/types/log'
import { type ReminderStatus } from '@shared/types/session'
import { localDateStr } from '@shared/date'
import { MIN_BREAK_MS } from '@shared/breaks'
import { logBreak } from '../../lib/breakLog'
import {
  getCheckInStart,
  getFinishedSessionWork,
  getPausedSessionWork,
  getRunningSessionWork,
  roundWorkedMinutes
} from '@shared/sessionWork'
import { calculateFractionalSortOrders } from '../goals/fractionalIndex'
import { type PromptOption, type PromptStep } from './types'

export interface UsePromptSubmitParams {
  options: PromptOption[]
  goals: Task[]
  goalsRef: React.MutableRefObject<Task[]>
  status: 'idle' | 'saving' | 'error'
  setStatus: React.Dispatch<React.SetStateAction<'idle' | 'saving' | 'error'>>
  setStep: React.Dispatch<React.SetStateAction<PromptStep>>
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>
  setValidationError: React.Dispatch<React.SetStateAction<string | null>>
  reminderStatus: ReminderStatus | null
  selectedGoalIds: string[]
  selectedGoalIdsRef: React.MutableRefObject<string[]>
  note: string
  safeSelectedIndexMemo: number
  currentOption: PromptOption | undefined
  inFlightEntryIdRef: React.MutableRefObject<string | null>
  promptAppearedAtRef: React.MutableRefObject<number>
  promptAnsweredAtRef: React.MutableRefObject<number>
  detailInputRef: React.RefObject<HTMLInputElement | null>
  resetPrompt: (options?: { keepNote?: boolean }) => void
  noteActivity: () => void
}

export interface UsePromptSubmitResult {
  submitOption: (optIndex: number, customNote?: string, goalIdsOverride?: string[]) => Promise<void>
  handleSelectOption: (index: number) => void
  handleSubmitMultiple: () => Promise<void>
  handleSubmit: () => Promise<void>
  handleSnooze: () => void
  handleReturnFromAfk: () => void
}

export function usePromptSubmit(params: UsePromptSubmitParams): UsePromptSubmitResult {
  const {
    options,
    goals,
    goalsRef,
    status,
    setStatus,
    setStep,
    setSelectedIndex,
    setValidationError,
    reminderStatus,
    selectedGoalIds,
    selectedGoalIdsRef,
    note,
    safeSelectedIndexMemo,
    currentOption,
    inFlightEntryIdRef,
    promptAppearedAtRef,
    promptAnsweredAtRef,
    detailInputRef,
    resetPrompt,
    noteActivity
  } = params

  const submitOption = useCallback(
    async (
      optIndex: number,
      customNote: string = '',
      goalIdsOverride?: string[]
    ): Promise<void> => {
      if (status === 'saving') return

      const opt = options[optIndex]
      const trimmedNote = customNote.trim()
      const effectiveGoalIds =
        goalIdsOverride && goalIdsOverride.length > 0
          ? goalIdsOverride
          : selectedGoalIdsRef.current.length > 0
            ? selectedGoalIdsRef.current
            : selectedGoalIds

      // For "something else", detail is mandatory
      if (opt?.type === 'other' && !trimmedNote) {
        setValidationError('Please describe what you worked on.')
        detailInputRef.current?.focus()
        return
      }

      const isBreak = opt?.type === 'break'
      const finalActivityType: ActivityType = isBreak ? 'break' : 'productive'

      let text: string
      let goalId: string | undefined
      let goalTitle: string | undefined

      if (opt?.type === 'goal') {
        goalId = opt.goal.id
        goalTitle = opt.goal.title
        text = trimmedNote ? `${opt.goal.title}: ${trimmedNote}` : opt.goal.title
      } else if (opt?.type === 'break') {
        text = 'Break'
      } else {
        text = trimmedNote || 'Other'
      }

      setStatus('saving')

      try {
        if (!inFlightEntryIdRef.current) {
          inFlightEntryIdRef.current = crypto.randomUUID()
        }
        const entryId = inFlightEntryIdRef.current

        const now = Date.now()
        const sessionState = await window.api.session.getState()
        const pausedWork = getPausedSessionWork(sessionState)
        const isPausedMidSession = pausedWork !== null
        const intervalMins = reminderStatus?.intervalMinutes || 45
        const knownStartMs = getCheckInStart(reminderStatus, promptAppearedAtRef.current || now)
        let blockStartMs = knownStartMs ?? now - intervalMins * 60 * 1000
        if (knownStartMs === null && !isPausedMidSession) {
          // The real start is unknown here, so never claim time another entry already covers
          const days = new Set([localDateStr(new Date(blockStartMs)), localDateStr(new Date(now))])
          const latest = promptAppearedAtRef.current || now
          const recent = (await Promise.all([...days].map((d) => window.api.logs.get(d)))).flat()
          for (const log of recent) {
            const end = Date.parse(log.endedAt ?? '')
            if (log.id !== entryId && end > blockStartMs && end <= latest) blockStartMs = end
          }
        }
        let startIso = new Date(blockStartMs).toISOString()
        const endIso = new Date(now).toISOString()

        const promptAppearedAt =
          promptAppearedAtRef.current && promptAppearedAtRef.current > 0
            ? promptAppearedAtRef.current
            : now
        // Time spent answering is not time away
        const answeredAt = promptAnsweredAtRef.current || now
        const promptDelayMs = Math.max(0, answeredAt - promptAppearedAt)
        const isDelayBreak = promptDelayMs > MIN_BREAK_MS

        let workEndIso = isDelayBreak ? new Date(promptAppearedAt).toISOString() : endIso

        let durationMins: number
        let productiveMins: number

        if (isDelayBreak) {
          // Away long enough for the delay to count as a break: task work ends when prompt appeared
          const workMs = Math.max(0, promptAppearedAt - blockStartMs)
          durationMins = Math.max(1, Math.round(workMs / 60000))
          productiveMins = isBreak ? 0 : Math.round(workMs / 60000)
        } else {
          const totalMs = Math.max(0, now - blockStartMs)
          durationMins = Math.max(1, Math.round(totalMs / 60000))
          productiveMins = isBreak ? 0 : Math.round(totalMs / 60000)
        }

        // A timer that ran out knows exactly what was worked, whatever the scheduler's block says
        const finished = getFinishedSessionWork(sessionState, Date.parse(workEndIso))
        // A pause ends the work, and the session records the pause itself
        const running = getRunningSessionWork(sessionState, Date.parse(workEndIso), now)
        const work = pausedWork ?? running ?? finished
        if (work) {
          startIso = new Date(work.startMs).toISOString()
          workEndIso = new Date(work.endMs).toISOString()
          // Makes up for what the session's earlier stretches lost or gained to rounding
          const { minutes } = roundWorkedMinutes(
            work.workMs / 1000,
            sessionState?.roundingCarrySeconds
          )
          durationMins = Math.max(1, minutes)
          productiveMins = isBreak ? 0 : minutes
        }

        // Someone who answers that they were on a break was still on it while the prompt waited:
        // one entry covers both, rather than a second break for the wait
        if (isBreak && !isPausedMidSession && answeredAt > Date.parse(workEndIso)) {
          workEndIso = new Date(answeredAt).toISOString()
          const spanMs = Math.max(0, answeredAt - Date.parse(startIso))
          durationMins = Math.max(1, Math.round(spanMs / 60000))
        }

        const sessionEffectiveDate = localDateStr(new Date(startIso))
        const today = sessionEffectiveDate

        const selectedGoals =
          effectiveGoalIds.length > 1 ? goals.filter((g) => effectiveGoalIds.includes(g.id)) : []

        if (selectedGoals.length > 1) {
          const combinedTitles = selectedGoals.map((g) => g.title).join(' · ')
          const multiText = trimmedNote ? `${combinedTitles}: ${trimmedNote}` : combinedTitles

          const multiEntry: LogEntry = {
            id: entryId,
            timestamp: workEndIso,
            startedAt: startIso,
            endedAt: workEndIso,
            text: multiText,
            goalId: selectedGoals[0].id,
            goalTitle: combinedTitles,
            goalIds: selectedGoals.map((g) => g.id),
            goalTitles: selectedGoals.map((g) => g.title),
            note: trimmedNote || undefined,
            activityType: finalActivityType,
            durationMinutes: durationMins,
            productiveMinutes: productiveMins
          }
          await window.api.logs.append(sessionEffectiveDate, multiEntry, !isPausedMidSession)

          // Planned tasks join the end of the in-progress column in the order picked, as one does
          const planned = selectedGoals.filter((g) => g.status === 'planned')
          const inProgressGoals = goalsRef.current.filter((g) => g.status === 'in_progress')
          const orders = calculateFractionalSortOrders(
            inProgressGoals,
            inProgressGoals.length,
            planned.length
          )
          for (const [i, g] of planned.entries()) {
            try {
              await window.api.goals.update(g.date || sessionEffectiveDate, {
                ...g,
                date: g.date || today,
                status: 'in_progress',
                sortOrder: orders?.[i] ?? g.sortOrder,
                updatedAt: new Date().toISOString()
              })
            } catch (err) {
              console.warn('Failed to promote planned goal to in_progress:', err)
            }
          }
        } else {
          const entry: LogEntry = {
            id: entryId,
            timestamp: workEndIso,
            startedAt: startIso,
            endedAt: workEndIso,
            text,
            goalId,
            goalTitle,
            note: trimmedNote || undefined,
            activityType: finalActivityType,
            durationMinutes: durationMins,
            productiveMinutes: productiveMins
          }
          await window.api.logs.append(sessionEffectiveDate, entry, !isPausedMidSession)
        }

        if (!sessionState?.isActive) {
          // The idle break ended where this entry starts
          window.api.session.quickAction('work-noted', String(Date.parse(startIso)))
        }

        // Away from when the work ended until the user turned to the prompt; answering is not away
        const endWorkMs = Date.parse(workEndIso)
        if (!isPausedMidSession && answeredAt > endWorkMs) {
          await logBreak(endWorkMs, answeredAt)
        }

        if (opt?.type === 'goal') {
          if (opt.goal.status === 'planned') {
            try {
              const inProgressGoals = goalsRef.current.filter((g) => g.status === 'in_progress')
              const orders = calculateFractionalSortOrders(
                inProgressGoals,
                inProgressGoals.length,
                1
              )
              const nextSortOrder = orders && orders.length > 0 ? orders[0] : undefined

              await window.api.goals.update(opt.goal.date || sessionEffectiveDate, {
                ...opt.goal,
                date: opt.goal.date || today,
                status: 'in_progress',
                sortOrder: nextSortOrder !== undefined ? nextSortOrder : opt.goal.sortOrder,
                updatedAt: new Date().toISOString()
              })
            } catch (updateErr) {
              console.warn('Failed to promote planned goal to in_progress:', updateErr)
            }
          } else if (opt.goal.status === 'in_progress' && !isPausedMidSession) {
            try {
              const inProgressGoals = goalsRef.current.filter(
                (g) => g.status === 'in_progress' && !g.deletedAt
              )
              if (inProgressGoals.length > 1 && opt.goal.id !== inProgressGoals[0]?.id) {
                const minSortOrder = Math.min(
                  ...inProgressGoals.map((g) =>
                    typeof g.sortOrder === 'number' ? g.sortOrder : DEFAULT_SORT_ORDER
                  )
                )
                await window.api.goals.update(opt.goal.date || today, {
                  ...opt.goal,
                  sortOrder: minSortOrder - 1000,
                  updatedAt: new Date().toISOString()
                })
              }
            } catch (reorderErr) {
              console.warn('Failed to set picked task as active in-progress task:', reorderErr)
            }
          }
        }

        inFlightEntryIdRef.current = null
        if (isPausedMidSession) {
          window.api.scheduler.hidePrompt()
          // The paused session takes note of the logged time before its task changes
          window.api.session.quickAction('work-noted')
        } else {
          window.api.scheduler.submit()
          // Someone who answers that they were on a break has not started focusing again
          if (sessionState?.isActive && !isBreak) window.api.session.quickAction('restart-session')
        }
        resetPrompt()
      } catch (err) {
        console.error('Failed to save entry:', err)
        setStatus('error')
        setTimeout(() => setStatus('idle'), 2000)
      }
    },
    [
      options,
      goals,
      goalsRef,
      status,
      setStatus,
      setValidationError,
      resetPrompt,
      reminderStatus,
      selectedGoalIds,
      selectedGoalIdsRef,
      inFlightEntryIdRef,
      promptAppearedAtRef,
      promptAnsweredAtRef,
      detailInputRef
    ]
  )

  const handleSelectOption = useCallback(
    (index: number) => {
      noteActivity()
      setSelectedIndex(index)
      const opt = options[index]
      if (opt?.type === 'break') {
        submitOption(index, '')
        return
      }
      setStep('detail')
    },
    [options, submitOption, noteActivity, setSelectedIndex, setStep]
  )

  const handleSnooze = useCallback((): void => {
    window.api.scheduler.snooze(5)
    window.api.session.quickAction('snooze')
    resetPrompt()
  }, [resetPrompt])

  // Return from AFK break: the session records the break and starts again
  const handleReturnFromAfk = useCallback((): void => {
    window.api.session.quickAction('restart-session')
    window.api.scheduler.hidePrompt()
    resetPrompt({ keepNote: true })
  }, [resetPrompt])

  const handleSubmitMultiple = useCallback(async (): Promise<void> => {
    const currentGoalIds =
      selectedGoalIdsRef.current.length > 0 ? selectedGoalIdsRef.current : selectedGoalIds
    if (currentGoalIds.length <= 1) return
    const firstIndex = options.findIndex(
      (o) => o.type === 'goal' && currentGoalIds.includes(o.goal.id)
    )
    await submitOption(firstIndex >= 0 ? firstIndex : 0, note, currentGoalIds)
  }, [selectedGoalIds, selectedGoalIdsRef, options, submitOption, note])

  const handleSubmit = useCallback(async (): Promise<void> => {
    const currentGoalIds =
      selectedGoalIdsRef.current.length > 0 ? selectedGoalIdsRef.current : selectedGoalIds
    if (currentGoalIds.length > 1) {
      await handleSubmitMultiple()
      return
    }
    if (currentGoalIds.length === 1) {
      const idx = options.findIndex((o) => o.type === 'goal' && currentGoalIds.includes(o.goal.id))
      const targetIdx = idx >= 0 ? idx : safeSelectedIndexMemo
      await submitOption(targetIdx, note, currentGoalIds)
      return
    }
    if (currentOption?.type === 'other' && !note.trim()) {
      setValidationError('Please describe what you worked on.')
      detailInputRef.current?.focus()
      return
    }
    setValidationError(null)
    await submitOption(safeSelectedIndexMemo, note)
  }, [
    selectedGoalIds,
    selectedGoalIdsRef,
    options,
    handleSubmitMultiple,
    currentOption,
    submitOption,
    safeSelectedIndexMemo,
    note,
    setValidationError,
    detailInputRef
  ])

  return {
    submitOption,
    handleSelectOption,
    handleSubmitMultiple,
    handleSubmit,
    handleSnooze,
    handleReturnFromAfk
  }
}
