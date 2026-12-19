import { useMemo, useRef, useState } from 'react'
import type React from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import {
  CONFIGURABLE_SHORTCUTS,
  DEFAULT_SHORTCUTS,
  FIXED_SHORTCUTS,
  formatAcceleratorForDisplay
} from '@shared/shortcuts'
import {
  ShortcutFilterBar,
  ShortcutKeycaps,
  ShortcutRow,
  ShortcutSectionHeader
} from './shortcuts/ShortcutModalShared'
import { ShortcutRebindControl } from './shortcuts/ShortcutRebindControl'
import { useShortcutRecorder } from './shortcuts/useShortcutRecorder'

export interface KeyboardShortcutsModalProps {
  isOpen: boolean
  onClose: () => void
  isMac?: boolean
}

type ShortcutCategoryKey = 'all' | 'global' | 'app'

interface ShortcutItem {
  id: string
  label: string
  description: string
  scope: string
  category: ShortcutCategoryKey
  combos: { keys: string[] }[]
  keywords?: string[]
  isConfigurable: boolean
}

const SHORTCUT_CATEGORIES: {
  key: ShortcutCategoryKey
  title: string
  shortTitle: string
}[] = [
  { key: 'global', title: 'From any app', shortTitle: 'From any app' },
  { key: 'app', title: 'Inside era', shortTitle: 'Inside era' }
]

const VISIBLE_GLOBAL_IDS = new Set([
  'global-log',
  'global-front',
  'global-add-task',
  'global-toggle-session'
])

function getShortcutsList(
  isMac: boolean,
  customShortcuts: Record<string, string> = {}
): ShortcutItem[] {
  const globalItems: ShortcutItem[] = CONFIGURABLE_SHORTCUTS.filter((item) =>
    VISIBLE_GLOBAL_IDS.has(item.id)
  ).map((item) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    scope: item.scope,
    category: 'global',
    combos: [
      {
        keys: formatAcceleratorForDisplay(
          customShortcuts[item.id] ?? item.defaultAccelerator,
          isMac
        )
      }
    ],
    isConfigurable: true,
    keywords: item.keywords
  }))

  const appItems: ShortcutItem[] = FIXED_SHORTCUTS.map((item) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    scope: 'Inside era',
    category: 'app',
    combos: [{ keys: formatAcceleratorForDisplay(item.accelerator, isMac) }],
    isConfigurable: false,
    keywords: item.keywords
  }))

  return [...globalItems, ...appItems]
}

