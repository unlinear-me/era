import { useMemo, useRef, useState, useEffect } from 'react'
import type React from 'react'
import { useDialogA11y } from '../lib/useDialogA11y'
import {
  getGuideShortcuts,
  type GuideCategory,
  type GuideShortcutItem
} from '@shared/shortcutCatalog'
import {
  ShortcutComboList,
  ShortcutFilterBar,
  ShortcutRow,
  ShortcutSectionHeader
} from './shortcuts/ShortcutModalShared'

export interface ShortcutGuideModalProps {
  isOpen: boolean
  onClose: () => void
  isMac?: boolean
  defaultCategory?: 'all' | GuideCategory
  onOpenCustomize?: () => void
}

type GuideCategoryKey = 'all' | GuideCategory

interface CategoryConfig {
  key: GuideCategoryKey
  title: string
  badge: string
}

const CATEGORIES: CategoryConfig[] = [
  { key: 'all', title: 'All', badge: 'All' },
  { key: 'planner', title: 'Planner', badge: 'Planner' },
  { key: 'app', title: 'Inside era', badge: 'Inside era' },
  { key: 'prompt', title: 'Check-in Prompt', badge: 'Prompt' },
  { key: 'global', title: 'Global Hotkeys', badge: 'Global' }
]

export function ShortcutGuideModal({
  isOpen,
  onClose,
  isMac = false,
  defaultCategory = 'all',
  onOpenCustomize
}: ShortcutGuideModalProps): React.JSX.Element | null {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<GuideCategoryKey>(defaultCategory)
  const [customShortcuts, setCustomShortcuts] = useState<Record<string, string>>({})

  // Update active category when defaultCategory changes or when opening
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  const [prevDefaultCategory, setPrevDefaultCategory] = useState(defaultCategory)
  if (isOpen !== prevIsOpen || defaultCategory !== prevDefaultCategory) {
    setPrevIsOpen(isOpen)
    setPrevDefaultCategory(defaultCategory)
    if (isOpen) {
      setActiveCategory(defaultCategory)
      setSearchQuery('')
    }
  }

  // Fetch settings to display current bindings for global hotkeys
  useEffect(() => {
    if (isOpen) {
      window.api.settings
        .get()
        .then((settings) => {
          if (settings?.customShortcuts) {
            setCustomShortcuts(settings.customShortcuts)
          }
        })
        .catch((err) => {
          console.warn('ShortcutGuideModal: Failed to load settings:', err)
        })
    }
  }, [isOpen])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: searchInputRef,
    closeOnEscape: true
  })

  const allShortcuts = useMemo(
    () => getGuideShortcuts(isMac, customShortcuts),
    [isMac, customShortcuts]
  )

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allShortcuts.length }
    for (const item of allShortcuts) {
      counts[item.category] = (counts[item.category] || 0) + 1
    }
    return counts
  }, [allShortcuts])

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
      const matchCat = item.category.toLowerCase().includes(q)
      const matchKeywords = item.keywords?.some((kw) => kw.toLowerCase().includes(q))
      const matchKeys = item.combos.some((combo) => combo.some((k) => k.toLowerCase().includes(q)))
      return matchLabel || matchDesc || matchCat || matchKeywords || matchKeys
    })
  }, [allShortcuts, activeCategory, searchQuery])

  // Group by category when displaying 'all'
  const groupedSections = useMemo(() => {
    if (activeCategory !== 'all' && !searchQuery) {
      const catConfig = CATEGORIES.find((c) => c.key === activeCategory)
      return [
        {
          key: activeCategory,
          title: catConfig?.title || activeCategory,
          items: filteredShortcuts
        }
      ]
    }

    const map = new Map<string, GuideShortcutItem[]>()
    for (const item of filteredShortcuts) {
      const existing = map.get(item.category) || []
      existing.push(item)
      map.set(item.category, existing)
    }

    return CATEGORIES.filter((c) => c.key !== 'all')
      .map((cat) => ({
        key: cat.key,
        title: cat.title,
        items: map.get(cat.key) || []
      }))
      .filter((section) => section.items.length > 0)
  }, [filteredShortcuts, activeCategory, searchQuery])

  const handleBackdropClick = (e: React.MouseEvent): void => {
    if (e.target === e.currentTarget) {
      onClose()
    }
  }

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
        aria-labelledby="shortcut-guide-title"
        className="relative w-full max-w-2xl max-h-[88vh] flex flex-col apple-glass text-foreground border border-border/70 rounded-xl shadow-apple-popover overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-3 border-b border-border/40 space-y-3 bg-surface/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-secondary flex items-center justify-center border border-border/60 text-foreground shrink-0">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="14" x="2" y="5" rx="2.5" />
                  <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 14h10" />
                </svg>
              </div>
              <div>
                <h2
                  id="shortcut-guide-title"
                  className="text-base font-semibold text-foreground tracking-[-0.02em]"
                >
                  Keyboard shortcuts guide
                </h2>
                <p className="text-[12px] text-muted-foreground">
                  Quick reference for keyboard navigation and actions
                </p>
              </div>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary/80 rounded-lg transition-colors cursor-pointer"
              aria-label="Close shortcuts guide"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <ShortcutFilterBar
            searchInputRef={searchInputRef}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search shortcuts... (e.g. j, move, select, focus)"
            categories={CATEGORIES.map((cat) => ({ key: cat.key, label: cat.title }))}
            activeCategory={activeCategory}
            onCategoryChange={setActiveCategory}
            counts={categoryCounts}
            layout="stacked"
          />
        </div>

        {/* Shortcuts List Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {filteredShortcuts.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <p className="text-sm font-medium text-foreground">No shortcuts found</p>
              <p className="text-xs text-muted-foreground">
                No shortcut matches &ldquo;{searchQuery}&rdquo;. Try another search term.
              </p>
            </div>
          ) : (
            groupedSections.map((section) => (
              <div key={section.key} className="space-y-2">
                <ShortcutSectionHeader
                  title={section.title}
                  count={section.items.length}
                  uppercase
                />

                <div className="space-y-1">
                  {section.items.map((item) => (
                    <ShortcutRow key={item.id} label={item.label} description={item.description}>
                      <ShortcutComboList combos={item.combos} size="compact" />
                    </ShortcutRow>
                  ))}
                </div>

                {/* Optional callout for global hotkeys */}
                {section.key === 'global' && onOpenCustomize && (
                  <div className="mt-3 p-3 rounded-lg bg-secondary/30 border border-border/40 flex items-center justify-between gap-3">
                    <div className="text-[11px] text-muted-foreground">
                      Want to change these system-wide hotkeys? Customize them in Settings.
                    </div>
                    <button
                      type="button"
                      onClick={onOpenCustomize}
                      className="px-2.5 py-1 text-[11px] font-semibold text-primary hover:text-primary/80 hover:bg-secondary rounded-md border border-border/60 transition-colors shrink-0 cursor-pointer"
                    >
                      Customize in Settings →
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-border/40 bg-surface/40 flex flex-wrap justify-between items-center gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span>
              Press{' '}
              <kbd className="font-mono font-semibold bg-secondary/80 px-1 py-0.5 rounded border border-border/60 text-[10px]">
                ?
              </kbd>{' '}
              or{' '}
              <kbd className="font-mono font-semibold bg-secondary/80 px-1 py-0.5 rounded border border-border/60 text-[10px]">
                {isMac ? '⌘' : 'Ctrl'} + /
              </kbd>{' '}
              anytime to open this guide
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span>
              Press{' '}
              <kbd className="font-mono font-semibold bg-secondary/80 px-1 py-0.5 rounded border border-border/60 text-[10px]">
                Esc
              </kbd>{' '}
              to close
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
