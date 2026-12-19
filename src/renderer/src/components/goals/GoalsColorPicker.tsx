import { useEffect } from 'react'
import { GROUP_THEMES, getPreferredGroupColor, type GroupColorId } from '../../lib/groupTheme'
import { cn } from '../../lib/utils'

interface GoalsColorPickerProps {
  picker: { groupTag: string; x: number; y: number } | null
  onSelectColor: (groupTag: string, colorId: GroupColorId) => Promise<void>
  onClose?: () => void
}

export function GoalsColorPicker({
  picker,
  onSelectColor,
  onClose
}: GoalsColorPickerProps): React.JSX.Element | null {
  useEffect(() => {
    if (!picker) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [picker, onClose])

  if (!picker) return null

  const currentTagColor = getPreferredGroupColor(picker.groupTag)

  return (
    <>
      <div
        className="fixed inset-0 z-[9998]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault()
          onClose?.()
        }}
      />
      <div
        style={{ left: picker.x, top: picker.y }}
        className="fixed z-9999 w-[240px] rounded-xl border border-border/80 bg-popover p-2.5 shadow-apple-popover animate-in fade-in zoom-in-95 duration-100 select-none text-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pb-1.5 mb-1.5 border-b border-border/40">
          <span className="block font-semibold text-foreground text-[12px] truncate">
            {picker.groupTag}
          </span>
        </div>
        <div className="grid grid-cols-8 gap-1">
          {GROUP_THEMES.map((theme) => {
            const isSelected = currentTagColor === theme.id

            return (
              <button
                key={theme.id}
                type="button"
                aria-label={theme.name}
                onClick={async () => {
                  await onSelectColor(picker.groupTag, theme.id)
                  onClose?.()
                }}
                className={cn(
                  'relative h-6 w-6 rounded-md flex items-center justify-center transition-all cursor-pointer',
                  theme.headerBg,
                  theme.headerBorder,
                  isSelected
                    ? 'ring-2 ring-primary scale-110 shadow-xs'
                    : 'hover:scale-105 opacity-80 hover:opacity-100'
                )}
              >
                <span className={cn('h-3 w-3 rounded-full', theme.dotClass)} />
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
