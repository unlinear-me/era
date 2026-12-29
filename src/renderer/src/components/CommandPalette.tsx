import React, { useEffect, useMemo, useRef, useState } from 'react'
import { type AppTab } from '@shared/types/navigation'
import { type Task } from '@shared/types/task'
import { type HorizonGoal } from '@shared/types/horizonGoal'
import { formatPeriodLabel } from '@shared/horizonPeriod'
import type { HorizonNavigationTarget } from '@/features/horizon-goals/types'
import { useDialogA11y } from '../lib/useDialogA11y'
import { useFocusSessionActions, useFocusSessionState } from '../context/FocusSessionContext'
import { getGroupTheme, getPreferredGroupColor } from '../lib/groupTheme'
import { cn } from '../lib/utils'
import { Icon, type IconName } from './ui/icon'

interface CommandPaletteProps {
  isOpen: boolean
  isMac: boolean
  onClose: () => void
  tasks: Task[]
  onNavigate: (tab: AppTab) => void
  onOpenTask: (task: Task) => void
  onCreateTask: (title: string) => Promise<void>
  onNewTask: () => void
  onOpenShortcuts: () => void
  onOpenConditioning?: () => void
  onOpenHorizonGoal?: (target: HorizonNavigationTarget) => void
}

interface Command {
  id: string
  group: string
  label: string
  hint?: string
  icon?: IconName
  dotClass?: string
  keywords?: string
  run: () => void
}

const STATUS_LABEL: Record<Task['status'], string> = {
  in_progress: 'In progress',
  planned: 'Planned',
  done: 'Done'
}
const STATUS_ORDER: Record<Task['status'], number> = { in_progress: 0, planned: 1, done: 2 }

const MAX_TASKS = 8
const MAX_TASKS_UNFILTERED = 5

const matches = (text: string, query: string): boolean => {
  const haystack = text.toLowerCase()
  return query.split(/\s+/).every((word) => haystack.includes(word))
}

