import type React from 'react'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useDialogA11y } from '../../lib/useDialogA11y'
import { evaluateAmbiguity } from '../../lib/ambiguityClassifier'
import { Icon } from '../ui/icon'
import { Button } from '../ui/button'

export interface AmbiguityModalProps {
  isOpen: boolean
  initialTitle: string
  feedback?: string
  onRefineAndStart: (refinedTitle: string) => Promise<void> | void
  onKeepInPlanned: () => void
  /** The cancel button's label: what happens to the task when the user does not go ahead. */
  keepLabel?: string
}

export function AmbiguityModal({
  isOpen,
  initialTitle,
  feedback: initialFeedback,
  onRefineAndStart,
  onKeepInPlanned,
  keepLabel = 'Keep in Planned'
}: AmbiguityModalProps): React.JSX.Element | null {
  const [refinedTitle, setRefinedTitle] = useState(initialTitle)
  const [errorFeedback, setErrorFeedback] = useState<string | null>(initialFeedback || null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Reset state when modal opens or initialTitle changes
  const [prevKey, setPrevKey] = useState({ isOpen, initialTitle, initialFeedback })
  if (
    isOpen !== prevKey.isOpen ||
    initialTitle !== prevKey.initialTitle ||
    initialFeedback !== prevKey.initialFeedback
  ) {
    setPrevKey({ isOpen, initialTitle, initialFeedback })
    if (isOpen) {
      setRefinedTitle(initialTitle)
      setErrorFeedback(initialFeedback || null)
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus()
          inputRef.current.select()
        }
      })
    }
  }, [isOpen])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose: onKeepInPlanned,
    closeOnEscape: true
  })

  // Live evaluation
  const evaluation = evaluateAmbiguity(refinedTitle)

  const commit = useCallback(
    async (checkVagueness: boolean): Promise<void> => {
      const trimmed = refinedTitle.trim()

      if (!trimmed) {
        setErrorFeedback('Task title cannot be empty.')
        inputRef.current?.focus()
        return
      }

      // The check is advice: "Start anyway" goes ahead with the title as it is
      const evalResult = evaluateAmbiguity(trimmed)
      if (checkVagueness && evalResult.isVague) {
        setErrorFeedback(
          evalResult.feedback ||
            'Still too vague for a focus block. What is the physical next action verifiable in 25–45 minutes?'
        )
        inputRef.current?.focus()
        return
      }

      setErrorFeedback(null)
      setIsSubmitting(true)
      try {
        await onRefineAndStart(trimmed)
      } catch (err) {
        console.error('Failed to commit refined goal:', err)
        setErrorFeedback('Could not start task. Please try again.')
        setIsSubmitting(false)
      }
    },
    [refinedTitle, onRefineAndStart]
  )

  const handleSubmit = useCallback(
    (e?: React.FormEvent): void => {
      e?.preventDefault()
      void commit(true)
    },
    [commit]
  )

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-10000 flex items-center justify-center bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onKeepInPlanned}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ambiguity-modal-title"
        aria-describedby="ambiguity-modal-body"
        tabIndex={-1}
        className="w-115 max-w-[92vw] rounded-2xl border border-border/80 bg-popover p-6 shadow-apple-popover text-[13px] space-y-5 focus-visible:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with icon */}
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500 dark:bg-amber-400/15 dark:text-amber-400">
            <Icon name="alertCircle" size={20} strokeWidth={2.2} />
          </div>
          <div className="space-y-1">
            <h2
              id="ambiguity-modal-title"
              className="font-semibold text-foreground text-[16px] tracking-tight leading-snug"
            >
              Too vague for a focus block
            </h2>
            <p
              id="ambiguity-modal-body"
              className="text-[12.5px] leading-relaxed text-muted-foreground"
            >
              The brain slips into fake victory when a task stays abstract. Ground it in the next
              physical action verifiable in 25–45 minutes — work for victory, not the daydream.
            </p>
          </div>
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="refined-title-input"
              className="text-[11.5px] font-medium uppercase tracking-wider text-muted-foreground/90 block"
            >
              Refine Physical Target
            </label>
            <div className="relative">
              <input
                id="refined-title-input"
                ref={inputRef}
                type="text"
                value={refinedTitle}
                onChange={(e) => {
                  setRefinedTitle(e.target.value)
                  if (errorFeedback) setErrorFeedback(null)
                }}
                placeholder="e.g., Write unit test for Stripe webhook 404 response"
                className="w-full rounded-lg border border-border/70 bg-card px-3.5 py-2.5 text-[13.5px] text-foreground placeholder:text-muted-foreground/60 shadow-xs focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
                autoComplete="off"
                disabled={isSubmitting}
              />
              {!evaluation.isVague && refinedTitle.trim().length > 0 && (
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-apple-green flex items-center gap-1 text-[11px] font-medium pointer-events-none">
                  <Icon name="check" size={14} strokeWidth={2.5} />
                  <span>Concrete</span>
                </div>
              )}
            </div>
          </div>

          {/* Inline Feedback / Warning */}
          {errorFeedback && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-[12px] text-amber-600 dark:text-amber-400 flex items-start gap-2">
              <Icon name="info" size={14} className="shrink-0 mt-0.5" />
              <span>{errorFeedback}</span>
            </div>
          )}

          {/* Helper Examples */}
          <div className="rounded-lg bg-foreground/3 border border-border/40 p-3 text-[11.5px] text-muted-foreground space-y-1">
            <span className="font-semibold text-foreground/80 block">
              Examples of bounded actions:
            </span>
            <ul className="list-disc list-inside space-y-0.5 pl-0.5">
              <li>
                <span className="text-foreground/90">
                  &ldquo;Write unit test for Stripe webhook 404 response&rdquo;
                </span>
              </li>
              <li>
                <span className="text-foreground/90">
                  &ldquo;Read pages 45–60 in chapter 4&rdquo;
                </span>
              </li>
              <li>
                <span className="text-foreground/90">
                  &ldquo;Add null check to userToken in auth.ts&rdquo;
                </span>
              </li>
            </ul>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onKeepInPlanned}
              disabled={isSubmitting}
              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10 disabled:opacity-50"
            >
              {keepLabel}
            </button>
            {/* Once the title reads as concrete, the main button starts it */}
            {evaluation.isVague && (
              <button
                type="button"
                onClick={() => void commit(false)}
                disabled={isSubmitting || !refinedTitle.trim()}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground active:bg-foreground/10 disabled:opacity-50"
              >
                Start anyway
              </button>
            )}
            <Button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[13px] font-medium bg-stage-focus text-white hover:bg-stage-focus-fill dark:bg-apple-green dark:text-background dark:hover:bg-apple-green/90 shadow-xs transition-colors disabled:opacity-50"
            >
              <Icon name="play" size={13} strokeWidth={2.5} />
              <span>{isSubmitting ? 'Starting...' : 'Refine & Start'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
