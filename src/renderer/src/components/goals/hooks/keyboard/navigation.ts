import { type Task } from '@shared/types/task'
import { type ColumnId } from '../../types'
import { COLUMN_ORDER, type KeyTargetInfo } from './keymap'

/** Smooth scroll and focus helper for keyboard focused card */
export function scrollCardIntoView(goalId: string): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-goal-id="${goalId}"]`)
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
      if (!el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0')
      }
      el.focus({ preventScroll: true })
    }
  })
}

export function blurCardButtonIfFocused(info: KeyTargetInfo): void {
  if (
    info.isCardElement &&
    info.target &&
    (info.targetTag === 'button' || Boolean(info.target.closest('button, [role="button"]')))
  ) {
    if (info.cardElement) {
      if (!info.cardElement.hasAttribute('tabindex')) {
        info.cardElement.setAttribute('tabindex', '0')
      }
      info.cardElement.focus({ preventScroll: true })
    } else {
      info.target.blur()
    }
  }
}

export interface NavigateContext {
  list: Task[]
  currId: string | null
  shiftKey: boolean
  setActiveGoalId: (id: string) => void
  toggleSelectGoal: (goalId: string, isShift: boolean, isSpace: boolean) => void
  scrollIntoView: (goalId: string) => void
}

export function handleBoardNavigation(
  direction: 'down' | 'up' | 'right' | 'left' | 'home' | 'end',
  ctx: NavigateContext
): void {
  const { list, currId, shiftKey, setActiveGoalId, toggleSelectGoal, scrollIntoView } = ctx
  if (list.length === 0) return

  if (direction === 'home') {
    setActiveGoalId(list[0].id)
    scrollIntoView(list[0].id)
    return
  }

  if (direction === 'end') {
    const last = list[list.length - 1]
    setActiveGoalId(last.id)
    scrollIntoView(last.id)
    return
  }

  if (direction === 'down' || direction === 'up') {
    let nextIdx = direction === 'down' ? 0 : list.length - 1
    if (currId) {
      const currIdx = list.findIndex((g) => g.id === currId)
      if (currIdx !== -1) {
        nextIdx =
          direction === 'down' ? Math.min(currIdx + 1, list.length - 1) : Math.max(currIdx - 1, 0)
      }
    }
    const nextGoal = list[nextIdx]
    if (nextGoal) {
      setActiveGoalId(nextGoal.id)
      if (shiftKey) toggleSelectGoal(nextGoal.id, true, false)
      scrollIntoView(nextGoal.id)
    }
    return
  }

  const currGoal = list.find((g) => g.id === currId)
  if (!currGoal) {
    setActiveGoalId(list[0].id)
    scrollIntoView(list[0].id)
    return
  }

  const currCol = currGoal.status as ColumnId
  const currColIdx = COLUMN_ORDER.indexOf(currCol)
  if (currColIdx === -1) return

  const step = direction === 'right' ? 1 : -1
  for (
    let targetColIdx = currColIdx + step;
    targetColIdx >= 0 && targetColIdx < COLUMN_ORDER.length;
    targetColIdx += step
  ) {
    const targetCol = COLUMN_ORDER[targetColIdx]
    const targetGoals = list.filter((g) => g.status === targetCol)
    if (targetGoals.length > 0) {
      const currColGoals = list.filter((g) => g.status === currCol)
      const currIdxInCol = currColGoals.findIndex((g) => g.id === currGoal.id)
      const targetIdx = Math.min(Math.max(0, currIdxInCol), targetGoals.length - 1)
      const targetGoal = targetGoals[targetIdx]
      setActiveGoalId(targetGoal.id)
      if (shiftKey) toggleSelectGoal(targetGoal.id, true, false)
      scrollIntoView(targetGoal.id)
      break
    }
  }
}
