import type React from 'react'

interface SettingsGroupProps {
  id: string
  title: string
  /** Set when the child already draws its own card. */
  bare?: boolean
  children: React.ReactNode
}

export function SettingsGroup({
  id,
  title,
  bare = false,
  children
}: SettingsGroupProps): React.JSX.Element {
  return (
    <section id={id} aria-label={title} className="scroll-mt-2">
      <h2 className="mb-2.5 text-[15px] font-semibold tracking-[-0.015em] text-foreground">
        {title}
      </h2>
      {bare ? (
        children
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {children}
        </div>
      )}
    </section>
  )
}
