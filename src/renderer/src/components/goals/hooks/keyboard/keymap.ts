import { type ColumnId } from '../../types'

const TAB_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'Enter',
  ' '
])

export const STATUS_KEY_MAP: Record<string, ColumnId> = {
  a: 'planned',
  '1': 'planned',
  s: 'in_progress',
  '2': 'in_progress',
  d: 'done',
  '3': 'done'
}

export const CYCLE_STATUS_MAP: Record<ColumnId, ColumnId> = {
  planned: 'in_progress',
  in_progress: 'done',
  done: 'planned'
}

export const COLUMN_LABEL_MAP: Record<ColumnId, string> = {
  planned: 'Planned',
  in_progress: 'In Progress',
  done: 'Completed'
}

export const COLUMN_ORDER: ColumnId[] = ['planned', 'in_progress', 'done']

export interface KeyTargetInfo {
  target: HTMLElement | null
  targetTag: string
  isEditable: boolean
  cardElement: HTMLElement | null
  isCardElement: boolean
  cardGoalId: string | null
  isInteractiveControl: boolean
}

export function classifyKeyTarget(e: KeyboardEvent): KeyTargetInfo {
  const target =
    typeof (e.target as Element | null)?.closest === 'function'
      ? (e.target as HTMLElement)
      : (document.activeElement as HTMLElement | null)
  const targetTag = (target?.tagName || '').toLowerCase()
  const isEditable =
    targetTag === 'input' ||
    targetTag === 'textarea' ||
    targetTag === 'select' ||
    Boolean(target?.isContentEditable) ||
    Boolean(
      typeof target?.closest === 'function' &&
      target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
    )

  const cardElement =
    typeof target?.closest === 'function'
      ? target.closest<HTMLElement>('[data-goal-card], [data-task-card], [data-goal-id]')
      : null
  const isCardElement = Boolean(cardElement)
  const cardGoalId =
    cardElement?.getAttribute('data-goal-id') ||
    (typeof target?.closest === 'function'
      ? target.closest<HTMLElement>('[data-goal-id]')?.getAttribute('data-goal-id')
      : null) ||
    null

  // The Planner tab keeps the focus after it was clicked; it only needs its own keys
  const isOnTab = Boolean(target?.closest?.('[role="tab"]')) && !TAB_KEYS.has(e.key)
  const isInteractiveControl =
    !isOnTab &&
    (targetTag === 'button' ||
      targetTag === 'summary' ||
      targetTag === 'a' ||
      Boolean(
        typeof target?.closest === 'function' &&
        target.closest(
          'button, [role="button"], summary, a, [role="tab"], [role="menuitem"], [role="combobox"], [role="slider"]'
        )
      ))

  return {
    target,
    targetTag,
    isEditable,
    cardElement,
    isCardElement,
    cardGoalId,
    isInteractiveControl
  }
}

export function isSelectAllShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a'
}

export function isShortcutsHelpShortcut(e: KeyboardEvent): boolean {
  return (
    e.key === '?' || (e.shiftKey && e.key === '/') || ((e.ctrlKey || e.metaKey) && e.key === '/')
  )
}

export function matchShiftBoardShortcut(
  e: KeyboardEvent
): 'focus' | 'collapse_planned' | 'collapse_in_progress' | 'collapse_done' | null {
  if (e.ctrlKey || e.metaKey || e.altKey || !e.shiftKey) return null
  const keyLower = e.key.toLowerCase()
  if (keyLower === 'f') return 'focus'
  if (keyLower === 'a') return 'collapse_planned'
  if (keyLower === 's') return 'collapse_in_progress'
  if (keyLower === 'd') return 'collapse_done'
  return null
}

export function matchReorderDirection(e: KeyboardEvent): 'up' | 'down' | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  const keyLower = e.key.toLowerCase()
  if (e.key === 'ArrowUp' || keyLower === 'k') return 'up'
  if (e.key === 'ArrowDown' || keyLower === 'j') return 'down'
  return null
}

export function matchNavigationDirection(
  e: KeyboardEvent
): 'down' | 'up' | 'right' | 'left' | 'home' | 'end' | null {
  if (e.key === 'Home') return 'home'
  if (e.key === 'End') return 'end'
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  const keyLower = e.key.toLowerCase()
  if (keyLower === 'j' || e.key === 'ArrowDown') return 'down'
  if (keyLower === 'k' || e.key === 'ArrowUp') return 'up'
  if (keyLower === 'l' || e.key === 'ArrowRight') return 'right'
  if (keyLower === 'h' || e.key === 'ArrowLeft') return 'left'
  return null
}
