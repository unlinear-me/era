import React from 'react'

export interface ShortcutCategoryOption<T extends string = string> {
  key: T
  label: string
}

export interface ShortcutKeycapsProps {
  keys: string[]
  showPlus?: boolean
  size?: 'default' | 'compact'
  variant?: 'default' | 'accent'
  keyClassName?: string
}

export function ShortcutKeycaps({
  keys,
  showPlus = false,
  size = 'default',
  variant = 'default',
  keyClassName = ''
}: ShortcutKeycapsProps): React.JSX.Element {
  const kbdBase =
    variant === 'accent'
      ? 'px-2 py-0.5 text-[12px] font-bold bg-primary text-primary-foreground rounded-md'
      : size === 'compact'
        ? 'inline-flex items-center justify-center min-w-[1.6rem] h-6 px-1.5 text-[11px] font-semibold rounded-md bg-secondary/80 text-foreground border border-border/80 shadow-xs font-mono'
        : 'inline-flex items-center justify-center min-w-[1.6rem] h-6 px-2 text-[12px] font-bold rounded-lg bg-background text-foreground border border-border/80'

  const plusClass =
    variant === 'accent'
      ? 'text-[12px] text-primary font-bold'
      : 'text-[12px] text-muted-foreground font-semibold'

  return (
    <div className="flex items-center gap-1 select-none">
      {keys.map((key, idx) => (
        <React.Fragment key={`${key}-${idx}`}>
          {showPlus && idx > 0 && <span className={plusClass}>+</span>}
          <kbd className={`${kbdBase} ${keyClassName}`}>{key}</kbd>
        </React.Fragment>
      ))}
    </div>
  )
}

export interface ShortcutComboListProps {
  combos: string[][]
  size?: 'default' | 'compact'
}

export function ShortcutComboList({
  combos,
  size = 'compact'
}: ShortcutComboListProps): React.JSX.Element {
  return (
    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
      {combos.map((combo, comboIdx) => (
        <React.Fragment key={comboIdx}>
          {comboIdx > 0 && (
            <span className="text-[10px] text-muted-foreground font-medium px-0.5">or</span>
          )}
          <ShortcutKeycaps keys={combo} size={size} />
        </React.Fragment>
      ))}
    </div>
  )
}

export interface ShortcutFilterBarProps<T extends string> {
  searchInputRef?: React.RefObject<HTMLInputElement | null>
  searchQuery: string
  onSearchChange: (value: string) => void
  searchPlaceholder: string
  searchAriaLabel?: string
  categories: ShortcutCategoryOption<T>[]
  activeCategory: T
  onCategoryChange: (category: T) => void
  counts: Record<string, number>
  layout?: 'inline' | 'stacked'
}

export function ShortcutFilterBar<T extends string>({
  searchInputRef,
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel = 'Filter shortcuts',
  categories,
  activeCategory,
  onCategoryChange,
  counts,
  layout = 'inline'
}: ShortcutFilterBarProps<T>): React.JSX.Element {
  const isStacked = layout === 'stacked'

  return (
    <div
      className={
        isStacked
          ? 'space-y-3'
          : 'flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-0.5'
      }
    >
      <div className={isStacked ? 'relative' : 'relative flex-1'}>
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className={
            isStacked
              ? 'w-full pl-9 pr-8 py-1.5 text-xs bg-secondary/40 focus:bg-secondary/80 border border-border/50 rounded-lg placeholder:text-muted-foreground/60 text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40 transition-all'
              : 'w-full pl-8.5 pr-8 py-1.5 text-xs bg-secondary/60 hover:bg-secondary/80 focus:bg-secondary border border-border/60 focus:border-ring rounded-lg text-foreground placeholder:text-muted-foreground/75 outline-none transition-all'
          }
          aria-label={searchAriaLabel}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
            title="Clear search"
            aria-label="Clear search query"
          >
            ✕
          </button>
        )}
      </div>

      <div
        className={`flex items-center overflow-x-auto pb-0.5 ${
          isStacked ? 'gap-1.5 no-scrollbar' : 'gap-1 custom-scrollbar'
        }`}
        role="tablist"
        aria-label="Shortcut categories"
      >
        {categories.map((cat) => {
          const count = counts[cat.key] || 0
          const isSelected = activeCategory === cat.key
          return (
            <button
              key={cat.key}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onCategoryChange(cat.key)}
              className={`flex items-center gap-1.5 px-2.5 py-1 font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                isStacked ? 'text-[11px] rounded-md' : 'text-[12px] rounded-lg'
              } ${
                isSelected
                  ? 'bg-foreground text-background font-semibold'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`${isStacked ? 'text-[10px] px-1.5' : 'text-[12px] px-1'} py-0.2 rounded-full ${
                  isSelected
                    ? 'bg-background/25 text-background'
                    : 'bg-secondary text-muted-foreground'
                }`}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export interface ShortcutSectionHeaderProps {
  title: string
  count?: number
  uppercase?: boolean
}

export function ShortcutSectionHeader({
  title,
  count,
  uppercase = false
}: ShortcutSectionHeaderProps): React.JSX.Element {
  return (
    <div
      className={`flex items-center justify-between border-b ${
        uppercase ? 'pb-1.5 border-border/30' : 'pb-1 border-border/40'
      }`}
    >
      <h3
        className={
          uppercase
            ? 'text-xs font-semibold text-foreground/80 uppercase tracking-wider'
            : 'text-xs font-semibold text-foreground tracking-[-0.01em]'
        }
      >
        {title}
      </h3>
      {count !== undefined && (
        <span className="text-[11px] text-muted-foreground">
          {count} {count === 1 ? 'shortcut' : 'shortcuts'}
        </span>
      )}
    </div>
  )
}

export interface ShortcutRowProps {
  label: string
  description: string
  badges?: React.ReactNode
  variant?: 'card' | 'compact'
  highlighted?: boolean
  children: React.ReactNode
}

export function ShortcutRow({
  label,
  description,
  badges,
  variant = 'compact',
  highlighted = false,
  children
}: ShortcutRowProps): React.JSX.Element {
  const isCard = variant === 'card'
  const containerClass = isCard
    ? `group flex items-center justify-between p-3 rounded-xl transition-all gap-3 ${
        highlighted
          ? 'bg-surface border-2 border-primary shadow-apple-popover ring-1 ring-primary/20'
          : 'bg-surface/40 hover:bg-surface/80 border border-border/40 hover:border-border/80'
      }`
    : 'flex items-center justify-between gap-4 p-2 rounded-lg hover:bg-secondary/30 transition-colors'

  return (
    <div className={containerClass}>
      <div className={isCard ? 'min-w-0 flex-1 space-y-0.5' : 'min-w-0 pr-2'}>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={
              isCard
                ? 'text-[13px] font-semibold text-foreground tracking-[-0.01em]'
                : 'text-xs font-medium text-foreground'
            }
          >
            {label}
          </span>
          {badges}
        </div>
        <div
          className={
            isCard
              ? 'text-[12px] text-muted-foreground leading-snug'
              : 'text-[11px] text-muted-foreground line-clamp-1'
          }
        >
          {description}
        </div>
      </div>

      {children}
    </div>
  )
}
