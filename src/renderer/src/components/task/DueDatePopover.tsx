import type React from 'react'
import { useMemo, useState } from 'react'
import { localDateStr, parseLocalDate, shiftDate } from '@shared/date'
import { nextWeekday, parseDateInput, parseTimeInput } from '../../lib/dateInput'
import { cn, formatTime12h } from '../../lib/utils'
import { Calendar } from '../ui/Calendar'
import { Icon } from '../ui/icon'
import { Popover } from '../ui/Popover'

interface DueDatePopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  date: string | null
  time: string | null
  /** Saves the choice and closes. */
  onCommit: (date: string | null, time: string | null) => void
  onDismiss: (reason: 'escape' | 'outside') => void
}

interface Suggestion {
  key: string
  label: string
  detail: string
  date: string | null
  time: string | null
}

const describe = (date: string): string =>
  parseLocalDate(date).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.slice(0, 4) === localDateStr(new Date()).slice(0, 4) ? undefined : 'numeric'
  })

const LIST_ID = 'due-date-suggestions'

/** Type a date in plain words, pick a suggestion, or use the calendar. */
export function DueDatePopover({
  anchorRef,
  date,
  time,
  onCommit,
  onDismiss
}: DueDatePopoverProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [timeDraft, setTimeDraft] = useState(time ? formatTime12h(time) : '')
  const draftTime = timeDraft.trim() ? parseTimeInput(timeDraft) : null
  const isTimeInvalid = Boolean(timeDraft.trim()) && !draftTime

  const suggestions = useMemo<Suggestion[]>(() => {
    const now = new Date()
    const today = localDateStr(now)
    if (query.trim()) {
      const parsed = parseDateInput(query, { now, currentDate: date })
      if (!parsed) return []
      const parsedTime = parsed.time ?? draftTime
      const list: Suggestion[] = [
        {
          key: 'parsed',
          label: describe(parsed.date),
          detail: parsedTime ? formatTime12h(parsedTime) : '',
          date: parsed.date,
          time: parsedTime
        }
      ]
      // "at 7" names neither morning nor evening: the other reading is one arrow key away
      if (parsed.altTime) {
        list.push({
          key: 'parsed-alt',
          label: describe(parsed.date),
          detail: formatTime12h(parsed.altTime),
          date: parsed.date,
          time: parsed.altTime
        })
      }
      return list
    }
    const tomorrow = shiftDate(today, 1)
    const options: [string, string][] = [
      ['Today', today],
      ['Tomorrow', tomorrow],
      ['This weekend', localDateStr(nextWeekday(now, 6))],
      ['Next week', localDateStr(nextWeekday(now, 1))]
    ]
    const list: Suggestion[] = options
      .filter(([, d], i) => i < 2 || (d !== today && d !== tomorrow))
      .map(([label, d]) => ({
        key: label,
        label,
        detail: describe(d),
        date: d,
        time: draftTime
      }))
    if (date) {
      list.push({ key: 'none', label: 'No due date', detail: '', date: null, time: null })
    }
    return list
  }, [query, date, draftTime])

  const active = suggestions[Math.min(activeIndex, suggestions.length - 1)]

  const handleInputKeyDown = (e: React.KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (suggestions.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((i) => (i + step + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active) onCommit(active.date, active.time)
    }
  }

  const handleTimeKeyDown = (e: React.KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const [h, m] = (draftTime ?? '09:00').split(':').map(Number)
      const step = draftTime ? (e.key === 'ArrowUp' ? 15 : -15) : 0
      const total = (h * 60 + m + step + 1440) % 1440
      const hh = String(Math.floor(total / 60)).padStart(2, '0')
      setTimeDraft(formatTime12h(`${hh}:${String(total % 60).padStart(2, '0')}`))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (isTimeInvalid) return
      if (!draftTime) return onCommit(date, null)
      const next = parseDateInput(draftTime, { currentDate: date })
      onCommit(next?.date ?? localDateStr(new Date()), draftTime)
    }
  }

  return (
    <Popover
      anchorRef={anchorRef}
      label="Due date"
      onDismiss={onDismiss}
      className="w-118 max-w-[calc(100vw-16px)] p-2"
    >
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={handleInputKeyDown}
        role="combobox"
        aria-expanded
        aria-controls={LIST_ID}
        aria-activedescendant={active ? `${LIST_ID}-${active.key}` : undefined}
        aria-label="Type a due date"
        placeholder="Try fri 5pm, 12 dec, in 3 days"
        className="h-9 w-full rounded-lg bg-surface px-3 text-[14px] outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground"
      />

      <div className="mt-2 flex gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <div id={LIST_ID} role="listbox" aria-label="Suggestions">
            {suggestions.map((s) => (
              <div
                key={s.key}
                id={`${LIST_ID}-${s.key}`}
                role="option"
                aria-selected={s === active}
                onMouseMove={() => setActiveIndex(suggestions.indexOf(s))}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onCommit(s.date, s.time)}
                className={cn(
                  'flex h-8 cursor-pointer items-center justify-between rounded-lg px-3',
                  s === active && 'bg-secondary'
                )}
              >
                <span>{s.label}</span>
                <span className="text-[13px] tabular-nums text-muted-foreground">{s.detail}</span>
              </div>
            ))}
            {suggestions.length === 0 && (
              <p className="px-3 py-1.5 text-[13px] text-muted-foreground">
                No date found. Try “tomorrow” or “12 dec 9am”.
              </p>
            )}
          </div>
          <label className="mt-auto flex items-center gap-2 border-t border-border pl-3 pt-2">
            <Icon name="today" size={15} className="text-muted-foreground" />
            <span className="flex-1 text-muted-foreground">Time</span>
            <input
              value={timeDraft}
              onChange={(e) => setTimeDraft(e.target.value)}
              onKeyDown={handleTimeKeyDown}
              aria-label="Due time"
              aria-invalid={isTimeInvalid}
              placeholder="Any time"
              className={cn(
                'h-8 w-24 rounded-lg bg-surface px-2.5 text-right tabular-nums outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground',
                isTimeInvalid && 'ring-1 ring-destructive focus:ring-destructive'
              )}
            />
          </label>
        </div>
        <div className="border-l border-border pl-2">
          <Calendar value={date} onSelect={(d) => onCommit(d, draftTime)} />
        </div>
      </div>
    </Popover>
  )
}
