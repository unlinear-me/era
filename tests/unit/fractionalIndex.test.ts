import { describe, expect, it } from 'vitest'
import {
  calculateFractionalSortOrders,
  rebalanceGoals
} from '../../src/renderer/src/components/goals/fractionalIndex'
import { DEFAULT_SORT_ORDER, type Task } from '@shared/types/task'
import { makeTask } from '../support/factories'

const list = (...orders: (number | undefined)[]): Task[] =>
  orders.map((sortOrder, i) => makeTask({ id: `t${i}`, sortOrder }))

function expectStrictlyOrdered(goals: Task[]): void {
  for (let i = 1; i < goals.length; i++) {
    expect(goals[i].sortOrder).toBeGreaterThan(goals[i - 1].sortOrder!)
  }
}

describe('sort orders', () => {
  it('fits dropped tasks between their neighbours, in order', () => {
    const [a, b] = calculateFractionalSortOrders(list(1000, 2000), 1, 2)!
    expect(a).toBeGreaterThan(1000)
    expect(b).toBeGreaterThan(a)
    expect(b).toBeLessThan(2000)
  })

  it('asks for a rebalance when there is no usable gap', () => {
    expect(calculateFractionalSortOrders(list(1000, 1000), 1)).toBeNull()
    expect(calculateFractionalSortOrders(list(2000, 1000), 1)).toBeNull()
    expect(calculateFractionalSortOrders(list(undefined, 1000), 1)).toBeNull()
    expect(calculateFractionalSortOrders(list(1, 1 + 1e-7), 1)).toBeNull()
  })

  it.each([
    ['equal orders', list(5, 5, 5, 5, 5, 5, 5)],
    ['unset orders', list(undefined, undefined, undefined, undefined, undefined, undefined)],
    ['default orders', list(...Array(6).fill(DEFAULT_SORT_ORDER))],
    ['descending orders', list(6000, 5000, 4000, 3000, 2000, 1000)],
    ['a crowded start', list(1e-6, 2e-6, 3e-6, 1000, 2000, 3000)]
  ])('rebalancing repairs %s for every drop position', (_, goals) => {
    for (let i = 0; i <= goals.length; i++) {
      const { newGoalsInOrder } = rebalanceGoals(goals, i, [makeTask({ id: 'dropped' })])
      expect(newGoalsInOrder[i].id).toBe('dropped')
      expectStrictlyOrdered(newGoalsInOrder)
    }
  })

  it('rebalancing a healthy list leaves distant tasks untouched', () => {
    const goals = list(1000, 2000, 3000, 3000.5, 4000, 5000, 6000, 7000, 8000)
    const { changedGoals } = rebalanceGoals(goals, 3, [makeTask({ id: 'dropped' })])
    expect(changedGoals.map((g) => g.id)).not.toContain('t0')
    expect(changedGoals.map((g) => g.id)).not.toContain('t8')
  })

  it('stays strictly ordered when the same spot is used again and again', () => {
    let goals = list(1000, 2000, 3000, 4000, 5000, 6000)
    for (let n = 0; n < 200; n++) {
      const dropped = makeTask({ id: `d${n}` })
      const orders = calculateFractionalSortOrders(goals, 3)
      goals = orders
        ? [...goals.slice(0, 3), { ...dropped, sortOrder: orders[0] }, ...goals.slice(3)]
        : rebalanceGoals(goals, 3, [dropped]).newGoalsInOrder
      expect(goals[3].id).toBe(`d${n}`)
    }
    expectStrictlyOrdered(goals)
  })
})
