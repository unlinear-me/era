const AFK_ALERT_SECONDS = 180 // 3 minutes unanswered -> alert sound begins
const AFK_TIMEOUT_SECONDS = 300 // 5 minutes inactivity timeout before auto-break

interface PromptInactivity {
  state: 'idle' | 'alert' | 'timeout'
  elapsedSec: number
}

/** `appearedAt` is 0 while the prompt is hidden: a hidden prompt is never unanswered. */
export function getPromptInactivity(appearedAt: number, now: number): PromptInactivity {
  if (!appearedAt || appearedAt <= 0) return { state: 'idle', elapsedSec: 0 }
  const elapsedSec = Math.floor((now - appearedAt) / 1000)
  if (elapsedSec >= AFK_TIMEOUT_SECONDS) return { state: 'timeout', elapsedSec }
  if (elapsedSec >= AFK_ALERT_SECONDS) return { state: 'alert', elapsedSec }
  return { state: 'idle', elapsedSec }
}

/**
 * When the user left, for an unanswered prompt last touched at `lastSeenAt`, or null while they
 * are still using the computer: someone working in another app is ignoring the prompt, not away.
 * `systemIdleSeconds` is how long the whole system has had no input.
 */
export function getAwayStart(
  lastSeenAt: number,
  now: number,
  systemIdleSeconds: number
): number | null {
  if (!Number.isFinite(systemIdleSeconds) || systemIdleSeconds < AFK_TIMEOUT_SECONDS) return null
  return Math.max(lastSeenAt, now - systemIdleSeconds * 1000)
}
