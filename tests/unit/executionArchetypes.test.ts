import { describe, expect, it } from 'vitest'
import { getTaskTierTitle, hasTaskFallbacks, isTaskTier } from '../../src/shared/types/task'
import { isConditioningCategory } from '../../src/shared/types/conditioning'
import { applyTaskEdit, toUpdatePayload } from '../../src/renderer/src/lib/taskEdit'

describe('Task 3-version tiers (All-or-Nothing antidote)', () => {
  it('validates task tiers strictly', () => {
    expect(isTaskTier('ideal')).toBe(true)
    expect(isTaskTier('bad')).toBe(true)
    expect(isTaskTier('worst')).toBe(true)
    expect(isTaskTier('best')).toBe(false)
    expect(isTaskTier(undefined)).toBe(false)
  })

  it('detects whether a task defines fallback versions', () => {
    expect(hasTaskFallbacks({})).toBe(false)
    expect(hasTaskFallbacks({ badVersion: '   ' })).toBe(false)
    expect(hasTaskFallbacks({ badVersion: '10 min home workout' })).toBe(true)
    expect(hasTaskFallbacks({ worstVersion: 'Put on shoes' })).toBe(true)
  })

  it('resolves the active tier title and falls back to ideal title', () => {
    const task = {
      title: '45 min gym session',
      badVersion: '10 min home workout',
      worstVersion: '2 min stretch'
    }
    expect(getTaskTierTitle(task)).toBe('45 min gym session')
    expect(getTaskTierTitle(task, 'ideal')).toBe('45 min gym session')
    expect(getTaskTierTitle(task, 'bad')).toBe('10 min home workout')
    expect(getTaskTierTitle(task, 'worst')).toBe('2 min stretch')
    expect(getTaskTierTitle({ title: '45 min gym session' }, 'worst')).toBe('45 min gym session')
  })

  it('preserves and clears fallback versions cleanly via applyTaskEdit and toUpdatePayload', () => {
    const base = {
      id: 't1',
      date: '2026-12-30',
      title: '45 min gym session',
      status: 'planned' as const,
      createdAt: '2026-12-30T00:00:00.000Z'
    }
    const edited = applyTaskEdit(base, {
      title: '45 min gym session',
      badVersion: '10 min home workout',
      worstVersion: '2 min stretch',
      activeTier: 'bad'
    })
    expect(edited.badVersion).toBe('10 min home workout')
    expect(edited.worstVersion).toBe('2 min stretch')
    expect(edited.activeTier).toBe('bad')

    const cleared = toUpdatePayload(base)
    expect(cleared.badVersion).toBe('')
    expect(cleared.worstVersion).toBe('')
  })
})

describe('Conditioning category validation (Capped antidote)', () => {
  it('accepts known categories and rejects invalid ones', () => {
    expect(isConditioningCategory('money')).toBe(true)
    expect(isConditioningCategory('belonging')).toBe(true)
    expect(isConditioningCategory('status')).toBe(true)
    expect(isConditioningCategory('identity')).toBe(true)
    expect(isConditioningCategory('worthiness')).toBe(true)
    expect(isConditioningCategory('other')).toBe(true)
    expect(isConditioningCategory('unknown')).toBe(false)
    expect(isConditioningCategory(null)).toBe(false)
  })
})
