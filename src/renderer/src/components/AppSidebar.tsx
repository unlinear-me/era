import type React from 'react'
import { memo } from 'react'
import { EraLogo } from './EraLogo'
import { TabsList, TabsTrigger } from './ui/tabs'
import { Icon, type IconName } from './ui/icon'
import { cn } from '../lib/utils'

const NAV_ITEMS: { value: string; label: string; icon: IconName }[] = [
  { value: 'today', label: 'Today', icon: 'today' },
  { value: 'goals', label: 'Planner', icon: 'planner' },
  { value: 'horizons', label: 'Horizons', icon: 'horizons' },
  { value: 'still-known', label: 'Still known', icon: 'learning' },
  { value: 'review', label: 'Review', icon: 'review' },
  { value: 'settings', label: 'Settings', icon: 'settings' }
]

export const AppSidebar = memo(function AppSidebar({
  isMac,
  onOpenSearch
}: {
  isMac: boolean
  onOpenSearch: () => void
}): React.JSX.Element {
  return (
    <aside
      className={cn(
        'flex w-16 shrink-0 flex-col bg-sidebar px-2.5 pb-3 lg:w-52',
        isMac ? 'pt-12' : 'pt-4'
      )}
    >
      <div className="mb-6 flex h-8 items-center justify-center gap-2.5 lg:justify-start lg:px-2">
        <EraLogo size={26} variant="tile" />
        <span className="hidden text-[16px] font-semibold tracking-[-0.02em] text-foreground lg:inline">
          era
        </span>
      </div>

      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search"
        title={`Search (${isMac ? '⌘K' : 'Ctrl+K'})`}
        className="relative z-30 mb-3 flex h-9 shrink-0 cursor-pointer items-center justify-center gap-3 rounded-lg bg-foreground/5 px-2.5 text-[14px] text-muted-foreground transition-colors hover:bg-foreground/8 hover:text-foreground lg:justify-start"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <Icon name="search" size={16} />
        <span className="hidden flex-1 text-left lg:inline">Search</span>
        <kbd className="hidden font-sans text-[12px] lg:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      <TabsList
        aria-label="Main navigation"
        className="relative z-30 flex h-auto min-h-0 flex-1 flex-col items-stretch justify-start gap-1 rounded-none border-0 bg-transparent p-0 shadow-none backdrop-blur-none dark:bg-transparent"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {NAV_ITEMS.map(({ value, label, icon }) => (
          <TabsTrigger
            key={value}
            value={value}
            aria-label={label}
            title={label}
            className={cn(
              'h-9 w-full cursor-pointer justify-center gap-3 rounded-lg px-2.5 text-[14px] hover:bg-foreground/5 focus-visible:outline-2 lg:justify-start',
              'data-[state=active]:bg-foreground/8 data-[state=active]:font-medium data-[state=active]:shadow-none data-[state=active]:ring-0',
              value === 'settings' && 'mt-auto'
            )}
          >
            <Icon name={icon} size={18} />
            <span className="hidden lg:inline">{label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </aside>
  )
})
