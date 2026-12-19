import type React from 'react'
import { useEffect, useState } from 'react'
import { cn, formatTime } from '../../lib/utils'

export type PromptTone = 'focus' | 'break' | 'check-in'

const toneDot: Record<PromptTone, string> = {
  focus: 'bg-apple-green',
  break: 'bg-apple-red',
  'check-in': 'bg-apple-blue'
}

function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

function formatSpan(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60000))
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

export function PromptHeader({
  tone,
  label,
  startedAt,
  away
}: {
  tone: PromptTone
  label: string
  startedAt?: string
  away?: boolean
}): React.JSX.Element {
  const now = useMinuteTick()
  const startMs = startedAt ? Date.parse(startedAt) : NaN

  return (
    <div className="flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
      <div className="flex min-w-0 items-center gap-2">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          {away && (
            <span
              className={cn('absolute inset-0 animate-ping rounded-full opacity-60', toneDot[tone])}
            />
          )}
          <span className={cn('relative h-2 w-2 rounded-full', toneDot[tone])} />
        </span>
        <span className="truncate font-medium">{label}</span>
      </div>
      {!away && (
        <span className="shrink-0 tabular-nums">
          {formatTime(startedAt, '--')} – now
          {Number.isFinite(startMs) && now - startMs >= 60_000 && (
            <span className="ml-1.5 font-medium text-foreground/80">
              {formatSpan(now - startMs)}
            </span>
          )}
        </span>
      )}
    </div>
  )
}

export const primaryButtonClass =
  'flex h-8 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg bg-primary pl-3 pr-2 text-[12px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'

export const ghostButtonClass =
  '-ml-2 flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-[12px] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-40'

export function SaveError(): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-apple-red/10 px-2.5 py-2 text-[12px] text-apple-red">
      Couldn&apos;t save. Try again.
    </div>
  )
}
