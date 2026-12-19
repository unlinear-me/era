import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ensureUniqueGroupColors,
  hydrateSavedGroupColors,
  saveGroupColor
} from '../../src/renderer/src/lib/groupTheme'

beforeEach(() => {
  vi.stubGlobal('window', {})
  hydrateSavedGroupColors({}, true)
})

describe('groupTheme color assignment', () => {
  it('preserves manually chosen colors shared by multiple groups', () => {
    saveGroupColor('Work', 'blue')
    saveGroupColor('Home', 'blue')

    const result = ensureUniqueGroupColors(['Work', 'Home'], { Work: 'blue', Home: 'blue' }, false)

    expect(result.work).toBe('blue')
    expect(result.home).toBe('blue')
  })

  it('assigns an unused color only when a group has no valid color yet', () => {
    saveGroupColor('Work', 'blue')

    const result = ensureUniqueGroupColors(['Work', 'Errands'], { Work: 'blue' }, false)

    expect(result.work).toBe('blue')
    expect(result.errands).toBeTruthy()
    expect(result.errands).not.toBe('blue')
  })
})
