import type React from 'react'
import { Suspense, useState } from 'react'

interface LazyModalProps {
  isOpen: boolean
  children: React.ReactNode
}

/** Mounts a code-split modal the first time it opens, then keeps it mounted. */
export function LazyModal({ isOpen, children }: LazyModalProps): React.JSX.Element | null {
  const [hasOpened, setHasOpened] = useState(isOpen)
  if (isOpen && !hasOpened) setHasOpened(true)
  if (!hasOpened) return null
  return <Suspense fallback={null}>{children}</Suspense>
}
