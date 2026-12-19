import type React from 'react'
import { cn } from '../../lib/utils'
import { getGroupTheme } from '../../lib/groupTheme'
import type { ColumnId, ColumnDef, DragState } from './types'

/**
 * Drop target indicator banner displayed when dragging an entire group over a column.
 */
export function GoalsGroupTransferBanner({
  drag,
  col,
  hoverColumn
}: {
  drag: DragState | null
  col: ColumnDef
  hoverColumn: ColumnId | null
}): React.JSX.Element | null {
  if (!drag?.active || drag.type !== 'group' || col.id === drag.sourceCol) {
    return null
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-dashed p-2.5 text-center transition-all duration-150 animate-in fade-in flex items-center justify-center gap-2 mb-2 select-none',
        hoverColumn === col.id
          ? 'border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/50 text-sky-600 dark:text-sky-300 scale-[1.01] shadow-xs'
          : 'border-border/70 bg-surface/40 text-muted-foreground'
      )}
    >
      <span
        className={cn(
          'h-2 w-2 rounded-full shrink-0',
          drag.payload.groupColor ? getGroupTheme(drag.payload.groupColor).dotClass : 'bg-primary'
        )}
      />
      <span className="text-[12px] font-semibold truncate">
        Drop to transfer all {drag.payload.count} tasks of &ldquo;
        {drag.payload.title}&rdquo; to {col.label}
      </span>
    </div>
  )
}
