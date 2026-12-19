export interface ShortcutDefinition {
  id: string
  label: string
  description: string
  category: 'global' | 'app'
  scope: string
  defaultAccelerator: string
  isGlobal: boolean
  keywords?: string[]
}

export interface FixedShortcutDefinition {
  id: string
  label: string
  description: string
  accelerator: string
  keywords: string[]
}

export interface KeyEventLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export const CONFIGURABLE_SHORTCUTS: ShortcutDefinition[] = [
  // --- GLOBAL OS LEVEL SHORTCUTS (CAN COLLIDE WITH OTHER APPS) ---
  {
    id: 'global-log',
    label: 'Quick Log Prompt',
    description: 'Open distraction-free log dialog from any active app',
    category: 'global',
    scope: 'Global OS',
    defaultAccelerator: 'CommandOrControl+Alt+Shift+L',
    isGlobal: true,
    keywords: ['log', 'prompt', 'quick log', 'record', 'scheduler', 'popup']
  },
  {
    id: 'global-front',
    label: 'Bring era to Front',
    description: 'Restore and bring the main era dashboard to front',
    category: 'global',
    scope: 'Global OS',
    defaultAccelerator: 'CommandOrControl+Alt+Shift+F',
    isGlobal: true,
    keywords: ['era', 'focus', 'front', 'restore', 'window', 'main', 'show']
  },
  {
    id: 'global-add-task',
    label: 'Global Quick Add Task',
    description: 'Bring era to front and open new task form on Goals board',
    category: 'global',
    scope: 'Global OS',
    defaultAccelerator: 'CommandOrControl+Alt+Shift+N',
    isGlobal: true,
    keywords: ['add', 'task', 'new', 'create', 'form', 'goal', 'global']
  },
  {
    id: 'global-quick-capture',
    label: 'Fast Stray Thought Capture',
    description: 'Pop quick capture input to drain thoughts directly to planned backlog',
    category: 'global',
    scope: 'Global OS',
    defaultAccelerator: 'CommandOrControl+Alt+Shift+Space',
    isGlobal: true,
    keywords: ['capture', 'stray', 'thought', 'drain', 'residue', 'quick', 'add']
  },
  {
    id: 'global-toggle-session',
    label: 'Toggle Focus / Pause',
    description: 'Toggle pause or resume focus session from any app',
    category: 'global',
    scope: 'Global OS',
    defaultAccelerator: 'CommandOrControl+Alt+Space',
    isGlobal: true,
    keywords: ['pause', 'resume', 'timer', 'session', 'toggle', 'play']
  }
]

export const DEFAULT_SHORTCUTS: Record<string, string> = CONFIGURABLE_SHORTCUTS.reduce(
  (acc, curr) => {
    acc[curr.id] = curr.defaultAccelerator
    return acc
  },
  {} as Record<string, string>
)

/**
 * Format an Electron accelerator string into an array of human-readable keys for display.
 */
export function formatAcceleratorForDisplay(
  accelerator: string | undefined,
  isMac = false
): string[] {
  if (!accelerator || accelerator.trim().toLowerCase() === 'none' || accelerator.trim() === '') {
    return ['Disabled']
  }

  // Handle single special key like '?'
  if (accelerator === '?') {
    return ['?']
  }

  const parts = accelerator.split('+').map((p) => p.trim())
  const formatted: string[] = []

  for (const part of parts) {
    const lower = part.toLowerCase()
    if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
      formatted.push(isMac ? '⌘' : 'Ctrl')
    } else if (lower === 'command' || lower === 'cmd') {
      formatted.push(isMac ? '⌘' : 'Cmd')
    } else if (lower === 'control' || lower === 'ctrl') {
      formatted.push(isMac ? '⌃' : 'Ctrl')
    } else if (lower === 'alt' || lower === 'option') {
      formatted.push(isMac ? '⌥' : 'Alt')
    } else if (lower === 'shift') {
      formatted.push(isMac ? '⇧' : 'Shift')
    } else if (lower === 'space') {
      formatted.push('Space')
    } else if (lower === 'escape' || lower === 'esc') {
      formatted.push('Esc')
    } else if (lower === 'enter' || lower === 'return') {
      formatted.push('Enter')
    } else {
      formatted.push(part.toUpperCase())
    }
  }

  return formatted
}