export function KeyboardShortcutsModal({
  isOpen,
  onClose,
  isMac = false
}: KeyboardShortcutsModalProps): React.JSX.Element | null {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<ShortcutCategoryKey>('all')

  const {
    customShortcuts,
    editingId,
    heldModifiers,
    needsModifier,
    conflictInfo,
    startEdit,
    cancelEdit,
    saveShortcut,
    resetShortcut,
    resetAllShortcuts
  } = useShortcutRecorder(isOpen, isMac)

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: closeButtonRef,
    closeOnEscape: !editingId
  })

  const handleBackdropClick = (e: React.MouseEvent): void => {
    if (e.target === e.currentTarget) {
      if (editingId) {
        cancelEdit()
      } else {
        onClose()
      }
    }
  }

  const allShortcuts = useMemo(
    () => getShortcutsList(isMac, customShortcuts),
    [isMac, customShortcuts]
  )

  const customCount = useMemo(() => {
    return Object.keys(customShortcuts).filter(
      (k) => customShortcuts[k] !== undefined && customShortcuts[k] !== DEFAULT_SHORTCUTS[k]
    ).length
  }, [customShortcuts])

  const filteredShortcuts = useMemo(() => {
    let list = allShortcuts
    if (activeCategory !== 'all') {
      list = list.filter((s) => s.category === activeCategory)
    }

    const q = searchQuery.trim().toLowerCase()
    if (!q) return list

    return list.filter((item) => {
      const matchLabel = item.label.toLowerCase().includes(q)
      const matchDesc = item.description.toLowerCase().includes(q)
      const matchScope = item.scope.toLowerCase().includes(q)
      const matchKeywords = item.keywords?.some((kw) => kw.toLowerCase().includes(q))
      const matchKeys = item.combos.some((combo) =>
        combo.keys.some((k) => k.toLowerCase().includes(q))
      )
      return matchLabel || matchDesc || matchScope || matchKeywords || matchKeys
    })
  }, [allShortcuts, activeCategory, searchQuery])

  const groupedResults = useMemo(() => {
    const map = new Map<ShortcutCategoryKey, ShortcutItem[]>()
    for (const item of filteredShortcuts) {
      const existing = map.get(item.category) || []
      existing.push(item)
      map.set(item.category, existing)
    }
    return SHORTCUT_CATEGORIES.map((cat) => ({
      ...cat,
      items: map.get(cat.key) || []
    })).filter((cat) => cat.items.length > 0)
  }, [filteredShortcuts])

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allShortcuts.length }
    for (const item of allShortcuts) {
      counts[item.category] = (counts[item.category] || 0) + 1
    }
    return counts
  }, [allShortcuts])

  if (!isOpen) return null

  return (
    <div
      role="presentation"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 animate-in fade-in duration-200"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="relative w-full max-w-2xl max-h-[90vh] flex flex-col apple-glass text-foreground border border-border/70 rounded-xl shadow-apple-popover overflow-hidden"
      >
        <div className="px-6 pt-5 pb-3 border-b border-border/40 space-y-3 bg-surface/30">
          <div className="flex items-center justify-between">
            <div>
              <h2
                id="shortcuts-title"
                className="text-base font-semibold text-foreground tracking-[-0.02em]"
              >
                Customize keyboard shortcuts
              </h2>
              <p className="text-[12px] text-muted-foreground">
                Rebind global shortcuts that clash with other apps
              </p>
            </div>

            <div className="flex items-center gap-2">
              {customCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllShortcuts}
                  className="px-2.5 py-1 text-[12px] font-medium text-muted-foreground hover:text-foreground hover:bg-secondary/80 rounded-lg border border-border/60 transition-all cursor-pointer"
                  title="Reset all modified shortcuts back to defaults"
                >
                  Reset Defaults ({customCount})
                </button>
              )}

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary/80 rounded-lg transition-colors cursor-pointer"
                aria-label="Close shortcuts modal"
                title="Close (Esc)"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>

          <ShortcutFilterBar
            searchInputRef={searchInputRef}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search shortcuts... (e.g. log, front, add, pause)"
            categories={[
              { key: 'all' as ShortcutCategoryKey, label: 'All' },
              ...SHORTCUT_CATEGORIES.map((cat) => ({ key: cat.key, label: cat.shortTitle }))
            ]}
            activeCategory={activeCategory}
            onCategoryChange={setActiveCategory}
            counts={categoryCounts}
            layout="inline"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 custom-scrollbar space-y-5">
          {groupedResults.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <span className="text-3xl">🔍</span>
              <p className="text-sm font-medium text-foreground">No shortcuts found</p>
              <p className="text-xs text-muted-foreground">
                No shortcut matching &ldquo;{searchQuery}&rdquo; in this category.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setActiveCategory('all')
                }}
                className="px-3 py-1.5 text-xs bg-secondary hover:bg-secondary/80 text-foreground rounded-lg border border-border/60 transition-colors cursor-pointer"
              >
                Reset Search Filters
              </button>
            </div>
          ) : (
            groupedResults.map((category) => (
              <section key={category.key} className="space-y-2.5">
                <ShortcutSectionHeader title={category.title} />

                <div className="space-y-2">
                  {category.items.map((item) => {
                    const isEditing = editingId === item.id
                    const isCustomized =
                      Boolean(customShortcuts[item.id]) &&
                      customShortcuts[item.id] !== DEFAULT_SHORTCUTS[item.id]
                    const isDisabled = customShortcuts[item.id]?.toLowerCase() === 'none'
                    const combo = item.combos[0] || { keys: [] }

                    return (
                      <ShortcutRow
                        key={item.id}
                        label={item.label}
                        description={item.description}
                        variant="card"
                        highlighted={isEditing}
                        badges={
                          <>
                            {isCustomized && (
                              <span className="text-[12px] font-bold px-1.5 py-0.2 rounded bg-apple-blue/15 text-apple-blue border border-apple-blue/30 uppercase tracking-wider">
                                Custom
                              </span>
                            )}
                            {isDisabled && (
                              <span className="text-[12px] font-bold px-1.5 py-0.2 rounded bg-muted/30 text-muted-foreground border border-border/40 uppercase tracking-wider">
                                Disabled
                              </span>
                            )}
                          </>
                        }
                      >
                        {!item.isConfigurable ? (
                          <div className="shrink-0">
                            <ShortcutKeycaps keys={combo.keys} />
                          </div>
                        ) : (
                          <ShortcutRebindControl
                            id={item.id}
                            label={item.label}
                            keys={combo.keys}
                            isMac={isMac}
                            isEditing={isEditing}
                            isCustomized={isCustomized}
                            isDisabled={isDisabled}
                            heldModifiers={heldModifiers}
                            needsModifier={needsModifier}
                            conflictInfo={conflictInfo}
                            onStartEdit={() => startEdit(item.id)}
                            onCancelEdit={cancelEdit}
                            onReset={() => void resetShortcut(item.id)}
                            onDisable={() => void saveShortcut(item.id, 'none')}
                          />
                        )}
                      </ShortcutRow>
                    )
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        <div className="px-6 py-3 border-t border-border/40 bg-surface/40 flex flex-wrap justify-between items-center gap-2 text-xs text-muted-foreground">
          <span>Click a system-wide shortcut to rebind it</span>
          <span>
            Press{' '}
            <kbd className="px-1.5 py-0.5 text-[12px] bg-secondary border border-border rounded">
              Esc
            </kbd>{' '}
            to close
          </span>
        </div>
      </div>
    </div>
  )
}
