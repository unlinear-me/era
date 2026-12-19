import type React from 'react'
import { cn } from '@/lib/utils'
import { type COLUMNS, type ColumnId } from './types'

export interface KanbanCollapsedColumnProps {
  col: (typeof COLUMNS)[number]
  colShortcut: string
  isHovering: boolean
  isValidTarget: boolean
  registerRef: (el: HTMLElement | null) => void
  onExpand: (colId: ColumnId) => void
}

export function KanbanCollapsedColumn({
  col,
  colShortcut,
  isHovering,
  isValidTarget,
  registerRef,
  onExpand
}: KanbanCollapsedColumnProps): React.JSX.Element {
  return (
    <div className="w-[46px] md:w-[50px] shrink-0 flex flex-col min-h-0 select-none transition-all duration-300 ease-in-out">
      <section
        ref={registerRef}
        data-column-surface="true"
        data-column={col.id}
        onClick={() => onExpand(col.id)}
        className={cn(
          'flex-1 min-h-0 rounded-xl border border-transparent bg-surface hover:bg-secondary',
          'flex flex-col items-center justify-between py-3 px-1 transition-all duration-200 cursor-pointer group relative overflow-hidden select-none',
          isHovering && `bg-surface ring-2 ${col.hoverRing} border-transparent shadow-md`,
          isValidTarget && !isHovering && 'border-dashed border-border/80'
        )}
        title={`Click to expand ${col.label} (${colShortcut})`}
      >
        <div className="flex flex-col items-center pt-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onExpand(col.id)
            }}
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/80 border border-transparent hover:border-border/60 transition-colors"
            title={`Expand ${col.label} (${colShortcut})`}
            aria-label={`Expand ${col.label}`}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {col.id === 'done' ? <path d="m15 18-6-6 6-6" /> : <path d="m9 18 6-6-6-6" />}
            </svg>
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center py-4 my-auto">
          {isHovering ? (
            <div className="flex flex-col items-center gap-2 animate-in fade-in zoom-in-95 duration-150">
              <div
                className={cn(
                  'p-1.5 rounded-full ring-2 shadow-sm animate-bounce',
                  col.accent,
                  'text-white'
                )}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="7 13 12 18 17 13" />
                  <line x1="12" y1="6" x2="12" y2="18" />
                </svg>
              </div>
              <span
                style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                className="text-[12px] font-bold text-foreground whitespace-nowrap"
              >
                Drop to {col.label}
              </span>
            </div>
          ) : (
            <span
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
              className="text-[12px] font-semibold text-muted-foreground group-hover:text-foreground transition-colors select-none"
            >
              {col.label}
            </span>
          )}
        </div>

        <div className="flex flex-col items-center gap-1 pb-1">
          <span className="text-[12px] text-muted-foreground select-none">{colShortcut}</span>
        </div>
      </section>
    </div>
  )
}
