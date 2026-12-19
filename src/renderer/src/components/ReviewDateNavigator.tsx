import { memo, useState, useRef } from 'react'
import { shiftDate, parseLocalDate, localDateStr } from '@shared/date'
import { Icon } from './ui/icon'
import { Calendar } from './ui/Calendar'
import { Popover } from './ui/Popover'

const formatReviewDateTitle = (dateStr: string, todayStr?: string): string => {
  const today = todayStr || localDateStr()
  const d = parseLocalDate(dateStr)
  const currentYear = new Date().getFullYear()
  const isDiffYear = d.getFullYear() !== currentYear

  if (dateStr === today) {
    const monthDay = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return `Today, ${monthDay}`
  }

  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: isDiffYear ? 'numeric' : undefined
  })
}

export interface ReviewDateNavigatorProps {
  selectedDayDate: string
  todayStr: string
  onDateChange: (date: string) => void
  onJumpToToday: () => void
}

export const ReviewDateNavigator = memo(function ReviewDateNavigator({
  selectedDayDate,
  todayStr,
  onDateChange,
  onJumpToToday
}: ReviewDateNavigatorProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2">
        {selectedDayDate !== todayStr && (
          <button
            onClick={onJumpToToday}
            className="h-9 rounded-lg px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
          >
            Jump to today
          </button>
        )}
      </div>
      <div className="flex items-center gap-0.5">
        <button
          onClick={() => onDateChange(shiftDate(selectedDayDate, -1))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
          title="Previous day"
          aria-label="Previous day"
        >
          <Icon name="chevronLeft" />
        </button>

        {/* Interactive Date Selector with popover anchored FluentDatePicker */}
        <div className="relative">
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex items-center justify-center gap-2 h-9 min-w-40 shrink-0 rounded-lg bg-surface px-3 hover:bg-secondary transition-colors cursor-pointer group select-none"
            title="Click to jump to a specific date"
            aria-label="Choose date"
            aria-expanded={isOpen}
          >
            <svg
              className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <line x1="3" x2="21" y1="10" y2="10" />
            </svg>
            <span className="text-[13px] font-medium text-foreground tabular-nums truncate">
              {formatReviewDateTitle(selectedDayDate, todayStr)}
            </span>
          </button>

          {isOpen && (
            <Popover
              anchorRef={triggerRef}
              label="Choose date"
              className="p-2"
              onDismiss={(reason) => {
                setIsOpen(false)
                if (reason === 'escape') triggerRef.current?.focus()
              }}
            >
              <Calendar
                autoFocus
                value={selectedDayDate}
                maxDate={todayStr}
                onSelect={(date) => {
                  onDateChange(date)
                  setIsOpen(false)
                  triggerRef.current?.focus()
                }}
              />
            </Popover>
          )}
        </div>

        <button
          onClick={() => onDateChange(shiftDate(selectedDayDate, 1))}
          disabled={selectedDayDate >= todayStr}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
          title="Next day"
          aria-label="Next day"
        >
          <Icon name="chevronRight" />
        </button>
      </div>
    </div>
  )
})
