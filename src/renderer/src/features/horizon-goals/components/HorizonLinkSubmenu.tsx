import type React from 'react'
import { Icon } from '@/components/ui/icon'
import { HorizonLinkPicker } from './HorizonLinkPicker'

export interface HorizonLinkSubmenuProps {
  isOpen: boolean
  selectedId?: string
  onToggle: () => void
  onSelect: (horizonGoalId: string | null) => void
}

export function HorizonLinkSubmenu({
  isOpen,
  selectedId,
  onToggle,
  onSelect
}: HorizonLinkSubmenuProps): React.JSX.Element {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
      >
        <div className="flex items-center gap-2">
          <Icon name="horizons" size={13} />
          <span className="font-medium">
            {selectedId ? 'Change horizon goal' : 'Link to horizon goal'}
          </span>
        </div>
        <span className="text-[12px] text-muted-foreground">{isOpen ? '▾' : '›'}</span>
      </button>

      {isOpen && (
        <div className="mt-1 mb-1">
          <HorizonLinkPicker selectedId={selectedId} onSelect={onSelect} />
        </div>
      )}
    </div>
  )
}
