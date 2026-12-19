import type { ColumnId, DragState, GroupHoverTarget, HoverTarget } from '../types'

export function isSameHoverTarget(a: HoverTarget | null, b: HoverTarget | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.type !== b.type || a.col !== b.col) return false
  if (a.type === 'card' && b.type === 'card') {
    return (
      a.targetGoalId === b.targetGoalId &&
      a.position === b.position &&
      a.groupTag === b.groupTag &&
      a.groupColor === b.groupColor
    )
  }
  if (a.type === 'group' && b.type === 'group') {
    return (
      a.groupTag === b.groupTag && a.isUntagged === b.isUntagged && a.groupColor === b.groupColor
    )
  }
  return true
}

export function isSameGroupHoverTarget(
  a: GroupHoverTarget | null,
  b: GroupHoverTarget | null
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.type !== b.type || a.col !== b.col) return false
  if (a.type === 'group' && b.type === 'group') {
    return (
      a.targetGroupTag === b.targetGroupTag &&
      a.isUntagged === b.isUntagged &&
      a.position === b.position
    )
  }
  return true
}

interface ColumnCard {
  goalId: string
  groupTag?: string
  groupColor?: string
  rect: DOMRect
}

/** Briefly caches the card rectangles of one column while dragging. */
export class ColumnCardCache {
  private cached: { col: ColumnId; timestamp: number; cards: ColumnCard[] } | null = null

  public clear(): void {
    this.cached = null
  }

  public get(col: ColumnId, drag: DragState): ColumnCard[] {
    const now = Date.now()
    if (this.cached && this.cached.col === col && now - this.cached.timestamp < 100) {
      return this.cached.cards
    }
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>(`[data-task-card="true"][data-column="${col}"]`)
    )
      .filter((c) => c.dataset.goalId && !isDraggedGoal(drag, c.dataset.goalId))
      .map((c) => ({
        goalId: c.dataset.goalId!,
        groupTag: c.dataset.groupTag || undefined,
        groupColor: c.dataset.groupColor || undefined,
        rect: c.getBoundingClientRect()
      }))
    this.cached = { col, timestamp: now, cards }
    return cards
  }
}

function isDraggedGoal(drag: DragState, goalId: string): boolean {
  return goalId === drag.payload.id || Boolean(drag.payload.sourceGoalIds?.includes(goalId))
}

function readGroupData(el: HTMLElement): {
  col: ColumnId
  groupTag: string
  isUntagged: boolean
  groupColor?: string
} {
  return {
    col: (el.dataset.column || 'planned') as ColumnId,
    groupTag: el.dataset.groupTag || '',
    isUntagged: el.dataset.groupIsUntagged === 'true',
    groupColor: el.dataset.groupColor || undefined
  }
}

function beforeOrAfter(rect: DOMRect, y: number): 'before' | 'after' {
  return y < rect.top + rect.height / 2 ? 'before' : 'after'
}

function closestCard(
  cards: ColumnCard[],
  y: number
): { card: ColumnCard; position: 'before' | 'after' } {
  const first = cards[0]
  const last = cards[cards.length - 1]
  if (y <= first.rect.top + 8) return { card: first, position: 'before' }
  if (y >= last.rect.bottom - 8) return { card: last, position: 'after' }

  let best = first
  let minDistance = Infinity
  for (const card of cards) {
    const distance = Math.abs(y - (card.rect.top + card.rect.height / 2))
    if (distance < minDistance) {
      minDistance = distance
      best = card
    }
  }
  return { card: best, position: beforeOrAfter(best.rect, y) }
}

interface HoverInput {
  drag: DragState
  x: number
  y: number
  detectColumn: (x: number, y: number) => ColumnId | null
}

/** Finds what a dragged card (or multi-selection) is hovering over. */
export function resolveCardHover(
  { drag, x, y, detectColumn }: HoverInput,
  cardCache: ColumnCardCache
): { col: ColumnId | null; target: HoverTarget | null } {
  const el = document.elementFromPoint(x, y)

  // 1. Another group's header bar
  const groupContainer = el
    ?.closest<HTMLElement>('[data-group-header="true"]')
    ?.closest<HTMLElement>('[data-group-container="true"]')
  if (groupContainer) {
    const group = readGroupData(groupContainer)
    const isOwnGroup =
      group.col === drag.sourceCol &&
      (drag.payload.groupTag?.toLowerCase() === group.groupTag.toLowerCase() ||
        (!drag.payload.groupTag && group.isUntagged))
    if (!isOwnGroup) {
      return { col: group.col, target: { type: 'group', ...group } }
    }
  }

  // 2. Direct card hit
  let cardEl = el?.closest<HTMLElement>('[data-task-card="true"]') ?? null
  if (cardEl?.dataset.goalId && isDraggedGoal(drag, cardEl.dataset.goalId)) {
    cardEl = null
  }
  const col = (cardEl?.dataset.column as ColumnId) || detectColumn(x, y)
  if (cardEl?.dataset.goalId) {
    return {
      col,
      target: {
        type: 'card',
        targetGoalId: cardEl.dataset.goalId,
        position: beforeOrAfter(cardEl.getBoundingClientRect(), y),
        col: (cardEl.dataset.column || col || 'planned') as ColumnId,
        groupTag: cardEl.dataset.groupTag || undefined,
        groupColor: cardEl.dataset.groupColor || undefined
      }
    }
  }
  if (!col) return { col, target: null }

  // 3. Elsewhere in a column (between cards, padding, or empty space)
  const cards = cardCache.get(col, drag)
  if (cards.length === 0) return { col, target: { type: 'column', col } }
  // Outside the cards means the column itself, not the group of the nearest card
  if (y < cards[0].rect.top || y > cards[cards.length - 1].rect.bottom) {
    return { col, target: { type: 'column', col } }
  }
  const { card, position } = closestCard(cards, y)
  return {
    col,
    target: {
      type: 'card',
      targetGoalId: card.goalId,
      position,
      col,
      groupTag: card.groupTag,
      groupColor: card.groupColor
    }
  }
}

/** Finds what a dragged group is hovering over. */
export function resolveGroupHover({ drag, x, y, detectColumn }: HoverInput): {
  col: ColumnId | null
  target: GroupHoverTarget | null
} {
  const el = document.elementFromPoint(x, y)

  const groupEl = el?.closest<HTMLElement>('[data-group-container="true"]')
  if (groupEl) {
    const { col, groupTag, isUntagged } = readGroupData(groupEl)
    const isOwnGroup =
      col === drag.sourceCol &&
      (drag.payload.isUntagged
        ? isUntagged
        : groupTag.toLowerCase() === drag.payload.title.toLowerCase())
    if (!isOwnGroup) {
      return {
        col,
        target: {
          type: 'group',
          targetGroupTag: groupTag,
          isUntagged,
          col,
          position: beforeOrAfter(groupEl.getBoundingClientRect(), y)
        }
      }
    }
  }

  const columnEl = el?.closest<HTMLElement>('[data-column-surface="true"]')
  const col = (columnEl?.dataset.column as ColumnId) || detectColumn(x, y)
  return { col, target: col ? { type: 'column', col } : null }
}
