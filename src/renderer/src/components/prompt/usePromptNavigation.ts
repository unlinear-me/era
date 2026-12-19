import { useMemo, useCallback, useEffect } from 'react'
import { type PromptOption, type PromptStep } from './types'

export interface UsePromptNavigationProps {
  step: PromptStep
  setStep: (step: PromptStep) => void
  options: PromptOption[]
  goalsCount: number
  selectedIndex: number
  setSelectedIndex: React.Dispatch<React.SetStateAction<number>>
  isSaving: boolean
  onSelectOption: (index: number) => void
  onSnooze: () => void
  onSubmit: () => void
  onReturnAfk?: () => void
  selectedGoalIdsCount?: number
  onToggleOption?: (index: number) => void
  detailInputRef: React.RefObject<HTMLInputElement | null>
  promptAppearedAtRef: React.MutableRefObject<number>
  onActivity: () => void
}

export interface PromptNavigationResult {
  safeSelectedIndex: number
}

export function usePromptNavigation({
  step,
  setStep,
  options,
  goalsCount,
  selectedIndex,
  setSelectedIndex,
  isSaving,
  onSelectOption,
  onSnooze,
  onSubmit,
  onReturnAfk,
  selectedGoalIdsCount,
  onToggleOption,
  detailInputRef,
  promptAppearedAtRef,
  onActivity
}: UsePromptNavigationProps): PromptNavigationResult {
  const safeSelectedIndex = useMemo(() => {
    if (options.length === 0) return 0
    return Math.min(Math.max(0, selectedIndex), options.length - 1)
  }, [selectedIndex, options.length])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent): void => {
      if (isSaving) return

      // 500ms keypress debounce prevents accidental submission if user is actively typing when prompt appears
      if (Date.now() - promptAppearedAtRef.current < 500) {
        return
      }

      if (step !== 'afk') onActivity()

      if (step === 'afk') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onReturnAfk?.()
          return
        }
      }

      if (step === 'select') {
        if (e.key === 'Escape') {
          e.preventDefault()
          onSnooze()
          return
        }

        if (e.key === 'Enter') {
          e.preventDefault()
          if (e.shiftKey) {
            if (onToggleOption && safeSelectedIndex < goalsCount) {
              onToggleOption(safeSelectedIndex)
              if (safeSelectedIndex < goalsCount - 1) {
                setSelectedIndex((prev) => prev + 1)
              }
              return
            }
          }

          if ((selectedGoalIdsCount ?? 0) > 0) {
            onSubmit()
            return
          }
          onSelectOption(safeSelectedIndex)
          return
        }

        if (e.key === ' ') {
          e.preventDefault()
          if (onToggleOption && safeSelectedIndex < goalsCount) {
            onToggleOption(safeSelectedIndex)
            return
          }
          onSelectOption(safeSelectedIndex)
          return
        }

        const isDown = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)
        const isUp = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)

        if (isDown) {
          e.preventDefault()
          setSelectedIndex((prev) => {
            if (options.length === 0) return 0
            if (prev === goalsCount - 1) {
              return goalsCount
            }
            return (prev + 1) % options.length
          })
          return
        }

        if (isUp) {
          e.preventDefault()
          setSelectedIndex((prev) => {
            if (options.length === 0) return 0
            return (prev - 1 + options.length) % options.length
          })
          return
        }

        if (e.key === 'ArrowRight') {
          if (safeSelectedIndex === goalsCount && options.length > goalsCount + 1) {
            e.preventDefault()
            setSelectedIndex(goalsCount + 1)
            return
          }
        }

        if (e.key === 'ArrowLeft') {
          if (safeSelectedIndex === goalsCount + 1) {
            e.preventDefault()
            setSelectedIndex(goalsCount)
            return
          }
        }

        // Quick number shortcut
        // No letter keys: the prompt takes the keyboard while the user may be typing elsewhere
        const num = parseInt(e.key, 10)
        if (!isNaN(num) && num >= 1 && num <= goalsCount) {
          e.preventDefault()
          onSelectOption(num - 1)
          return
        }
      } else if (step === 'detail') {
        if (e.key === 'Escape') {
          e.preventDefault()
          setStep('select')
          return
        }

        if (e.key === 'Enter') {
          e.preventDefault()
          onSubmit()
          return
        }
      }
    },
    [
      isSaving,
      step,
      options.length,
      goalsCount,
      safeSelectedIndex,
      onSnooze,
      onSelectOption,
      setSelectedIndex,
      setStep,
      onSubmit,
      onReturnAfk,
      promptAppearedAtRef,
      onActivity,
      onToggleOption,
      selectedGoalIdsCount
    ]
  )

  // The one place keys are handled, wherever focus sits in the window. Handling them on
  // elements as well ran every key twice: Space ticked a task and unticked it again.
  useEffect(() => {
    const listener = (e: KeyboardEvent): void => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      // Typing in the note belongs to the note; only Enter and Escape act on the prompt
      if (
        step === 'detail' &&
        document.activeElement === detailInputRef.current &&
        e.key !== 'Enter' &&
        e.key !== 'Escape'
      ) {
        return
      }
      handleKeyDown(e)
    }
    window.addEventListener('keydown', listener)
    return () => {
      window.removeEventListener('keydown', listener)
    }
  }, [step, handleKeyDown, detailInputRef])

  return { safeSelectedIndex }
}
