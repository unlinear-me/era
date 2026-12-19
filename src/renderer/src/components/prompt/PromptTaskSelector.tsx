import type React from 'react'
import { type Task } from '@shared/types/task'
import { cn } from '../../lib/utils'
import { getGroupTheme, getPreferredGroupColor } from '../../lib/groupTheme'
import { Icon } from '../ui/icon'
import { Kbd } from '../ui/kbd'
import { SaveError, ghostButtonClass, primaryButtonClass } from './PromptChrome'

export interface PromptTaskSelectorProps {
  goals: Task[]
  safeSelectedIndex: number
  selectedGoalIds?: string[]
  onToggleGoalId?: (id: string) => void
  itemRefs: React.MutableRefObject<(HTMLButtonElement | null)[]>
  status: 'idle' | 'saving' | 'error'
  onSelectOption: (index: number) => void
  onSubmitMultiple?: () => void
  onSnooze: () => void
  snoozeCount?: number
}

export function PromptTaskSelector({
  goals,
  safeSelectedIndex,
  selectedGoalIds = [],
  onToggleGoalId,
  itemRefs,
  status,
  onSelectOption,
  onSubmitMultiple,
  onSnooze,
  snoozeCount
}: PromptTaskSelectorProps): React.JSX.Element {
  const isMultiSelecting = selectedGoalIds.length > 0
  const otherIndex = goals.length
  const breakIndex = goals.length + 1
  const isSaving = status === 'saving'

  const assignItemRef =
    (index: number) =>
    (el: HTMLButtonElement | null): void => {
      itemRefs.current[index] = el
    }

  const handleRowClick = (e: React.MouseEvent, goal: Task, idx: number): void => {
    e.stopPropagation()
    if (onToggleGoalId && (isMultiSelecting || e.shiftKey)) {
      onToggleGoalId(goal.id)
    } else {
      onSelectOption(idx)
    }
  }

  const handleSubmit = (e: React.MouseEvent): void => {
    e.stopPropagation()
    if (selectedGoalIds.length > 1 && onSubmitMultiple) {
      onSubmitMultiple()
    } else if (selectedGoalIds.length === 1) {
      const idx = goals.findIndex((g) => g.id === selectedGoalIds[0])
      onSelectOption(idx >= 0 ? idx : safeSelectedIndex)
    } else {
      onSelectOption(safeSelectedIndex)
    }
  }

  const primaryLabel = isSaving
    ? 'Saving…'
    : selectedGoalIds.length > 1
      ? `Log ${selectedGoalIds.length} tasks`
      : safeSelectedIndex === breakIndex && !isMultiSelecting
        ? 'Log break'
        : 'Continue'

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[17px] font-semibold tracking-[-0.022em] text-foreground">
          What did you do?
        </h3>
        {typeof snoozeCount === 'number' && snoozeCount > 0 && (
          <span
            className="shrink-0 rounded-full bg-apple-amber/12 px-2 py-0.5 text-[11px] font-medium text-apple-amber"
            title={`This check-in has been snoozed ${snoozeCount} times`}
          >
            Snoozed {snoozeCount}×
          </span>
        )}
      </div>

      <div className="-mx-2 flex flex-col">
        <div className="flex items-center justify-between px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
          <span>Today&apos;s tasks</span>
          {isMultiSelecting && (
            <span className="tabular-nums text-foreground/80">
              {selectedGoalIds.length} selected
            </span>
          )}
        </div>

        <div className="custom-scrollbar flex max-h-[188px] flex-col gap-0.5 overflow-y-auto overflow-x-hidden">
          {goals.map((goal, idx) => {
            const isCursor = safeSelectedIndex === idx
            const isChecked = selectedGoalIds.includes(goal.id)
            const isPlanned = goal.status === 'planned'
            const theme = goal.groupTag
              ? getGroupTheme(goal.groupColor || getPreferredGroupColor(goal.groupTag))
              : null

            return (
              <div
                key={goal.id}
                className={cn(
                  'group relative flex h-10 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[13px] text-foreground transition-colors',
                  isChecked ? 'bg-apple-green/10' : isCursor ? 'bg-secondary' : 'hover:bg-surface'
                )}
                onClick={(e) => handleRowClick(e, goal, idx)}
              >
                {/* Left slot: number shortcut at rest, checkbox on hover or while picking several */}
                <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                  {!isMultiSelecting && idx < 9 && (
                    <Kbd
                      className={cn(
                        'text-muted-foreground',
                        onToggleGoalId && 'group-hover:invisible'
                      )}
                    >
                      {idx + 1}
                    </Kbd>
                  )}
                  {onToggleGoalId && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isChecked}
                      aria-label={isChecked ? `Deselect ${goal.title}` : `Select ${goal.title}`}
                      title="Pick several (Space)"
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleGoalId(goal.id)
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      className={cn(
                        'absolute inset-0 flex cursor-pointer items-center justify-center rounded-[5px] border outline-none transition-all duration-150',
                        isChecked
                          ? 'border-apple-green bg-apple-green text-white'
                          : 'border-input bg-popover hover:border-muted-foreground',
                        !isMultiSelecting && idx < 9 && 'invisible group-hover:visible'
                      )}
                    >
                      {isChecked && <Icon name="check" size={11} strokeWidth={3} />}
                    </button>
                  )}
                </span>

                <button
                  ref={(el) => {
                    itemRefs.current[idx] = el
                  }}
                  type="button"
                  tabIndex={-1}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-none bg-transparent p-0 text-left font-medium outline-none"
                  onClick={(e) => handleRowClick(e, goal, idx)}
                >
                  <span className="truncate">{goal.title}</span>
                </button>

                <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  {goal.groupTag && (
                    <>
                      <span
                        className={cn('h-1.5 w-1.5 rounded-full', theme?.dotClass)}
                        aria-hidden="true"
                      />
                      <span className="max-w-[90px] truncate">{goal.groupTag}</span>
                    </>
                  )}
                  {isPlanned && (
                    <span className="rounded-full border border-border px-1.5 py-px">Planned</span>
                  )}
                </span>
              </div>
            )
          })}
          {goals.length === 0 && (
            <div className="flex flex-col gap-0.5 rounded-lg border border-dashed border-border px-3 py-3 text-[12px]">
              <span className="font-medium text-foreground">No tasks for today</span>
              <span className="text-muted-foreground">Describe what you did, or log a break.</span>
            </div>
          )}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5 px-0.5">
          <button
            ref={assignItemRef(otherIndex)}
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onSelectOption(otherIndex)
            }}
            className={cn(
              'flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-[13px] outline-none transition-colors',
              safeSelectedIndex === otherIndex
                ? 'border-foreground/20 bg-secondary text-foreground'
                : 'border-border text-muted-foreground hover:bg-surface hover:text-foreground'
            )}
          >
            <Icon name="edit" size={15} className="shrink-0" />
            <span className="flex-1 text-left">Something else</span>
          </button>
          <button
            ref={assignItemRef(breakIndex)}
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onSelectOption(breakIndex)
            }}
            className={cn(
              'flex h-10 cursor-pointer items-center gap-2.5 rounded-lg border px-3 text-[13px] outline-none transition-colors',
              safeSelectedIndex === breakIndex
                ? 'border-apple-red/40 bg-apple-red/10 text-foreground'
                : 'border-border text-muted-foreground hover:border-apple-red/30 hover:bg-apple-red/5 hover:text-foreground'
            )}
          >
            <Icon name="coffee" size={15} className="shrink-0 text-apple-red" />
            <span className="flex-1 text-left">Break</span>
          </button>
        </div>
      </div>

      {status === 'error' && <SaveError />}

      <div className="flex items-center gap-3 border-t border-border pt-3">
        <button
          type="button"
          disabled={isSaving}
          onClick={(e) => {
            e.stopPropagation()
            onSnooze()
          }}
          title="Ask again in 5 minutes"
          className={ghostButtonClass}
        >
          <span>Snooze</span>
          <Kbd>Esc</Kbd>
        </button>

        <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted-foreground/70">
          {goals.length > 1 && (isMultiSelecting ? 'Space to toggle' : 'Space to pick several')}
        </span>

        <button
          type="button"
          disabled={isSaving}
          onClick={handleSubmit}
          className={primaryButtonClass}
        >
          <span>{primaryLabel}</span>
          <Kbd>↵</Kbd>
        </button>
      </div>
    </>
  )
}
