import type React from 'react'
import { getReschedulePresetDates } from '../groupPartitioning'

export interface RescheduleSubmenuProps {
  isOpen: boolean
  isBulk: boolean
  selectedCount: number
  hasDeadline: boolean
  onToggle: () => void
  onReschedule: (deadline?: string) => void
}

export function RescheduleSubmenu({
  isOpen,
  isBulk,
  selectedCount,
  hasDeadline,
  onToggle,
  onReschedule
}: RescheduleSubmenuProps): React.JSX.Element {
  const presets = getReschedulePresetDates()

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
      >
        <div className="flex items-center gap-2">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
            <line x1="16" x2="16" y1="2" y2="6" />
            <line x1="8" x2="8" y1="2" y2="6" />
            <line x1="3" x2="21" y1="10" y2="10" />
          </svg>
          <span className="font-medium">
            {isBulk ? `Reschedule ${selectedCount} tasks` : 'Reschedule'}
          </span>
        </div>
        <span className="text-[12px] text-muted-foreground">{isOpen ? '▾' : '›'}</span>
      </button>

      {isOpen && (
        <div
          className="mt-1 mb-1 rounded-lg border border-border/80 bg-surface p-1.5 space-y-1 shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onReschedule(presets.today)}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] text-foreground hover:bg-secondary transition-colors"
          >
            <span>Today</span>
          </button>
          <button
            type="button"
            onClick={() => onReschedule(presets.tomorrow)}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] text-foreground hover:bg-secondary transition-colors"
          >
            <span>Tomorrow</span>
          </button>
          <button
            type="button"
            onClick={() => onReschedule(presets.thisWeekend)}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] text-foreground hover:bg-secondary transition-colors"
          >
            <span>This Weekend</span>
          </button>
          <button
            type="button"
            onClick={() => onReschedule(presets.nextWeek)}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] text-foreground hover:bg-secondary transition-colors"
          >
            <span>Next Week</span>
          </button>
          {(isBulk || hasDeadline) && (
            <button
              type="button"
              onClick={() => onReschedule()}
              className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <span>Clear Due Date</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
