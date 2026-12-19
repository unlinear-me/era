import { splitBreak } from '@shared/breaks'

/** Records a break on the timeline. Too short or too long ones are left out. */
export async function logBreak(startMs: number, endMs: number): Promise<void> {
  try {
    for (const { date, entry } of splitBreak(startMs, endMs)) {
      await window.api.logs.append(date, entry, false)
    }
  } catch (err) {
    console.error('Failed to log break:', err)
  }
}