export function CommandPalette({
  isOpen,
  isMac,
  onClose,
  tasks,
  onNavigate,
  onOpenTask,
  onCreateTask,
  onNewTask,
  onOpenShortcuts,
  onOpenConditioning,
  onOpenHorizonGoal
}: CommandPaletteProps): React.JSX.Element | null {
  const { isActive, isPaused } = useFocusSessionState()
  const { togglePause } = useFocusSessionActions()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const [horizonGoals, setHorizonGoals] = useState<HorizonGoal[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen, onClose, initialFocusRef: inputRef })

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setQuery('')
      setSelected(0)
    }
  }

  useEffect(() => {
    if (isOpen) {
      window.api.horizonGoals
        .getAll()
        .then((all) => setHorizonGoals(all))
        .catch(() => setHorizonGoals([]))
    }
  }, [isOpen])

  const commands = useMemo<Command[]>(() => {
    const q = query.trim().toLowerCase()

    const taskCommands = tasks
      .filter(
        (t) =>
          !t.deletedAt && (q ? matches(`${t.title} ${t.groupTag || ''}`, q) : t.status !== 'done')
      )
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
      .slice(0, q ? MAX_TASKS : MAX_TASKS_UNFILTERED)
      .map<Command>((t) => ({
        id: `task-${t.id}`,
        group: 'Tasks',
        label: t.title,
        hint: STATUS_LABEL[t.status],
        dotClass: t.groupTag
          ? getGroupTheme(t.groupColor || getPreferredGroupColor(t.groupTag)).dotClass
          : 'bg-border',
        run: () => onOpenTask(t)
      }))

    const actions: Command[] = [
      {
        id: 'new',
        group: 'Actions',
        label: 'New task',
        icon: 'plus',
        hint: isMac ? '⌘N' : 'Ctrl N',
        run: onNewTask,
        keywords: 'add create'
      },
      {
        id: 'keys',
        group: 'Actions',
        label: 'Keyboard shortcuts',
        icon: 'settings',
        hint: '?',
        run: onOpenShortcuts,
        keywords: 'hotkeys help'
      }
    ]
    if (onOpenConditioning) {
      actions.push({
        id: 'conditioning',
        group: 'Actions',
        label: 'Label conditioning',
        icon: 'tag',
        run: onOpenConditioning,
        keywords: 'capped dissonance belief fear hesitation money acceptance introjection mindset'
      })
    }
    if (isActive) {
      actions.unshift({
        id: 'pause',
        group: 'Actions',
        label: isPaused ? 'Resume session' : 'Pause session',
        icon: isPaused ? 'play' : 'pause',
        run: togglePause,
        keywords: 'timer focus'
      })
    }

    const screens: Command[] = [
      {
        id: 'go-today',
        group: 'Go to',
        label: 'Today',
        icon: 'today',
        run: () => onNavigate('today')
      },
      {
        id: 'go-goals',
        group: 'Go to',
        label: 'Planner',
        icon: 'planner',
        run: () => onNavigate('goals'),
        keywords: 'board tasks'
      },
      {
        id: 'go-horizons',
        group: 'Go to',
        label: 'Horizons',
        icon: 'horizons',
        run: () => onNavigate('horizons'),
        keywords: 'week month quarter half-year year decade 30 years life goals'
      },
      {
        id: 'go-review',
        group: 'Go to',
        label: 'Review',
        icon: 'review',
        run: () => onNavigate('review'),
        keywords: 'stats history heatmap'
      },
      {
        id: 'go-settings',
        group: 'Go to',
        label: 'Settings',
        icon: 'settings',
        run: () => onNavigate('settings'),
        keywords: 'theme preferences backup sync'
      }
    ]

    const horizonCommands: Command[] =
      q && onOpenHorizonGoal
        ? horizonGoals
            .filter((g) => !g.deletedAt && matches(`${g.title} ${g.horizon} ${g.periodKey}`, q))
            .slice(0, 6)
            .map((g) => ({
              id: `horizon-${g.id}`,
              group: 'Horizons',
              label: g.title,
              hint: formatPeriodLabel(g.horizon, g.periodKey),
              icon: 'horizons',
              run: () =>
                onOpenHorizonGoal({ horizon: g.horizon, periodKey: g.periodKey, goalId: g.id })
            }))
        : []

    const rest = [...actions, ...screens].filter(
      (c) => !q || matches(`${c.label} ${c.keywords || ''}`, q)
    )
    // A screen or action whose name starts with the query beats tasks that merely contain it
    const exact = q ? rest.filter((c) => c.label.toLowerCase().startsWith(q)) : []
    const result = [
      ...exact,
      ...taskCommands,
      ...horizonCommands,
      ...rest.filter((c) => !exact.includes(c))
    ]
    const title = query.trim()
    if (title) {
      result.push({
        id: 'create',
        group: 'Create',
        label: `Add task "${title}"`,
        icon: 'plus',
        run: () => {
          onCreateTask(title).catch((err) =>
            console.error('CommandPalette: failed to add task:', err)
          )
        }
      })
    }
    return result
  }, [
    isMac,
    query,
    tasks,
    isActive,
    isPaused,
    togglePause,
    onNavigate,
    onOpenTask,
    onCreateTask,
    onNewTask,
    onOpenShortcuts,
    onOpenConditioning,
    horizonGoals,
    onOpenHorizonGoal
  ])

  const index = Math.min(selected, Math.max(0, commands.length - 1))

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index, commands])

  if (!isOpen) return null

  const run = (command: Command): void => {
    onClose()
    command.run()
  }

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setSelected((index + step + commands.length) % Math.max(1, commands.length))
    } else if (e.key === 'Enter' && commands[index]) {
      e.preventDefault()
      run(commands[index])
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="apple-glass flex max-h-[65vh] w-full max-w-xl flex-col overflow-hidden rounded-xl text-foreground outline-none"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Icon name="search" size={18} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelected(0)
            }}
            onKeyDown={handleKeyDown}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={commands[index] ? `command-${commands[index].id}` : undefined}
            aria-label="Search tasks and actions"
            placeholder="Search tasks and actions"
            className="h-13 min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div
          ref={listRef}
          id="command-list"
          role="listbox"
          aria-label="Results"
          className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-2"
        >
          {commands.map((command, i) => (
            <React.Fragment key={command.id}>
              {commands[i - 1]?.group !== command.group && (
                <div
                  role="presentation"
                  className="px-2.5 pb-1 pt-2 text-[12px] text-muted-foreground"
                >
                  {command.group}
                </div>
              )}
              <div
                id={`command-${command.id}`}
                role="option"
                aria-selected={i === index}
                onMouseMove={() => setSelected(i)}
                onClick={() => run(command)}
                className={cn(
                  'flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-[14px]',
                  i === index && 'bg-secondary'
                )}
              >
                <span className="flex w-5 shrink-0 justify-center text-muted-foreground">
                  {command.icon ? (
                    <Icon name={command.icon} size={16} />
                  ) : (
                    <span className={cn('h-2 w-2 rounded-full', command.dotClass)} />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{command.label}</span>
                {command.hint && (
                  <span className="shrink-0 text-[12px] text-muted-foreground">{command.hint}</span>
                )}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  )
}
