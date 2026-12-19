import type React from 'react'
import { useRef, useState, useCallback, useEffect, useMemo } from 'react'
import { type Task } from '@shared/types/task'
import { Popover } from '../ui/Popover'
import { cn } from '../../lib/utils'
import {
  getGroupTheme,
  getPreferredGroupColor,
  getRandomUnusedColor,
  type GroupColorId
} from '../../lib/groupTheme'
import type { ColumnId, SortOption } from './types'
import {
  buildGroupStripItems,
  type ExistingGroup,
  type GroupCounts,
  type GroupStripItem
} from './groupStrip'
import { GoalsSortMenu } from './GoalsSortMenu'

interface GoalsToolbarProps {
  selectedGroupFilter: string
  setSelectedGroupFilter: (filter: string) => void
  existingGroups: ExistingGroup[]
  groupCounts: GroupCounts
  groupByTag: boolean
  setGroupByTag: (fn: (prev: boolean) => boolean) => void
  sortOption: SortOption
  setSortOption: (opt: SortOption) => void
  dailyGoals: Task[]
  onOpenGroupMenu: (menu: {
    groupTag: string
    sourceCol: ColumnId
    goals: Task[]
    isUntagged: boolean
    x: number
    y: number
  }) => void
  onOpenEditGroupModal: (modal: {
    groupTag: string
    newTag: string
    color: GroupColorId
    taskCount: number
    isNewGroup: boolean
  }) => void
  onOpenShortcuts: () => void
  onOpenTrash?: () => void
}

