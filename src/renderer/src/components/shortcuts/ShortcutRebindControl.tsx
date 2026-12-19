import type React from 'react'
import { DEFAULT_SHORTCUTS, formatAcceleratorForDisplay } from '@shared/shortcuts'
import { ShortcutKeycaps } from './ShortcutModalShared'

export interface ShortcutRebindControlProps {
  id: string
  label: string
  keys: string[]
  isMac: boolean
  isEditing: boolean
  isCustomized: boolean
  isDisabled: boolean
  heldModifiers: string[]
  needsModifier: boolean
  conflictInfo: { hasConflict: boolean; conflictingLabel?: string } | null
  onStartEdit: () => void
  onCancelEdit: () => void
  onReset: () => void
  onDisable: () => void
}

export function ShortcutRebindControl({
  id,
  label,
  keys,
  isMac,
  isEditing,
  isCustomized,
  isDisabled,
  heldModifiers,
  needsModifier,
  conflictInfo,
  onStartEdit,
  onCancelEdit,
  onReset,
  onDisable
}: ShortcutRebindControlProps): React.JSX.Element {
  if (isEditing) {
    return (
      <div className="flex flex-col items-end gap-1 shrink-0">
        <div
          role="status"
          aria-live="polite"
          className="relative flex items-center justify-between min-w-52.5 px-3.5 py-2 rounded-xl border-2 border-primary bg-primary/10 animate-pulse"
        >
          <div className="flex items-center gap-2 select-none">
            {heldModifiers.length > 0 ? (
              <div className="flex items-center gap-1">
                <ShortcutKeycaps keys={heldModifiers} showPlus variant="accent" />
                <span className="text-xs text-primary font-bold animate-pulse">+ ...</span>
              </div>
            ) : (
              <span className="text-[12px] font-bold text-primary">Press keys...</span>
            )}
          </div>

          <button
            type="button"
            onClick={onCancelEdit}
            className="ml-2 text-[12px] text-muted-foreground hover:text-foreground hover:bg-secondary/80 px-1.5 py-0.5 rounded cursor-pointer transition-colors"
            title="Cancel (Esc)"
            aria-label="Cancel recording"
          >
            Esc
          </button>
        </div>

        <div className="text-[12px] text-muted-foreground flex items-center gap-1.5 px-0.5">
          <span>Esc to cancel</span>
          <span>·</span>
          <span>Del to disable</span>
        </div>

        {needsModifier && (
          <div role="alert" className="text-[12px] font-medium text-apple-red">
            Hold {isMac ? '⌘ or ⌥' : 'Ctrl or Alt'} with the key
          </div>
        )}
        {conflictInfo?.hasConflict && (
          <div className="text-[12px] text-apple-red bg-apple-red/10 px-2 py-1 rounded-md border border-apple-red/30 font-medium animate-in fade-in">
            ⚠️ Collides with &ldquo;{conflictInfo.conflictingLabel}&rdquo;
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={onStartEdit}
        className={`group relative flex items-center justify-center min-w-35 px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
          isDisabled
            ? 'bg-muted/15 border-dashed border-border/80 hover:border-primary/60 hover:bg-muted/25 text-muted-foreground'
            : 'bg-surface/80 hover:bg-secondary/90 border-border/80 hover:border-primary/60 hover:shadow-apple-subtle hover:scale-[1.02] active:scale-[0.98]'
        }`}
        title={`Click to rebind shortcut for ${label}`}
        aria-label={`Rebind shortcut for ${label}`}
      >
        {isDisabled ? (
          <span className="text-[12px] italic text-muted-foreground select-none">Disabled</span>
        ) : (
          <ShortcutKeycaps
            keys={keys}
            showPlus
            keyClassName="group-hover:border-primary/50 transition-all"
          />
        )}
      </button>

      {isCustomized && (
        <button
          type="button"
          onClick={onReset}
          className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg border border-transparent hover:border-border/60 transition-all cursor-pointer"
          title={`Reset ${label} to default (${formatAcceleratorForDisplay(DEFAULT_SHORTCUTS[id], isMac).join('+')})`}
          aria-label={`Reset ${label} to default`}
        >
          ↺
        </button>
      )}

      {!isDisabled && (
        <button
          type="button"
          onClick={onDisable}
          className="p-1.5 text-muted-foreground hover:text-apple-red hover:bg-apple-red/10 rounded-lg border border-transparent hover:border-apple-red/20 transition-all cursor-pointer"
          title={`Disable shortcut for ${label}`}
          aria-label={`Disable shortcut for ${label}`}
        >
          ✕
        </button>
      )}
    </div>
  )
}
