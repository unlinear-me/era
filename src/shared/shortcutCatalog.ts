import { CONFIGURABLE_SHORTCUTS, FIXED_SHORTCUTS, formatAcceleratorForDisplay } from './shortcuts'

export type GuideCategory = 'planner' | 'app' | 'prompt' | 'global'

export interface GuideShortcutItem {
  id: string
  label: string
  description: string
  category: GuideCategory
  combos: string[][]
  keywords?: string[]
}

const CUSTOMIZABLE_GUIDE_IDS = new Set([
  'global-log',
  'global-front',
  'global-add-task',
  'global-toggle-session',
  'global-quick-capture'
])

/**
 * Builds the full shortcut guide catalog from shared definitions so labels, descriptions,
 * and bindings stay in sync between the guide sheet and the customization modal.
 */
export function getGuideShortcuts(
  isMac: boolean,
  customShortcuts: Record<string, string> = {}
): GuideShortcutItem[] {
  const modKey = isMac ? '⌘' : 'Ctrl'
  const altKey = isMac ? '⌥' : 'Alt'
  const shiftKey = isMac ? '⇧' : 'Shift'

  const plannerItems: GuideShortcutItem[] = [
    {
      id: 'plan-next-card',
      label: 'Next card',
      description: 'Move focus down to next card in column',
      category: 'planner',
      combos: [['J'], ['↓']],
      keywords: ['down', 'next', 'navigate', 'card', 'j']
    },
    {
      id: 'plan-prev-card',
      label: 'Previous card',
      description: 'Move focus up to previous card in column',
      category: 'planner',
      combos: [['K'], ['↑']],
      keywords: ['up', 'previous', 'prev', 'navigate', 'card', 'k']
    },
    {
      id: 'plan-col-left',
      label: 'Move column left',
      description: 'Switch focus to column on the left',
      category: 'planner',
      combos: [['H'], ['←']],
      keywords: ['left', 'column', 'switch', 'h']
    },
    {
      id: 'plan-col-right',
      label: 'Move column right',
      description: 'Switch focus to column on the right',
      category: 'planner',
      combos: [['L'], ['→']],
      keywords: ['right', 'column', 'switch', 'l']
    },
    {
      id: 'plan-first-last',
      label: 'First / Last card',
      description: 'Jump directly to first or last card on board',
      category: 'planner',
      combos: [['Home'], ['End']],
      keywords: ['home', 'end', 'first', 'last', 'jump']
    },
    {
      id: 'plan-select',
      label: 'Select card',
      description: 'Toggle selection for the focused card',
      category: 'planner',
      combos: [['Space']],
      keywords: ['select', 'space', 'multi-select', 'toggle']
    },
    {
      id: 'plan-extend-selection',
      label: 'Extend selection',
      description: 'Multi-select adjacent cards in column',
      category: 'planner',
      combos: [
        [shiftKey, '↓'],
        [shiftKey, '↑'],
        [shiftKey, 'J'],
        [shiftKey, 'K']
      ],
      keywords: ['shift', 'multi', 'extend', 'select']
    },
    {
      id: 'plan-select-all',
      label: 'Select all visible',
      description: 'Select all visible cards on the board',
      category: 'planner',
      combos: [[modKey, 'A']],
      keywords: ['select all', 'all', 'bulk']
    },
    {
      id: 'plan-move-planned',
      label: 'Move to Planned',
      description: 'Move selected or focused card(s) to Planned',
      category: 'planner',
      combos: [['A'], ['1']],
      keywords: ['planned', 'status', 'move', '1', 'a']
    },
    {
      id: 'plan-move-in-progress',
      label: 'Move to In Progress',
      description: 'Move selected or focused card(s) to In Progress',
      category: 'planner',
      combos: [['S'], ['2']],
      keywords: ['in progress', 'status', 'move', '2', 's']
    },
    {
      id: 'plan-move-completed',
      label: 'Move to Completed',
      description: 'Move selected or focused card(s) to Completed',
      category: 'planner',
      combos: [['D'], ['3']],
      keywords: ['completed', 'done', 'finish', 'status', 'move', '3', 'd']
    },
    {
      id: 'plan-cycle-status',
      label: 'Cycle column status',
      description: 'Cycle: Planned → In Progress → Completed',
      category: 'planner',
      combos: [['M']],
      keywords: ['cycle', 'status', 'next', 'm']
    },
    {
      id: 'plan-reorder-up',
      label: 'Reorder card up',
      description: 'Move card higher within its column',
      category: 'planner',
      combos: [
        [altKey, '↑'],
        [altKey, 'K']
      ],
      keywords: ['reorder', 'sort', 'up', 'move up', 'priority']
    },
    {
      id: 'plan-reorder-down',
      label: 'Reorder card down',
      description: 'Move card lower within its column',
      category: 'planner',
      combos: [
        [altKey, '↓'],
        [altKey, 'J']
      ],
      keywords: ['reorder', 'sort', 'down', 'move down']
    },
    {
      id: 'plan-edit',
      label: 'Edit card',
      description: 'Open inline editor for focused card',
      category: 'planner',
      combos: [['Enter'], ['E'], ['I']],
      keywords: ['edit', 'change', 'rename', 'enter', 'e', 'i']
    },
    {
      id: 'plan-delete',
      label: 'Delete card',
      description: 'Delete focused card or open bulk delete dialog',
      category: 'planner',
      combos: [['Del'], ['Backspace']],
      keywords: ['delete', 'remove', 'trash', 'backspace']
    },
    {
      id: 'plan-focus-mode',
      label: 'Toggle Focus Mode',
      description: 'Expand single active column to fill view',
      category: 'planner',
      combos: [[shiftKey, 'F']],
      keywords: ['focus mode', 'zoom', 'column', 'expand']
    },
    {
      id: 'plan-collapse-cols',
      label: 'Collapse column',
      description: 'Toggle Planned (A), In Progress (S), or Done (D)',
      category: 'planner',
      combos: [
        [shiftKey, 'A'],
        [shiftKey, 'S'],
        [shiftKey, 'D']
      ],
      keywords: ['collapse', 'hide', 'column', 'toggle']
    },
    {
      id: 'plan-bulk-toolbar',
      label: 'Focus bulk toolbar',
      description: 'Focus toolbar when multiple cards are selected',
      category: 'planner',
      combos: [['B'], [altKey, 'B']],
      keywords: ['bulk', 'toolbar', 'actions', 'b']
    },
    {
      id: 'plan-clear',
      label: 'Clear / Cancel',
      description: 'Clear selection, cancel editing, or close dialog',
      category: 'planner',
      combos: [['Esc']],
      keywords: ['escape', 'cancel', 'clear', 'deselect']
    }
  ]

  const appItems: GuideShortcutItem[] = [
    ...FIXED_SHORTCUTS.map((item) => ({
      id: item.id,
      label: item.label,
      description: item.description,
      category: 'app' as const,
      combos: [formatAcceleratorForDisplay(item.accelerator, isMac)],
      keywords: item.keywords
    })),
    {
      id: 'app-guide',
      label: 'Shortcut guide',
      description: 'Open this keyboard shortcut reference sheet',
      category: 'app',
      combos: [[modKey, '/'], ['?']],
      keywords: ['shortcuts', 'guide', 'help', 'cheat sheet', '?']
    },
    {
      id: 'app-dismiss',
      label: 'Close / Dismiss',
      description: 'Close active popovers, dialogs, and modals',
      category: 'app',
      combos: [['Esc']],
      keywords: ['esc', 'close', 'dismiss']
    }
  ]

  const promptItems: GuideShortcutItem[] = [
    {
      id: 'prompt-select-number',
      label: 'Select task by number',
      description: 'Quickly select corresponding task (1 to 9)',
      category: 'prompt',
      combos: [['1 ... 9']],
      keywords: ['number', 'select', 'task', 'quick']
    },
    {
      id: 'prompt-navigate',
      label: 'Navigate options',
      description: 'Move highlight between activities',
      category: 'prompt',
      combos: [['↑'], ['↓'], ['←'], ['→']],
      keywords: ['arrows', 'navigate', 'select']
    },
    {
      id: 'prompt-submit',
      label: 'Confirm / Submit',
      description: 'Log selected option or submit note',
      category: 'prompt',
      combos: [['Enter'], ['Space']],
      keywords: ['submit', 'enter', 'confirm']
    },
    {
      id: 'prompt-snooze',
      label: 'Snooze prompt',
      description: 'Postpone check-in prompt reminder',
      category: 'prompt',
      combos: [['Esc']],
      keywords: ['snooze', 'delay', 'postpone', 'esc']
    }
  ]

  const globalItems: GuideShortcutItem[] = CONFIGURABLE_SHORTCUTS.filter((item) =>
    CUSTOMIZABLE_GUIDE_IDS.has(item.id)
  ).map((item) => ({
    id: item.id,
    label: item.label,
    description: item.description,
    category: 'global' as const,
    combos: [
      formatAcceleratorForDisplay(customShortcuts[item.id] ?? item.defaultAccelerator, isMac)
    ],
    keywords: item.keywords
  }))

  return [...plannerItems, ...appItems, ...promptItems, ...globalItems]
}