export function GoalsToolbar({
  selectedGroupFilter,
  setSelectedGroupFilter,
  existingGroups,
  groupCounts,
  groupByTag,
  setGroupByTag,
  sortOption,
  setSortOption,
  dailyGoals,
  onOpenGroupMenu,
  onOpenEditGroupModal,
  onOpenShortcuts,
  onOpenTrash
}: GoalsToolbarProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  const pillRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const [showOverflowMenu, setShowOverflowMenu] = useState(false)
  const [overflowQuery, setOverflowQuery] = useState('')

  const stripItems = useMemo(
    () => buildGroupStripItems(existingGroups, groupCounts),
    [existingGroups, groupCounts]
  )
  const stripSignature = useMemo(
    () => stripItems.map((item) => `${item.key}:${item.count}`).join('|'),
    [stripItems]
  )

  const filteredOverflowItems = useMemo(() => {
    const needle = overflowQuery.trim().toLowerCase()
    if (!needle) return stripItems
    return stripItems.filter((item) => item.tag.toLowerCase().includes(needle))
  }, [stripItems, overflowQuery])

  const checkScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const left = el.scrollLeft > 4
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    setCanScrollLeft(left)
    setCanScrollRight(right)
    if (!left && !right) {
      setShowOverflowMenu(false)
    }
  }, [])

  useEffect(() => {
    checkScroll()
    const el = scrollRef.current
    if (!el) return

    const observer = new ResizeObserver(() => checkScroll())
    observer.observe(el)
    window.addEventListener('resize', checkScroll)

    const rafId = requestAnimationFrame(checkScroll)
    const timer = setTimeout(checkScroll, 100)

    return () => {
      cancelAnimationFrame(rafId)
      clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('resize', checkScroll)
    }
  }, [checkScroll, stripSignature])

  useEffect(() => {
    if (selectedGroupFilter === 'all') return
    const key =
      selectedGroupFilter === '__untagged__' ? '__untagged__' : selectedGroupFilter.toLowerCase()
    const pill = pillRefs.current.get(key)
    if (!pill) return

    const rafId = requestAnimationFrame(() => {
      pill.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    })
    const timer = setTimeout(checkScroll, 220)
    return () => {
      cancelAnimationFrame(rafId)
      clearTimeout(timer)
    }
  }, [selectedGroupFilter, stripSignature, checkScroll])

  // Map vertical mouse wheel to horizontal scroll
  const handleWheel = (e: React.WheelEvent): void => {
    if (e.deltaY !== 0 && scrollRef.current) {
      scrollRef.current.scrollLeft += e.deltaY
      checkScroll()
    }
  }

  const scrollBy = (offset: number): void => {
    scrollRef.current?.scrollBy({ left: offset, behavior: 'smooth' })
    setTimeout(checkScroll, 220)
  }

  const isStripItemSelected = (item: GroupStripItem): boolean => {
    if (item.kind === 'untagged') return selectedGroupFilter === '__untagged__'
    return selectedGroupFilter.toLowerCase() === item.key
  }

  const toggleStripFilter = (item: GroupStripItem): void => {
    const target = item.kind === 'untagged' ? '__untagged__' : item.tag
    setSelectedGroupFilter(isStripItemSelected(item) ? 'all' : target)
  }

  const openContextMenuForItem = (e: React.MouseEvent, item: GroupStripItem): void => {
    e.preventDefault()
    e.stopPropagation()
    const menuWidth = 240
    const menuHeight = 280
    const x = Math.max(8, Math.min(e.clientX, window.innerWidth - menuWidth - 8))
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuHeight - 8))
    const isUntagged = item.kind === 'untagged'
    const matchingGoals = dailyGoals.filter((goal) => {
      const tag = goal.groupTag?.trim()
      if (isUntagged) return !tag || tag.toLowerCase() === 'untagged'
      return Boolean(tag && tag.toLowerCase() === item.key)
    })
    setShowOverflowMenu(false)
    onOpenGroupMenu({
      groupTag: item.tag,
      sourceCol: 'planned',
      goals: matchingGoals,
      isUntagged,
      x,
      y
    })
  }

  const isOverflowing = canScrollLeft || canScrollRight

  return (
    <div className="flex flex-col gap-3 w-full min-w-0">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-foreground">Planner</h1>
        {/* Right: View Mode Toggle, Custom Sort Dropdown & Shortcuts */}
        <div className="flex shrink-0 items-center gap-1">
          {existingGroups.length > 0 && (
            <button
              type="button"
              onClick={() => setGroupByTag((v) => !v)}
              className={cn(
                'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[13px] transition-colors whitespace-nowrap cursor-pointer',
                groupByTag
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
              )}
              aria-pressed={groupByTag}
              title={
                groupByTag
                  ? 'Tasks are grouped by tag (click to ungroup)'
                  : 'Tasks are ungrouped (click to group by tag)'
              }
            >
              {groupByTag ? (
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0"
                >
                  <rect width="7" height="7" x="3" y="3" rx="1.5" />
                  <rect width="7" height="7" x="14" y="3" rx="1.5" />
                  <rect width="7" height="7" x="14" y="14" rx="1.5" />
                  <rect width="7" height="7" x="3" y="14" rx="1.5" />
                </svg>
              ) : (
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0"
                >
                  <line x1="9" x2="21" y1="6" y2="6" />
                  <line x1="9" x2="21" y1="12" y2="12" />
                  <line x1="9" x2="21" y1="18" y2="18" />
                  <circle cx="4.5" cy="6" r="1.5" fill="currentColor" stroke="none" />
                  <circle cx="4.5" cy="12" r="1.5" fill="currentColor" stroke="none" />
                  <circle cx="4.5" cy="18" r="1.5" fill="currentColor" stroke="none" />
                </svg>
              )}
              <span>{'Group by tag'}</span>
            </button>
          )}

          {/* Custom Styled Sort Dropdown Menu */}
          <GoalsSortMenu sortOption={sortOption} setSortOption={setSortOption} />

          {/* Keyboard Shortcuts Trigger Button */}
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-muted-foreground"
            >
              <rect width="20" height="14" x="2" y="5" rx="2.5" />
              <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 14h10" />
            </svg>
          </button>

          {/* Trash & Recovery Trigger Button */}
          {onOpenTrash && (
            <button
              type="button"
              onClick={onOpenTrash}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
              title="Trash and archived tasks"
              aria-label="Trash and archived tasks"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 text-muted-foreground"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Left: Group Filter Pills & New Group */}
      <div className="flex items-center gap-1.5 min-w-0 relative -ml-2.5">
        <button
          type="button"
          onClick={() => setSelectedGroupFilter('all')}
          className={cn(
            'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[13px] font-medium transition-colors border shrink-0 cursor-pointer',
            selectedGroupFilter === 'all'
              ? 'bg-secondary text-foreground border-transparent'
              : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'
          )}
        >
          <span>All</span>
          <span className="tabular-nums text-muted-foreground">{groupCounts.total}</span>
        </button>

        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollBy(-180)}
            className="h-7 w-6 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer z-10"
            title="Scroll groups left"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={checkScroll}
          onWheel={handleWheel}
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth min-w-0"
        >
          {stripItems.map((item) => {
            const isSelected = isStripItemSelected(item)
            const theme =
              item.kind === 'group'
                ? getGroupTheme(item.color || getPreferredGroupColor(item.tag))
                : null

            return (
              <button
                key={item.key}
                ref={(el) => {
                  if (el) pillRefs.current.set(item.key, el)
                  else pillRefs.current.delete(item.key)
                }}
                type="button"
                onClick={() => toggleStripFilter(item)}
                onContextMenu={(e) => openContextMenuForItem(e, item)}
                title={
                  item.kind === 'untagged'
                    ? 'Filter by Untagged · Right-click for options'
                    : `Filter by "${item.tag}" · Right-click to edit or delete group`
                }
                className={cn(
                  'flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[13px] font-medium transition-colors border shrink-0 cursor-pointer',
                  isSelected
                    ? 'bg-secondary text-foreground border-transparent'
                    : 'border-transparent text-muted-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                {theme && <span className={cn('h-2 w-2 rounded-full shrink-0', theme.dotClass)} />}
                <span className="max-w-[140px] truncate">{item.tag}</span>
                <span className="tabular-nums text-muted-foreground shrink-0">{item.count}</span>
              </button>
            )
          })}
        </div>

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollBy(180)}
            className="h-7 w-6 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer z-10"
            title="Scroll groups right"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        )}

        {isOverflowing && (
          <button
            ref={moreButtonRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={showOverflowMenu}
            onClick={() => {
              setOverflowQuery('')
              setShowOverflowMenu((prev) => !prev)
            }}
            title={`Browse all ${stripItems.length} groups`}
            className={cn(
              'h-7 px-2 rounded-md flex items-center gap-1 text-[12px] font-medium transition-colors shrink-0 cursor-pointer',
              showOverflowMenu
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            <span>More</span>
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn('transition-transform duration-150', showOverflowMenu && 'rotate-180')}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}

        {showOverflowMenu && (
          <Popover
            anchorRef={moreButtonRef}
            label="All groups"
            onDismiss={() => {
              setShowOverflowMenu(false)
              setOverflowQuery('')
            }}
            className="w-64 p-2"
          >
            {stripItems.length > 6 && (
              <input
                autoFocus
                value={overflowQuery}
                onChange={(e) => setOverflowQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredOverflowItems.length > 0) {
                    e.preventDefault()
                    toggleStripFilter(filteredOverflowItems[0])
                    setShowOverflowMenu(false)
                    setOverflowQuery('')
                  }
                }}
                aria-label="Filter groups"
                placeholder="Filter groups..."
                className="mb-1.5 h-8 w-full rounded-lg bg-surface px-2.5 text-[13px] outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-muted-foreground"
              />
            )}

            <div className="custom-scrollbar max-h-64 overflow-y-auto space-y-0.5">
              {filteredOverflowItems.map((item) => {
                const isSelected = isStripItemSelected(item)
                const theme =
                  item.kind === 'group'
                    ? getGroupTheme(item.color || getPreferredGroupColor(item.tag))
                    : null

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      toggleStripFilter(item)
                      setShowOverflowMenu(false)
                      setOverflowQuery('')
                    }}
                    onContextMenu={(e) => openContextMenuForItem(e, item)}
                    title={
                      item.kind === 'untagged'
                        ? 'Filter by Untagged · Right-click for options'
                        : `Filter by "${item.tag}" · Right-click to edit or delete group`
                    }
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors cursor-pointer text-left',
                      isSelected
                        ? 'bg-secondary text-foreground font-medium'
                        : 'text-foreground/90 hover:bg-secondary hover:text-foreground'
                    )}
                  >
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        theme ? theme.dotClass : 'border border-muted-foreground'
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.tag}</span>
                    <span className="tabular-nums text-[12px] text-muted-foreground shrink-0">
                      {item.count}
                    </span>
                    {isSelected && (
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="text-primary shrink-0"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                )
              })}
              {filteredOverflowItems.length === 0 && (
                <p className="px-2.5 py-2 text-[12px] text-muted-foreground">No matching groups</p>
              )}
            </div>
          </Popover>
        )}

        {/* Create new group button - compact, sleek, dashed border */}
        <button
          type="button"
          onClick={() => {
            const usedColors = existingGroups.map((g) => g.color)
            const randomColor = getRandomUnusedColor(usedColors)
            onOpenEditGroupModal({
              groupTag: '',
              newTag: '',
              color: randomColor,
              taskCount: 0,
              isNewGroup: true
            })
          }}
          title="Create a new group / category to organize tasks"
          className="h-8 px-2 flex items-center gap-1.5 rounded-lg text-[13px] hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer group"
        >
          <svg
            width="11"
            height="11"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-muted-foreground group-hover:text-foreground transition-colors"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span className="whitespace-nowrap">Group</span>
        </button>
      </div>
    </div>
  )
}
