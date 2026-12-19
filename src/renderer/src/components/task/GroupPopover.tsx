import type React from 'react'
import { useMemo, useState } from 'react'
import {
  GROUP_THEMES,
  getGroupTheme,
  getPreferredGroupColor,
  getRandomUnusedColor
} from '../../lib/groupTheme'
import { cn } from '../../lib/utils'
import { Popover } from '../ui/Popover'

interface GroupPopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  groupTag: string
  existingGroups: { tag: string; color?: string }[]
  /** Saves the choice and closes. An empty tag removes the group. */
  onCommit: (tag: string, color: string) => void
  onDismiss: (reason: 'escape' | 'outside') => void
}

interface Option {
  key: string
  tag: string
  color: string
  label: string
  isNew?: boolean
}

const LIST_ID = 'group-options'

/** Find a group by typing, or create one. */
export function GroupPopover({
  anchorRef,
  groupTag,
  existingGroups,
  onCommit,
  onDismiss
}: GroupPopoverProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [newColor, setNewColor] = useState<string>(() =>
    getRandomUnusedColor(existingGroups.map((g) => g.color))
  )
  const typed = query.trim()

  const options = useMemo<Option[]>(() => {
    const needle = typed.toLowerCase()
    const list: Option[] = existingGroups
      .filter((g) => g.tag.toLowerCase().includes(needle))
      .map((g) => ({
        key: g.tag,
        tag: g.tag,
        color: g.color || getPreferredGroupColor(g.tag),
        label: g.tag
      }))
    const isExisting = existingGroups.some((g) => g.tag.toLowerCase() === needle)
    if (typed && !isExisting) {
      list.push({
        key: '__new__',
        tag: typed,
        color: newColor,
        label: `Create “${typed}”`,
        isNew: true
      })
    }
    if (!typed && groupTag) {
      list.push({ key: '__none__', tag: '', color: '', label: 'No group' })
    }
    return list
  }, [existingGroups, typed, newColor, groupTag])

  const active = options[Math.min(activeIndex, options.length - 1)]
  const canCreate = options.some((o) => o.isNew)

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((i) => (i + step + options.length) % options.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active) onCommit(active.tag, active.color)
    }
  }

  const handleSwatchKeyDown = (e: React.KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (e.key === 'Enter') {
      e.preventDefault()
      onCommit(typed, newColor)
    } else if (step) {
      e.preventDefault()
      const i = GROUP_THEMES.findIndex((t) => t.id === newColor)
      const next = GROUP_THEMES[(i + step + GROUP_THEMES.length) % GROUP_THEMES.length]
      setNewColor(next.id)
      e.currentTarget.querySelector<HTMLElement>(`[data-color="${next.id}"]`)?.focus()
    }
  }

  return (
    <Popover anchorRef={anchorRef} label="Group" onDismiss={onDismiss} className="w-64 p-2">
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={handleKeyDown}
        role="combobox"
        aria-expanded
        aria-controls={LIST_ID}
        aria-activedescendant={active ? `${LIST_ID}-${active.key}` : undefined}
        aria-label="Find or create a group"
        placeholder="Find or create a group"
        maxLength={60}
        className="h-9 w-full rounded-lg bg-surface px-3 text-[14px] outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground"
      />

      <div
        id={LIST_ID}
        role="listbox"
        aria-label="Groups"
        className="custom-scrollbar mt-1.5 max-h-56 overflow-y-auto"
      >
        {options.map((o) => (
          <div
            key={o.key}
            id={`${LIST_ID}-${o.key}`}
            role="option"
            aria-selected={o === active}
            ref={o === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
            onMouseMove={() => setActiveIndex(options.indexOf(o))}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onCommit(o.tag, o.color)}
            className={cn(
              'flex h-8 cursor-pointer items-center gap-2.5 rounded-lg px-3',
              o === active && 'bg-secondary'
            )}
          >
            <span
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                o.tag ? getGroupTheme(o.color).dotClass : 'border border-muted-foreground'
              )}
            />
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            {o.tag && o.tag.toLowerCase() === groupTag.trim().toLowerCase() && (
              <span className="text-[13px] text-muted-foreground">Current</span>
            )}
          </div>
        ))}
        {options.length === 0 && (
          <p className="px-3 py-1.5 text-[13px] text-muted-foreground">
            No groups yet. Type a name to create one.
          </p>
        )}
      </div>

      {canCreate && (
        <div className="mt-1.5 border-t border-border px-1 pt-2">
          <div
            role="radiogroup"
            aria-label="Color for the new group"
            onKeyDown={handleSwatchKeyDown}
            className="grid grid-cols-8 gap-1"
          >
            {GROUP_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                data-color={t.id}
                aria-checked={t.id === newColor}
                aria-label={t.name}
                tabIndex={t.id === newColor ? 0 : -1}
                onClick={() => setNewColor(t.id)}
                className={cn(
                  'flex h-7 cursor-pointer items-center justify-center rounded-lg',
                  t.id === newColor ? 'bg-secondary' : 'hover:bg-surface'
                )}
              >
                <span
                  className={cn(
                    'rounded-full',
                    t.id === newColor ? 'h-4 w-4' : 'h-3 w-3',
                    t.dotClass
                  )}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </Popover>
  )
}
