import type React from 'react'
import { useState, useRef, useEffect } from 'react'
import { HORIZON_LABELS, type Horizon, type HorizonGoal } from '@shared/types/horizonGoal'
import { currentPeriodKey, formatPeriodLabel } from '@shared/horizonPeriod'
import { localDateStr } from '@shared/date'
import { useDialogA11y } from '@/lib/useDialogA11y'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { cn } from '@/lib/utils'
import { HORIZON_DISPLAY_ORDER } from '../types'

export interface BreakDownGoalModalProps {
  goal: HorizonGoal | null
  onClose: () => void
  onCreatedHorizonChild: (child: HorizonGoal) => void
  onCreatedTodayTask?: (title: string, startNow: boolean) => void
}

function getNextLowerHorizon(horizon: Horizon): Horizon | null {
  const idx = HORIZON_DISPLAY_ORDER.indexOf(horizon)
  if (idx === -1 || idx >= HORIZON_DISPLAY_ORDER.length - 1) return null
  return HORIZON_DISPLAY_ORDER[idx + 1]
}

/**
 * Dreamer antidote: grounds any larger horizon goal in the next smaller horizon step,
 * or directly into a concrete Today task (+ optional 3-tier fallbacks & immediate focus block).
 */
export function BreakDownGoalModal({
  goal,
  onClose,
  onCreatedHorizonChild,
  onCreatedTodayTask
}: BreakDownGoalModalProps): React.JSX.Element | null {
  const isOpen = Boolean(goal)
  const lowerHorizon = goal ? getNextLowerHorizon(goal.horizon) : null

  const [mode, setMode] = useState<'horizon' | 'today'>(lowerHorizon ? 'horizon' : 'today')
  const [title, setTitle] = useState('')
  const [badVersion, setBadVersion] = useState('')
  const [worstVersion, setWorstVersion] = useState('')
  const [startNow, setStartNow] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const [prevGoalId, setPrevGoalId] = useState<string | null>(null)
  if ((goal?.id ?? null) !== prevGoalId) {
    setPrevGoalId(goal?.id ?? null)
    const nextLower = goal ? getNextLowerHorizon(goal.horizon) : null
    setMode(nextLower ? 'horizon' : 'today')
    setTitle('')
    setBadVersion('')
    setWorstVersion('')
    setStartNow(false)
    setError(null)
    setIsSaving(false)
  }

  useEffect(() => {
    if (isOpen) {
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [isOpen])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: true
  })

  if (!goal) return null

  const targetPeriodKey = lowerHorizon ? currentPeriodKey(lowerHorizon) : ''

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Enter the next concrete step.')
      inputRef.current?.focus()
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      if (mode === 'horizon' && lowerHorizon) {
        const child = await window.api.horizonGoals.add({
          horizon: lowerHorizon,
          periodKey: targetPeriodKey,
          title: trimmed,
          parentGoalId: goal.id,
          status: 'planned',
          groupTag: goal.groupTag,
          groupColor: goal.groupColor
        })
        onCreatedHorizonChild(child)
        onClose()
      } else {
        const today = localDateStr(new Date())
        await window.api.goals.add({
          date: today,
          title: trimmed,
          status: startNow ? 'in_progress' : 'planned',
          horizonGoalId: goal.id,
          groupTag: goal.groupTag,
          groupColor: goal.groupColor,
          badVersion: badVersion.trim() || undefined,
          worstVersion: worstVersion.trim() || undefined
        })
        onCreatedTodayTask?.(trimmed, startNow)
        onClose()
      }
    } catch (err) {
      console.error('BreakDownGoalModal: failed to create step:', err)
      setError('Could not save that step. Try again.')
      setIsSaving(false)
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
        aria-labelledby="breakdown-modal-title"
        tabIndex={-1}
        className="w-120 max-w-[92vw] rounded-2xl border border-border/80 bg-popover p-6 shadow-apple-popover text-[13px] space-y-4 focus-visible:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1">
          <h2 id="breakdown-modal-title" className="text-[16px] font-semibold text-foreground">
            Break down goal
          </h2>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            Ground <span className="font-medium text-foreground">&ldquo;{goal.title}&rdquo;</span>{' '}
            in the next real step. Work for victory instead of imagining the finish line.
          </p>
        </div>

        {lowerHorizon && (
          <div className="inline-flex rounded-lg bg-secondary p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setMode('horizon')}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1.5 font-medium transition-colors',
                mode === 'horizon'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Next rung: {HORIZON_LABELS[lowerHorizon]}
            </button>
            <button
              type="button"
              onClick={() => setMode('today')}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1.5 font-medium transition-colors',
                mode === 'today'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Jump to Today / 1 Hour
            </button>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="breakdown-title-input"
              className="block text-[11.5px] font-medium uppercase tracking-wider text-muted-foreground"
            >
              {mode === 'horizon' && lowerHorizon
                ? `${HORIZON_LABELS[lowerHorizon]} goal (${formatPeriodLabel(lowerHorizon, targetPeriodKey)})`
                : 'Next physical action for Today (Ideal version)'}
            </label>
            <input
              id="breakdown-title-input"
              ref={inputRef}
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (error) setError(null)
              }}
              placeholder={
                mode === 'horizon'
                  ? 'Concrete milestone for the next rung'
                  : 'e.g., Draft outline for landing page hero section'
              }
              className="w-full rounded-lg border border-border/70 bg-card px-3.5 py-2 text-[13.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
              disabled={isSaving}
            />
          </div>

          {mode === 'today' && (
            <div className="space-y-2.5 rounded-lg border border-border/50 bg-surface/40 p-3">
              <div className="text-[11.5px] font-medium text-muted-foreground">
                Optional All-or-Nothing fallbacks
              </div>
              <input
                type="text"
                value={badVersion}
                onChange={(e) => setBadVersion(e.target.value)}
                placeholder="Bad day version (e.g., 10 min draft)"
                aria-label="Bad day version"
                className="w-full rounded-md border border-border/60 bg-card px-3 py-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none"
                disabled={isSaving}
              />
              <input
                type="text"
                value={worstVersion}
                onChange={(e) => setWorstVersion(e.target.value)}
                placeholder="Worst day version (e.g., open file and write 1 line)"
                aria-label="Worst day version"
                className="w-full rounded-md border border-border/60 bg-card px-3 py-1.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none"
                disabled={isSaving}
              />
              <label className="flex cursor-pointer items-center gap-2 pt-1 text-[12.5px] text-foreground">
                <input
                  type="checkbox"
                  checked={startNow}
                  onChange={(e) => setStartNow(e.target.checked)}
                  className="h-3.5 w-3.5 accent-apple-green"
                />
                Move straight to In Progress (start the next hour)
              </label>
            </div>
          )}

          {error && (
            <p role="alert" className="text-[12px] text-apple-red">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isSaving} className="gap-1.5">
              <Icon name={mode === 'today' && startNow ? 'play' : 'plus'} size={13} />
              <span>
                {isSaving
                  ? 'Saving…'
                  : mode === 'horizon' && lowerHorizon
                    ? `Add to ${HORIZON_LABELS[lowerHorizon]}`
                    : startNow
                      ? 'Add & Start'
                      : 'Add to Today'}
              </span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
