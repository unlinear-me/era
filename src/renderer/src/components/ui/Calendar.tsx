import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { localDateStr, parseLocalDate, shiftDate } from '@shared/date'
import { cn } from '../../lib/utils'
import { Icon } from './icon'

interface CalendarProps {
  value?: string | null // YYYY-MM-DD
  onSelect: (date: string) => void
  /** Last date that can be chosen. */
  maxDate?: string
  autoFocus?: boolean
}

function firstDayOfWeek(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
    }
    return (locale.getWeekInfo?.().firstDay ?? 7) % 7
  } catch {
    return 0
  }
}

function shiftMonth(dateStr: string, months: number): string {
  const d = parseLocalDate(dateStr)
  const lastDay = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate()
  return localDateStr(
    new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), lastDay), 12)
  )
}

/**
 * One month of days. A single Tab stop: arrow keys move by day and week, Page Up and Page Down by
 * month (with Shift, by year), Home and End to the edges of the week, T to today. Enter selects.
 */
export function Calendar({
  value,
  onSelect,
  maxDate,
  autoFocus = false
}: CalendarProps): React.JSX.Element {
  const today = localDateStr(new Date())
  const [cursor, setCursor] = useState(value || today)
  const [prevValue, setPrevValue] = useState(value)
  const gridRef = useRef<HTMLDivElement>(null)
  const moveFocusRef = useRef(autoFocus)

  if (value !== prevValue) {
    setPrevValue(value)
    if (value) setCursor(value)
  }

  useEffect(() => {
    if (!moveFocusRef.current) return
    moveFocusRef.current = false
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${cursor}"]`)?.focus()
  }, [cursor])

  const weekStart = useMemo(() => firstDayOfWeek(), [])
  const month = cursor.slice(0, 7)

  const weeks = useMemo(() => {
    const first = `${month}-01`
    const lead = (parseLocalDate(first).getDay() - weekStart + 7) % 7
    const start = shiftDate(first, -lead)
    return Array.from({ length: 6 }, (_, w) =>
      Array.from({ length: 7 }, (_, d) => shiftDate(start, w * 7 + d))
    )
  }, [month, weekStart])

  const clamp = (date: string): string => (maxDate && date > maxDate ? maxDate : date)

  const moveTo = (date: string, focus = true): void => {
    moveFocusRef.current = focus
    setCursor(clamp(date))
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const weekday = (parseLocalDate(cursor).getDay() - weekStart + 7) % 7
    const moves: Record<string, () => string> = {
      ArrowLeft: () => shiftDate(cursor, -1),
      ArrowRight: () => shiftDate(cursor, 1),
      ArrowUp: () => shiftDate(cursor, -7),
      ArrowDown: () => shiftDate(cursor, 7),
      PageUp: () => shiftMonth(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => shiftMonth(cursor, e.shiftKey ? 12 : 1),
      Home: () => shiftDate(cursor, -weekday),
      End: () => shiftDate(cursor, 6 - weekday),
      t: () => today
    }
    const move = moves[e.key]
    if (!move) return
    e.preventDefault()
    e.stopPropagation()
    moveTo(move())
  }

  const navButton =
    'flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-30'

  return (
    <div className="w-63 select-none">
      <div className="flex items-center justify-between pb-1">
        <span className="pl-2 text-[14px] font-medium" aria-live="polite">
          {parseLocalDate(cursor).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <div className="flex">
          <button
            type="button"
            tabIndex={-1}
            className={navButton}
            aria-label="Previous month"
            onClick={() => moveTo(shiftMonth(cursor, -1), false)}
          >
            <Icon name="chevronLeft" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            className={navButton}
            aria-label="Next month"
            disabled={Boolean(maxDate && month >= maxDate.slice(0, 7))}
            onClick={() => moveTo(shiftMonth(cursor, 1), false)}
          >
            <Icon name="chevronRight" />
          </button>
        </div>
      </div>

      <div ref={gridRef} role="grid" aria-label="Choose a date" onKeyDown={handleKeyDown}>
        <div role="row" className="grid grid-cols-7">
          {weeks[0].map((date) => (
            <span
              key={date}
              role="columnheader"
              className="flex h-7 items-center justify-center text-[12px] text-muted-foreground"
            >
              {parseLocalDate(date).toLocaleDateString(undefined, { weekday: 'narrow' })}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} role="row" className="grid grid-cols-7">
            {week.map((date) => {
              const isSelected = date === value
              const isToday = date === today
              return (
                <button
                  key={date}
                  type="button"
                  role="gridcell"
                  data-date={date}
                  tabIndex={date === cursor ? 0 : -1}
                  disabled={Boolean(maxDate && date > maxDate)}
                  aria-selected={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={parseLocalDate(date).toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                  })}
                  onClick={() => onSelect(date)}
                  className={cn(
                    'relative flex h-8 cursor-pointer items-center justify-center rounded-lg text-[13px] tabular-nums transition-colors outline-none focus:ring-2 focus:ring-inset focus:ring-ring disabled:pointer-events-none disabled:opacity-30',
                    isSelected
                      ? 'bg-primary font-medium text-primary-foreground'
                      : 'hover:bg-secondary',
                    !isSelected && !date.startsWith(month) && 'text-muted-foreground/60',
                    !isSelected && isToday && 'font-semibold'
                  )}
                >
                  {Number(date.slice(8))}
                  {isToday && (
                    <span className="absolute bottom-1 h-1 w-1 rounded-full bg-current" />
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
