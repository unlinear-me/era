/**
 * Tasks the user put in progress on this device. Only these may start the timer; a task that
 * changed because of a sync may not.
 */
const requestedStarts = new Set<string>()
/** Once this task has left the in-progress column, the next one there is started. */
let continueAfterId: string | null = null

export function requestStart(goalId: string): void {
  requestedStarts.add(goalId)
}

export function cancelStart(goalId: string): void {
  requestedStarts.delete(goalId)
}

/** Takes the requests for tasks that are in progress now; others wait until they get there. */
export function takeStartRequests(inProgressIds: string[]): Set<string> {
  return new Set(inProgressIds.filter((id) => requestedStarts.delete(id)))
}

export function requestContinueAfter(goalId: string | null): void {
  continueAfterId = goalId
}

/**
 * Whether to go on with the next task, now that the one just finished has left the column.
 * Returns the finished task's id, so the request can be put back with `requestContinueAfter`.
 */
export function takeContinueRequest(inProgressIds: string[]): string | null {
  if (continueAfterId === null || inProgressIds.includes(continueAfterId)) return null
  const taken = continueAfterId
  continueAfterId = null
  return taken
}
