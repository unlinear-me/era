import type React from 'react'
import { formatPeriodLabel } from '@shared/horizonPeriod'
import { HORIZON_LABELS, type HorizonGoal } from '@shared/types/horizonGoal'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'

export interface HorizonTrashDrawerProps {
  isOpen: boolean
  items: HorizonGoal[]
  onClose: () => void
  onRestore: (goalId: string) => Promise<void>
  onHardDelete: (goalId: string) => Promise<void>
}

export function HorizonTrashDrawer({
  isOpen,
  items,
  onClose,
  onRestore,
  onHardDelete
}: HorizonTrashDrawerProps): React.JSX.Element | null {
  if (!isOpen) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Horizon goals trash"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="apple-glass flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border/70 text-foreground shadow-apple-popover">
        <div className="flex items-center justify-between border-b border-border/50 px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold">Horizon goals trash</h2>
            <p className="text-[12px] text-muted-foreground">
              Restore deleted goals or remove them permanently
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trash"
            className="cursor-pointer rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="custom-scrollbar flex-1 space-y-2 overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-muted-foreground">
              No deleted horizon goals.
            </p>
          ) : (
            items.map((goal) => (
              <div
                key={goal.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-surface/50 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-foreground">
                    {goal.title}
                  </div>
                  <div className="text-[12px] text-muted-foreground">
                    {HORIZON_LABELS[goal.horizon]} ·{' '}
                    {formatPeriodLabel(goal.horizon, goal.periodKey)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void onRestore(goal.id)}
                    className="h-7 text-[12px]"
                  >
                    Restore
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void onHardDelete(goal.id)}
                    className="h-7 text-[12px] text-apple-red hover:bg-apple-red/10 hover:text-apple-red"
                  >
                    Delete forever
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
