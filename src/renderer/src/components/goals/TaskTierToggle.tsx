import type React from 'react'
import { TASK_TIER_LABELS, type Task, type TaskTier, hasTaskFallbacks } from '@shared/types/task'
import { cn } from '@/lib/utils'

export interface TaskTierToggleProps {
  task: Pick<Task, 'title' | 'badVersion' | 'worstVersion' | 'activeTier' | 'status'>
  onChangeTier?: (tier: TaskTier) => void
  onStage?: boolean
  size?: 'xs' | 'sm'
  className?: string
}

const SHORT_LABELS: Record<TaskTier, string> = {
  ideal: 'Ideal',
  bad: 'Bad',
  worst: 'Worst'
}

/**
 * Compact 3-version switcher for All-or-Nothing resilience (Ideal / Bad day / Worst day).
 * Only renders when the task defines at least one fallback version.
 */
export function TaskTierToggle({
  task,
  onChangeTier,
  onStage = false,
  size = 'xs',
  className
}: TaskTierToggleProps): React.JSX.Element | null {
  if (!hasTaskFallbacks(task)) return null

  const current: TaskTier = task.activeTier ?? 'ideal'
  const available: TaskTier[] = ['ideal']
  if (task.badVersion?.trim()) available.push('bad')
  if (task.worstVersion?.trim()) available.push('worst')

  if (task.status === 'done' || !onChangeTier) {
    if (current === 'ideal') return null
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium',
          onStage
            ? 'bg-white/15 text-white'
            : current === 'worst'
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              : 'bg-secondary text-muted-foreground',
          className
        )}
        title={`Completed using ${TASK_TIER_LABELS[current]} version`}
      >
        {TASK_TIER_LABELS[current]} win
      </span>
    )
  }

  return (
    <div
      role="group"
      aria-label="Task intensity version"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        'inline-flex items-center rounded-md p-0.5',
        onStage ? 'bg-white/15' : 'bg-secondary',
        className
      )}
    >
      {available.map((tier) => {
        const isActive = current === tier
        const tierText =
          tier === 'bad'
            ? task.badVersion?.trim()
            : tier === 'worst'
              ? task.worstVersion?.trim()
              : task.title
        return (
          <button
            key={tier}
            type="button"
            aria-pressed={isActive}
            title={`${TASK_TIER_LABELS[tier]}: ${tierText ?? ''}`}
            onClick={(e) => {
              e.stopPropagation()
              if (tier !== current) onChangeTier(tier)
            }}
            className={cn(
              'cursor-pointer rounded px-1.5 font-medium transition-colors',
              size === 'sm' ? 'py-1 text-[12px]' : 'py-0.5 text-[11px]',
              isActive
                ? onStage
                  ? 'bg-white text-neutral-900'
                  : 'bg-card text-foreground shadow-xs'
                : onStage
                  ? 'text-white/75 hover:text-white'
                  : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {SHORT_LABELS[tier]}
          </button>
        )
      })}
    </div>
  )
}