/** Taken by era itself and not configurable. */
export const FIXED_SHORTCUTS: FixedShortcutDefinition[] = [
  {
    id: 'app-quick-add',
    label: 'Quick Add Task',
    description: 'Switch to Planner and open the new task form',
    accelerator: 'CommandOrControl+N',
    keywords: ['add', 'task', 'new', 'goal', 'create', 'form', 'input']
  },
  {
    id: 'app-search',
    label: 'Search / Command palette',
    description: 'Find tasks, jump to screens, and run actions',
    accelerator: 'CommandOrControl+K',
    keywords: ['search', 'find', 'command', 'palette', 'go to']
  }
]

const INCOMPLETE_KEYS = new Set([
  'control',
  'shift',
  'alt',
  'altgraph',
  'meta',
  'dead',
  'process',
  'unidentified'
])

/** Keys that Electron knows under another name. */
const ACCELERATOR_KEYS: Record<string, string> = {
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  escape: 'Esc',
  '+': 'Plus'
}

/**
 * Convert a KeyboardEvent into an Electron-compatible accelerator string.
 * Returns null for anything that cannot be a shortcut, such as a bare letter.
 */
export function keyboardEventToAccelerator(e: KeyboardEvent | KeyEventLike): string | null {
  const key = e.key
  const lowerKey = key.toLowerCase()

  // Modifiers, and keys that produce nothing by themselves, are not a complete shortcut
  if (INCOMPLETE_KEYS.has(lowerKey)) return null

  // Without a modifier it would take the key away from every other app
  const isFunctionKey = /^f([1-9]|1[0-9]|2[0-4])$/.test(lowerKey)
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !isFunctionKey) return null

  const parts: string[] = []

  if (e.ctrlKey || e.metaKey) {
    parts.push('CommandOrControl')
  }
  if (e.altKey) {
    parts.push('Alt')
  }
  if (e.shiftKey) {
    parts.push('Shift')
  }

  // Format base key
  let baseKey = key
  if (lowerKey === ' ') {
    baseKey = 'Space'
  } else if (lowerKey in ACCELERATOR_KEYS) {
    baseKey = ACCELERATOR_KEYS[lowerKey]
  } else if (key.length === 1) {
    baseKey = key.toUpperCase()
  } else if (isFunctionKey) {
    baseKey = key.toUpperCase()
  }

  parts.push(baseKey)
  return parts.join('+')
}

/**
 * Check if a proposed accelerator conflicts with another configurable shortcut.
 */
const KEY_ALIASES: Record<string, string> = {
  cmd: 'command',
  ctrl: 'control',
  cmdorctrl: 'commandorcontrol',
  option: 'alt',
  esc: 'escape',
  return: 'enter'
}
// As Electron maps them: Command or Control is Command on macOS and Control elsewhere, and Meta
// is the Windows key on Windows and Linux but Command on macOS
const MAC_KEYS: Record<string, string> = {
  commandorcontrol: 'command',
  super: 'command',
  meta: 'command'
}
const OTHER_KEYS: Record<string, string> = { commandorcontrol: 'control', meta: 'super' }

/** One spelling per accelerator, so two that press the same keys on this platform are equal. */
export function normalizeAccelerator(accelerator: string, isMac: boolean): string {
  const platformKeys = isMac ? MAC_KEYS : OTHER_KEYS
  return accelerator
    .replace(/\s+/g, '')
    .toLowerCase()
    .split('+')
    .map((key) => KEY_ALIASES[key] ?? key)
    .map((key) => platformKeys[key] ?? key)
    .sort()
    .join('+')
}

export function checkShortcutConflict(
  proposedAccelerator: string,
  currentShortcutId: string,
  allShortcuts: Record<string, string>,
  isMac: boolean
): { hasConflict: boolean; conflictingShortcutId?: string; conflictingLabel?: string } {
  if (!proposedAccelerator || proposedAccelerator.toLowerCase() === 'none') {
    return { hasConflict: false }
  }

  const normalizedProposed = normalizeAccelerator(proposedAccelerator, isMac)

  const fixed = FIXED_SHORTCUTS.find(
    (s) => normalizeAccelerator(s.accelerator, isMac) === normalizedProposed
  )
  if (fixed) {
    return { hasConflict: true, conflictingShortcutId: fixed.id, conflictingLabel: fixed.label }
  }

  for (const item of CONFIGURABLE_SHORTCUTS) {
    if (item.id === currentShortcutId) continue

    const existingAcc = allShortcuts[item.id] ?? item.defaultAccelerator
    if (!existingAcc || existingAcc.toLowerCase() === 'none') continue

    if (normalizedProposed === normalizeAccelerator(existingAcc, isMac)) {
      return {
        hasConflict: true,
        conflictingShortcutId: item.id,
        conflictingLabel: item.label
      }
    }
  }

  return { hasConflict: false }
}
