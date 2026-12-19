import { useEffect, useState } from 'react'

/** Whole seconds elapsed since `epoch` (ms), ticking while it is set. */
export function useElapsedSeconds(epoch: number): number {
  const [elapsed, setElapsed] = useState(0)
  const [prevEpoch, setPrevEpoch] = useState(epoch)
  if (epoch !== prevEpoch) {
    setPrevEpoch(epoch)
    if (!epoch) setElapsed(0)
  }

  useEffect(() => {
    if (!epoch) return
    const update = (): void => setElapsed(Math.max(0, Math.floor((Date.now() - epoch) / 1000)))
    const initialTimer = window.setTimeout(update, 0)

    let timerId: number | null = null
    let active = true

    const schedule = (): void => {
      if (!active) return
      const now = Date.now()
      const delay = Math.max(25, 500 - (now % 500))
      timerId = window.setTimeout(() => {
        update()
        schedule()
      }, delay)
    }
    schedule()

    const onVisibility = (): void => {
      if (typeof document !== 'undefined' && !document.hidden) update()
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibility)
    }

    return () => {
      active = false
      window.clearTimeout(initialTimer)
      if (timerId !== null) window.clearTimeout(timerId)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onVisibility)
      }
    }
  }, [epoch])
  return elapsed
}
