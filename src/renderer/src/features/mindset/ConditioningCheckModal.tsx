import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  CONDITIONING_CATEGORIES,
  CONDITIONING_CATEGORY_LABELS,
  type ConditioningCategory,
  type ConditioningEntry
} from '@shared/types/conditioning'
import { useDialogA11y } from '@/lib/useDialogA11y'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

export interface ConditioningCheckModalProps {
  isOpen: boolean
  initialGoalLabel?: string
  horizonGoalId?: string
  onClose: () => void
}

/**
 * Capped antidote: helps users notice bodily resistance / dissonance when imagining
 * peak success, label introjected beliefs ("rich people are bad", "business is bad")
 * explicitly as conditioning, and return to the next grounded action.
 */
export function ConditioningCheckModal({
  isOpen,
  initialGoalLabel = '',
  horizonGoalId,
  onClose
}: ConditioningCheckModalProps): React.JSX.Element | null {
  const [goalLabel, setGoalLabel] = useState(initialGoalLabel)
  const [thought, setThought] = useState('')
  const [bodySignal, setBodySignal] = useState('')
  const [category, setCategory] = useState<ConditioningCategory>('money')
  const [nextStep, setNextStep] = useState('')
  const [entries, setEntries] = useState<ConditioningEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justLabeled, setJustLabeled] = useState(false)
  const goalInputRef = useRef<HTMLInputElement>(null)

  const [prevKey, setPrevKey] = useState({ isOpen, initialGoalLabel })
  if (isOpen !== prevKey.isOpen || initialGoalLabel !== prevKey.initialGoalLabel) {
    setPrevKey({ isOpen, initialGoalLabel })
    if (isOpen) {
      setGoalLabel(initialGoalLabel)
      setThought('')
      setBodySignal('')
      setNextStep('')
      setError(null)
      setJustLabeled(false)
      setLoading(true)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    window.api.conditioning
      .list()
      .then((list) => {
        if (!cancelled) setEntries(list)
      })
      .catch(() => {
        if (!cancelled) setEntries([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    requestAnimationFrame(() => goalInputRef.current?.focus())
    return () => {
      cancelled = true
    }
  }, [isOpen])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!goalLabel.trim()) {
      setError('Name the peak goal or situation first.')
      goalInputRef.current?.focus()
      return
    }
    if (!thought.trim()) {
      setError('Write the conditioned belief or hesitation you noticed.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const created = await window.api.conditioning.add({
        goalLabel: goalLabel.trim(),
        thought: thought.trim(),
        bodySignal: bodySignal.trim() || undefined,
        category,
        nextStep: nextStep.trim() || undefined,
        horizonGoalId
      })
      setEntries((prev) => [created, ...prev])
      setThought('')
      setBodySignal('')
      setNextStep('')
      setJustLabeled(true)
    } catch (err) {
      console.error('ConditioningCheckModal: failed to save entry:', err)
      setError('Could not save conditioning label. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string): Promise<void> => {
    try {
      await window.api.conditioning.delete(id)
      setEntries((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      console.error('ConditioningCheckModal: failed to delete entry:', err)
    }
  }

  return (
    <div
      className="fixed inset-0 z-10000 flex items-center justify-center bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="conditioning-modal-title"
        tabIndex={-1}
        className="custom-scrollbar max-h-[86vh] w-140 max-w-[94vw] overflow-y-auto rounded-2xl border border-border/80 bg-popover p-6 shadow-apple-popover text-[13px] space-y-5 focus-visible:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="conditioning-modal-title" className="text-[16px] font-semibold text-foreground">
              Label conditioning
            </h2>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              Imagine already reaching the top of your goal. Notice if your body pulls back or
              creates dissonance — that hesitation is conditioning, not truth.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="conditioning-goal-input"
              className="block text-[11.5px] font-medium uppercase tracking-wider text-muted-foreground"
            >
              Peak goal or scenario
            </label>
            <input
              id="conditioning-goal-input"
              ref={goalInputRef}
              type="text"
              value={goalLabel}
              onChange={(e) => {
                setGoalLabel(e.target.value)
                setJustLabeled(false)
              }}
              placeholder="e.g., Building a hugely profitable business"
              className="w-full rounded-lg border border-border/70 bg-card px-3.5 py-2 text-[13.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
              disabled={saving}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="conditioning-thought-input"
              className="block text-[11.5px] font-medium uppercase tracking-wider text-muted-foreground"
            >
              Conditioning / introjection to label
            </label>
            <input
              id="conditioning-thought-input"
              type="text"
              value={thought}
              onChange={(e) => {
                setThought(e.target.value)
                setJustLabeled(false)
              }}
              placeholder='e.g., "Rich people are bad" or "My friends will reject me"'
              className="w-full rounded-lg border border-border/70 bg-card px-3.5 py-2 text-[13.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
              disabled={saving}
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
            {CONDITIONING_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="radio"
                aria-checked={category === cat}
                onClick={() => setCategory(cat)}
                className={cn(
                  'cursor-pointer rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors',
                  category === cat
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border/70 bg-card text-muted-foreground hover:text-foreground'
                )}
              >
                {CONDITIONING_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={bodySignal}
              onChange={(e) => setBodySignal(e.target.value)}
              placeholder="Body signal (optional, e.g., tight chest)"
              aria-label="Body signal"
              className="w-full rounded-lg border border-border/60 bg-card px-3 py-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none"
              disabled={saving}
            />
            <input
              type="text"
              value={nextStep}
              onChange={(e) => setNextStep(e.target.value)}
              placeholder="Next grounded action (optional)"
              aria-label="Next grounded action"
              className="w-full rounded-lg border border-border/60 bg-card px-3 py-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none"
              disabled={saving}
            />
          </div>

          {error && (
            <p role="alert" className="text-[12px] text-apple-red">
              {error}
            </p>
          )}

          {justLabeled && (
            <div
              role="status"
              className="rounded-lg border border-apple-green/30 bg-apple-green/10 px-3 py-2 text-[12px] text-apple-green"
            >
              Labeled as conditioning — not truth. Return to your next small physical step.
            </div>
          )}

          <div className="flex justify-end pt-1">
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
              <Icon name="tag" size={13} />
              <span>{saving ? 'Saving…' : 'Label as conditioning'}</span>
            </Button>
          </div>
        </form>

        <div className="border-t border-border/60 pt-4 space-y-2.5">
          <h3 className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
            Labeled conditioning ({entries.length})
          </h3>
          {loading ? (
            <p className="text-[12px] text-muted-foreground">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="text-[12px] text-muted-foreground">
              Nothing labeled yet. When fear or hesitation shrinks your ambition, record it here.
            </p>
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-lg border border-border/60 bg-surface/40 px-3 py-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10.5px] font-medium text-foreground">
                          Conditioning · {CONDITIONING_CATEGORY_LABELS[entry.category]}
                        </span>
                        <span className="truncate text-[12px] text-muted-foreground">
                          {entry.goalLabel}
                        </span>
                      </div>
                      <p className="text-[13px] font-medium text-foreground">
                        &ldquo;{entry.thought}&rdquo;
                      </p>
                      {(entry.bodySignal || entry.nextStep) && (
                        <p className="text-[12px] text-muted-foreground">
                          {entry.bodySignal ? `Body: ${entry.bodySignal}` : ''}
                          {entry.bodySignal && entry.nextStep ? ' · ' : ''}
                          {entry.nextStep ? `Next: ${entry.nextStep}` : ''}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(entry.id)}
                      aria-label={`Delete conditioning label "${entry.thought}"`}
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-apple-red/10 hover:text-apple-red"
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
