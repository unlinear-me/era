import { useState } from 'react'
import type React from 'react'
import {
  GROUP_THEMES,
  getGroupTheme,
  getRandomUnusedColor,
  getSavedGroupColors,
  type GroupColorId,
  saveGroupColor
} from '@/lib/groupTheme'
import { cn } from '@/lib/utils'

export interface GroupAssignSubmenuProps {
  isOpen: boolean
  isBulk: boolean
  selectedCount: number
  currentGroupTag?: string
  existingGroups: { tag: string; color: string }[]
  onToggle: () => void
  onAssignGroup: (tag?: string, color?: string) => void
}

export function GroupAssignSubmenu({
  isOpen,
  isBulk,
  selectedCount,
  currentGroupTag,
  existingGroups,
  onToggle,
  onAssignGroup
}: GroupAssignSubmenuProps): React.JSX.Element {
  const [isCreatingGroup, setIsCreatingGroup] = useState(false)
  const [newGroupInput, setNewGroupInput] = useState('')
  const [newGroupColor, setNewGroupColor] = useState<GroupColorId>(() => {
    const saved = getSavedGroupColors()
    return getRandomUnusedColor(Object.values(saved))
  })

  const handleToggle = (): void => {
    onToggle()
    setIsCreatingGroup(false)
    setNewGroupInput('')
  }

  const handleCreateAndAssign = (): void => {
    const clean = newGroupInput.trim()
    if (!clean) return
    saveGroupColor(clean, newGroupColor)
    onAssignGroup(clean, newGroupColor)
    setIsCreatingGroup(false)
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleToggle}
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
            <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
            <path d="M7 7h.01" />
          </svg>
          <span className="font-medium">{isBulk ? `Group ${selectedCount} tasks` : 'Group'}</span>
        </div>
        <span className="text-[12px] text-muted-foreground">{isOpen ? '▾' : '›'}</span>
      </button>

      {isOpen && (
        <div
          className="mt-1 mb-1 rounded-lg border border-border/80 bg-surface p-1.5 space-y-1 shadow-lg max-h-64 overflow-y-auto custom-scrollbar"
          onClick={(e) => e.stopPropagation()}
        >
          {(isBulk || currentGroupTag) && (
            <button
              type="button"
              onClick={() => onAssignGroup()}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
              <span>Remove from group</span>
            </button>
          )}
          {existingGroups.map((g) => {
            const theme = getGroupTheme(g.color)
            const isCurrent = !isBulk && currentGroupTag?.toLowerCase() === g.tag.toLowerCase()
            return (
              <button
                key={g.tag}
                type="button"
                onClick={() => onAssignGroup(g.tag, g.color)}
                className={cn(
                  'flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] transition-colors',
                  isCurrent
                    ? 'font-semibold text-foreground bg-secondary/80'
                    : 'text-foreground/80 hover:bg-secondary'
                )}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className={cn('h-2 w-2 rounded-full shrink-0', theme.dotClass)} />
                  <span className="truncate">{g.tag}</span>
                </div>
                {isCurrent && (
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    className="text-primary shrink-0"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            )
          })}

          <div className="my-1 border-t border-border/50" />

          {!isCreatingGroup ? (
            <button
              type="button"
              onClick={() => {
                setIsCreatingGroup(true)
                setNewGroupInput('')
                const saved = getSavedGroupColors()
                setNewGroupColor(getRandomUnusedColor(Object.values(saved)))
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12px] font-medium text-primary hover:bg-secondary transition-colors"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
                <path d="M7 7h.01" />
              </svg>
              <span>Add New Group</span>
            </button>
          ) : (
            <div className="p-1.5 space-y-2 rounded-lg bg-secondary/60 border border-border/60">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'h-2.5 w-2.5 rounded-full shrink-0',
                    getGroupTheme(newGroupColor).dotClass
                  )}
                />
                <input
                  type="text"
                  autoFocus
                  value={newGroupInput}
                  onChange={(e) => setNewGroupInput(e.target.value)}
                  placeholder="New group name..."
                  className="w-full bg-background border border-border/80 rounded-md px-2 py-1 text-[12px] text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      handleCreateAndAssign()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setIsCreatingGroup(false)
                    }
                  }}
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap pt-0.5">
                {GROUP_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={t.name}
                    onClick={() => setNewGroupColor(t.id)}
                    className={cn(
                      'relative h-4 w-4 rounded-full flex items-center justify-center transition-transform cursor-pointer',
                      t.dotClass,
                      newGroupColor === t.id
                        ? 'ring-2 ring-primary ring-offset-1 ring-offset-background scale-110'
                        : 'opacity-75 hover:opacity-100 hover:scale-105'
                    )}
                  />
                ))}
              </div>

              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setIsCreatingGroup(false)}
                  className="px-2 py-0.5 rounded text-[12px] text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!newGroupInput.trim()}
                  onClick={handleCreateAndAssign}
                  className="px-2.5 py-1 rounded text-[12px] font-semibold bg-primary text-primary-foreground disabled:opacity-50 hover:bg-primary/90 transition-colors"
                >
                  Create &amp; Assign
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
