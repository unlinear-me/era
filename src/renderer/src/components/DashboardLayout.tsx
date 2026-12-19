import { type ReactNode } from 'react'
import type React from 'react'
import { cn } from '../lib/utils'

interface PageShellProps {
  children: ReactNode
  className?: string
  ref?: React.Ref<HTMLDivElement>
}

export function PageShell({ children, className, ref }: PageShellProps): React.JSX.Element {
  return (
    <div
      ref={ref}
      className={cn(
        'mx-auto h-full w-full min-h-0 max-w-360 px-5 pb-5 pt-5 lg:px-8 lg:pt-6',
        className
      )}
    >
      {children}
    </div>
  )
}

interface PageHeaderProps {
  title: string
  action?: ReactNode
}

export function PageHeader({ title, action }: PageHeaderProps): React.JSX.Element {
  return (
    <header className="relative z-20 mb-4 flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="flex items-baseline gap-3">
        <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-foreground">{title}</h1>
      </div>
      {action}
    </header>
  )
}

interface SectionHeaderProps {
  title: string
  action?: ReactNode
}

export function SectionHeader({ title, action }: SectionHeaderProps): React.JSX.Element {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">{title}</h2>
      </div>
      {action}
    </div>
  )
}

interface EmptyStateProps {
  title: string
  description?: string
  icon?: ReactNode
  className?: string
  onClick?: () => void
}

export function EmptyState({
  title,
  description,
  icon,
  className,
  onClick
}: EmptyStateProps): React.JSX.Element {
  return (
    <div
      onClick={onClick}
      className={cn(
        'flex min-h-35 flex-col items-center justify-center px-4 py-8 text-center',
        className
      )}
    >
      {icon && (
        <div className="flex h-10 w-10 items-center justify-center text-muted-foreground mb-2.5">
          {icon}
        </div>
      )}
      <div className="text-[14px] font-semibold text-foreground/85 tracking-[-0.015em]">
        {title}
      </div>
      {description && (
        <div className="mt-1 max-w-xs text-[12px] leading-relaxed text-muted-foreground tracking-[-0.005em]">
          {description}
        </div>
      )}
    </div>
  )
}
