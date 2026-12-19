import { describe, expect, it, vi } from 'vitest'
import {
  canonicalStringify,
  isRetryableError,
  lifecycleTime,
  mergedDiffers,
  reconcileEntries,
  withRetry
} from '../../src/main/sync/syncUtils'
import type { Task } from '@shared/types/task'
import { iso, makeTask } from '../support/factories'

const T = (time: string): string => iso(`2026-03-10T${time}`)
const base = makeTask({ id: 'a', createdAt: T('08:00:00'), updatedAt: T('09:00:00') })
const task = (overrides: Partial<Task>): Task => ({ ...base, ...overrides })

/** Merges both ways round, as two devices would, and requires the same outcome. */
function merge(a: Task, b: Task): Task {
  const [one] = reconcileEntries([a], [b], lifecycleTime)
  const [two] = reconcileEntries([b], [a], lifecycleTime)
  expect(two).toEqual(one)
  return one
}

describe('merging two versions of a task', () => {
  it('keeps the newer edit', () => {
    const newer = task({ title: 'New', updatedAt: T('10:00:00') })
    expect(merge(base, newer).title).toBe('New')
  })

  it('a deletion beats an edit made within the clock tolerance', () => {
    const deleted = task({ deletedAt: T('10:00:00'), updatedAt: T('10:00:00') })
    expect(merge(deleted, task({ updatedAt: T('10:01:00') })).deletedAt).toBeDefined()
  })

  it('a clearly later edit beats a deletion', () => {
    const deleted = task({ deletedAt: T('10:00:00'), updatedAt: T('10:00:00') })
    expect(merge(deleted, task({ updatedAt: T('10:01:01') })).deletedAt).toBeUndefined()
  })

  it('a restore beats the deletion it undid, but not a later one', () => {
    const restored = task({ restoredAt: T('10:00:10'), updatedAt: T('10:00:10') })
    const before = task({ deletedAt: T('10:00:00'), updatedAt: T('10:00:00') })
    const after = task({ deletedAt: T('12:00:00'), updatedAt: T('12:00:00') })
    expect(merge(restored, before).deletedAt).toBeUndefined()
    expect(merge(restored, after).deletedAt).toBeDefined()
  })

  it('deleting a task again soon after restoring it keeps it deleted', () => {
    const restored = task({ restoredAt: T('10:00:00'), updatedAt: T('10:00:00') })
    // Deleting keeps the restore it undid, as the delete statements leave restoredAt alone
    const deletedAgain = { ...restored, deletedAt: T('10:00:30'), updatedAt: T('10:00:30') }
    expect(merge(restored, deletedAgain).deletedAt).toBe(T('10:00:30'))
  })

  it('a completion survives a newer unrelated edit', () => {
    const done = task({ status: 'done', completedAt: T('10:00:00'), updatedAt: T('10:00:00') })
    const renamed = task({ title: 'Renamed', updatedAt: T('11:00:00') })
    expect(merge(done, renamed)).toMatchObject({
      title: 'Renamed',
      status: 'done',
      completedAt: T('10:00:00')
    })
  })

  it('a task reopened after its completion stays open', () => {
    const done = task({ status: 'done', completedAt: T('10:00:00'), updatedAt: T('10:00:00') })
    const reopened = task({ reopenedAt: T('10:30:00'), updatedAt: T('10:30:00') })
    expect(merge(done, reopened).status).toBe('planned')
  })

  it('a purged task does not come back from either side', () => {
    const purged = new Set(['a'])
    expect(reconcileEntries([base], [], lifecycleTime, undefined, purged)).toEqual([])
    expect(reconcileEntries([], [base], lifecycleTime, undefined, purged)).toEqual([])
  })

  it('both devices agree for every combination of states', () => {
    const times = [T('09:00:00'), T('09:00:30'), T('09:05:00')]
    const versions = times.flatMap((t) => [
      task({ updatedAt: t }),
      task({ updatedAt: t, title: 'Other' }),
      task({ updatedAt: t, deletedAt: t }),
      task({ updatedAt: t, restoredAt: t }),
      task({ updatedAt: t, status: 'done', completedAt: t }),
      task({ updatedAt: t, reopenedAt: t })
    ])
    for (const a of versions) for (const b of versions) merge(a, b)
  })
})

it('notices a completion that was kept without newer timestamps', () => {
  const done = task({ status: 'done' })
  expect(mergedDiffers([done], [base], lifecycleTime)).toBe(true)
  expect(mergedDiffers([base], [{ ...base }], lifecycleTime)).toBe(false)
})

it('fingerprints are equal before and after a JSON round trip', () => {
  const value = { b: undefined, a: [{ d: 1, c: null }], title: 'x' }
  expect(canonicalStringify(value)).toBe(canonicalStringify(JSON.parse(JSON.stringify(value))))
  expect(canonicalStringify({ a: 1, b: 2 })).toBe(canonicalStringify({ b: 2, a: 1 }))
})

describe('retrying requests', () => {
  it.each([
    [{ status: 503 }, true],
    [{ response: { status: 429 } }, true],
    [{ status: 403, reason: 'rateLimitExceeded' }, true],
    [{ status: 403, reason: 'insufficientPermissions' }, false],
    [{ status: 404 }, false],
    [{ cause: { code: 'ECONNRESET' } }, true],
    [new Error('bug'), false]
  ])('%o: %s', (error, expected) => {
    expect(isRetryableError(error)).toBe(expected)
  })

  it('gives up after the last attempt, and at once for a permanent error', async () => {
    const flaky = vi.fn().mockRejectedValue({ status: 503 })
    await expect(withRetry(flaky, 2, 0)).rejects.toEqual({ status: 503 })
    expect(flaky).toHaveBeenCalledTimes(2)

    const denied = vi.fn().mockRejectedValue({ status: 401 })
    await expect(withRetry(denied, 3, 0)).rejects.toEqual({ status: 401 })
    expect(denied).toHaveBeenCalledTimes(1)
  })
})
