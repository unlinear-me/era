import type React from 'react'
import { cn } from '../../lib/utils'

/** A key hint, sized to sit inside buttons and rows. */
export function Kbd({
  children,
  className
}: {
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-current/15 px-1 font-sans text-[11px] leading-none opacity-70',
        className
      )}
    >
      {children}
    </kbd>
  )
}
