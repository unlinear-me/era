import { expect, it } from 'vitest'
import { checkShortcutConflict, normalizeAccelerator } from '@shared/shortcuts'

it('takes two spellings of the same keys for one shortcut on that platform', () => {
  const same = (a: string, b: string, isMac: boolean): boolean =>
    normalizeAccelerator(a, isMac) === normalizeAccelerator(b, isMac)

  expect(same('Control+Alt+X', 'CommandOrControl+Alt+X', false)).toBe(true)
  expect(same('Ctrl+Shift+X', 'Shift+CmdOrCtrl+X', false)).toBe(true)
  expect(same('Meta+X', 'Super+X', false)).toBe(true)
  expect(same('Cmd+Option+X', 'CommandOrControl+Alt+X', true)).toBe(true)
  expect(same('Meta+X', 'Command+X', true)).toBe(true)

  // Different keys on that platform
  expect(same('Control+X', 'CommandOrControl+X', true)).toBe(false)
  expect(same('Super+X', 'Control+X', false)).toBe(false)
})

it('reports a shortcut already in use, however it is spelled', () => {
  const custom = { 'global-log': 'Control+Shift+Alt+L' }
  expect(checkShortcutConflict('Ctrl+Alt+Shift+L', 'global-front', custom, false)).toMatchObject({
    hasConflict: true,
    conflictingShortcutId: 'global-log'
  })
  expect(checkShortcutConflict('Ctrl+N', 'global-front', {}, false)).toMatchObject({
    hasConflict: true,
    conflictingShortcutId: 'app-quick-add'
  })
  expect(checkShortcutConflict('Ctrl+N', 'global-front', {}, true).hasConflict).toBe(false)
})
