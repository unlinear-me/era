import { useMemo, useState } from 'react'
import type React from 'react'
import type { Horizon, HorizonGoal, HorizonGoalStatus } from '@shared/types/horizonGoal'
import { Button } from '@/components/ui/button'
import { getParentOptions } from '../lib/horizonTree'
import type { HorizonGoalFormValues } from '../types'

export interface HorizonGoalFormProps {
  horizon: Horizon
  periodKey: string
  allGoals: HorizonGoal[]
  initialGoal?: HorizonGoal
  submitLabel?: string
  onSubmit: (values: HorizonGoalFormValues) => Promise<void>
  onCancel: () => void
}

export function HorizonGoalForm({
  horizon,
  periodKey,
  allGoals,
  initialGoal,
  submitLabel = 'Add goal',
  onSubmit,
  onCancel
}: HorizonGoalFormProps): React.JSX.Element {
  const [title, setTitle] = useState(initialGoal?.title ?? '')
  const [note, setNote] = useState(initialGoal?.note ?? '')
  const [status, setStatus] = useState<HorizonGoalStatus>(initialGoal?.status ?? 'planned')
  const [parentGoalId, setParentGoalId] = useState<string>(initialGoal?.parentGoalId ?? '')
  const [saving, setSaving] = useState(false)

  const parentOptions = useMemo(
    () => getParentOptions(allGoals, horizon, periodKey),
    [allGoals, horizon, periodKey]
  )

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean || saving) return
    setSaving(true)
    try {
      await onSubmit({
        title: clean,
        note: note.trim() || undefined,
        status,
        parentGoalId: parentGoalId || undefined,
        groupTag: initialGoal?.groupTag,
        groupColor: initialGoal?.groupColor
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-3 rounded-xl border border-border/80 bg-surface/80 p-4"
    >
      <div className="space-y-2">
        <input
          type="text"
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What outcome matters most?"
          aria-label="Goal title"
          className="w-full rounded-lg border border-border/80 bg-background px-3 py-2 text-[14px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary/40"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              onCancel()
            }
          }}
        />
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Notes or definition of done (optional)"
          aria-label="Goal note"
          rows={2}
          className="w-full resize-none rounded-lg border border-border/60 bg-background px-3 py-1.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary/40"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as HorizonGoalStatus)}
          aria-label="Goal status"
          className="h-8 rounded-lg border border-border/70 bg-background px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
        >
          <option value="planned">Planned</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
        </select>

        {horizon !== 'life' && (
          <select
            value={parentGoalId}
            onChange={(e) => setParentGoalId(e.target.value)}
            aria-label="Parent goal"
            className="h-8 max-w-xs rounded-lg border border-border/70 bg-background px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
          >
            <option value="">No parent goal</option>
            {parentOptions.map((opt) => (
              <option key={opt.goal.id} value={opt.goal.id}>
                {opt.isContainingPeriod ? '★ ' : ''}
                {opt.horizonLabel} · {opt.periodLabel}: {opt.goal.title}
              </option>
            ))}
          </select>
        )}

        <div className="ml-auto flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!title.trim() || saving}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  )
}
