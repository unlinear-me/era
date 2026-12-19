import type React from 'react'
import { useRef, useEffect } from 'react'
import { PromptTaskSelector } from './prompt/PromptTaskSelector'
import { PromptDetailInput } from './prompt/PromptDetailInput'
import { PromptAfkBreak } from './prompt/PromptAfkBreak'
import { PromptHeader } from './prompt/PromptChrome'
import { usePromptNavigation } from './prompt/usePromptNavigation'
import { usePromptData } from './prompt/usePromptData'
import { usePromptActivity } from './prompt/usePromptActivity'
import { usePromptSubmit } from './prompt/usePromptSubmit'
import { isFinishedSession } from './prompt/finishLine'

export function PromptWindow(): React.JSX.Element {
  const detailInputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const data = usePromptData()
  const activity = usePromptActivity({
    step: data.step,
    setStep: data.setStep,
    stepRef: data.stepRef,
    noteRef: data.noteRef,
    status: data.status,
    statusRef: data.statusRef,
    goalsCount: data.goals.length,
    containerRef,
    detailInputRef,
    afkBreakStartEpochRef: data.afkBreakStartEpochRef,
    setAfkBreakSeconds: data.setAfkBreakSeconds,
    loadPromptData: data.loadPromptData,
    resetPrompt: data.resetPrompt
  })

  const submit = usePromptSubmit({
    options: data.options,
    goals: data.goals,
    goalsRef: data.goalsRef,
    status: data.status,
    setStatus: data.setStatus,
    setStep: data.setStep,
    setSelectedIndex: data.setSelectedIndex,
    setValidationError: data.setValidationError,
    reminderStatus: data.reminderStatus,
    selectedGoalIds: data.selectedGoalIds,
    selectedGoalIdsRef: data.selectedGoalIdsRef,
    note: data.note,
    safeSelectedIndexMemo: data.safeSelectedIndexMemo,
    currentOption: data.currentOption,
    inFlightEntryIdRef: data.inFlightEntryIdRef,
    promptAppearedAtRef: activity.promptAppearedAtRef,
    promptAnsweredAtRef: activity.promptAnsweredAtRef,
    detailInputRef,
    resetPrompt: data.resetPrompt,
    noteActivity: activity.noteActivity
  })

  const { safeSelectedIndex } = usePromptNavigation({
    step: data.step,
    setStep: data.setStep,
    options: data.options,
    goalsCount: data.goals.length,
    selectedIndex: data.selectedIndex,
    setSelectedIndex: data.setSelectedIndex,
    isSaving: data.status === 'saving',
    onSelectOption: submit.handleSelectOption,
    onSnooze: submit.handleSnooze,
    onSubmit: submit.handleSubmit,
    onReturnAfk: submit.handleReturnFromAfk,
    selectedGoalIdsCount: data.selectedGoalIds.length,
    onToggleOption: data.handleToggleOption,
    detailInputRef,
    promptAppearedAtRef: activity.promptAppearedAtRef,
    onActivity: activity.noteActivity
  })

  // Ensure active option is scrolled into view in select step
  useEffect(() => {
    if (data.step === 'select' && itemRefs.current[safeSelectedIndex]) {
      itemRefs.current[safeSelectedIndex]?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth'
      })
    }
  }, [safeSelectedIndex, data.step])

  const isSessionFinished = isFinishedSession(data.session)
  const hasInProgress = data.goals.some((g) => g.status === 'in_progress')

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      onClick={() => {
        if (data.step === 'detail') {
          detailInputRef.current?.focus()
        }
      }}
      className="apple-glass rounded-2xl p-4 flex flex-col gap-3.5 shadow-apple-popover border border-border/70 text-foreground outline-none select-none cursor-default"
    >
      <PromptHeader
        tone={
          data.step === 'afk' ? 'break' : isSessionFinished || hasInProgress ? 'focus' : 'check-in'
        }
        label={
          data.step === 'afk'
            ? 'On a break'
            : isSessionFinished
              ? 'Session complete'
              : hasInProgress
                ? 'Focus session'
                : 'Check-in'
        }
        startedAt={data.reminderStatus?.currentBlockStartedAt}
        away={data.step === 'afk'}
      />

      {data.step === 'select' && (
        <PromptTaskSelector
          goals={data.goals}
          safeSelectedIndex={safeSelectedIndex}
          selectedGoalIds={data.selectedGoalIds}
          onToggleGoalId={data.handleToggleGoalId}
          onSubmitMultiple={submit.handleSubmitMultiple}
          itemRefs={itemRefs}
          status={data.status}
          onSelectOption={submit.handleSelectOption}
          onSnooze={submit.handleSnooze}
          snoozeCount={data.reminderStatus?.snoozeCount}
        />
      )}

      {data.step === 'detail' && (
        <PromptDetailInput
          currentOption={data.currentOption}
          note={data.note}
          setNote={(newNote) => {
            activity.noteActivity()
            data.setNote(newNote)
          }}
          validationError={data.validationError}
          setValidationError={data.setValidationError}
          status={data.status}
          detailInputRef={detailInputRef}
          onBack={() => data.setStep('select')}
          onSubmit={submit.handleSubmit}
        />
      )}

      {data.step === 'afk' && (
        <PromptAfkBreak
          afkBreakSeconds={data.afkBreakSeconds}
          onReturn={submit.handleReturnFromAfk}
        />
      )}
    </div>
  )
}
