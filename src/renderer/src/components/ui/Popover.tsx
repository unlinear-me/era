import type React from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'

interface PopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  label: string
  /** Called for Escape and for clicks elsewhere. */
  onDismiss: (reason: 'escape' | 'outside') => void
  children: React.ReactNode
  className?: string
}

const MARGIN = 8
const TITLE_BAR = 40

/** A floating panel next to its trigger. Tab stays inside it; Escape dismisses it. */
export function Popover({
  anchorRef,
  label,
  onDismiss,
  children,
  className
}: PopoverProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const onDismissRef = useRef(onDismiss)

  useLayoutEffect(() => {
    onDismissRef.current = onDismiss
  })

  // Place it below the trigger, above it when there is more room there, and keep it on screen
  useLayoutEffect(() => {
    const panel = panelRef.current
    const anchor = anchorRef.current
    if (!panel || !anchor) return
    const place = (): void => {
      const a = anchor.getBoundingClientRect()
      const { offsetWidth: w, offsetHeight: h } = panel
      // A small overlap with the trigger is better than covering the form above it
      const fitsBelow = a.bottom + 6 + h <= window.innerHeight - MARGIN + 40
      const fitsAbove = a.top - 6 - h >= TITLE_BAR
      const wanted = fitsBelow || !fitsAbove ? a.bottom + 6 : a.top - 6 - h
      setPos({
        left: Math.max(MARGIN, Math.min(a.left, window.innerWidth - w - MARGIN)),
        top: Math.max(TITLE_BAR, Math.min(wanted, window.innerHeight - h - MARGIN))
      })
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchorRef])

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent): void => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onDismissRef.current('outside')
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [anchorRef])

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    // Ctrl+Enter still reaches the form; everything else is the panel's own business
    if (!((e.ctrlKey || e.metaKey) && e.key === 'Enter')) e.stopPropagation()

    if (e.key === 'Escape') {
      e.preventDefault()
      onDismiss('escape')
    } else if (e.key === 'Tab') {
      const stops = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>('input, button') ?? []
      ).filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled)
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1]
      if (document.activeElement === edge) {
        e.preventDefault()
        ;(e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus()
      }
    }
  }

  return createPortal(
    <div
      ref={panelRef}
      data-portal=""
      role="dialog"
      aria-label={label}
      onKeyDown={handleKeyDown}
      style={
        {
          left: pos?.left ?? 0,
          top: pos?.top ?? 0,
          opacity: pos ? 1 : 0,
          WebkitAppRegion: 'no-drag'
        } as React.CSSProperties
      }
      className={cn('apple-glass fixed z-9999 rounded-xl text-[14px] text-foreground', className)}
    >
      {children}
    </div>,
    document.body
  )
}
