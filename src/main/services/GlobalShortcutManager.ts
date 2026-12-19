import { globalShortcut } from 'electron'
import { logger } from '../platform/logger'
import { DEFAULT_SHORTCUTS, normalizeAccelerator } from '@shared/shortcuts'

export interface GlobalShortcutActions {
  onLog: () => void
  onBringToFront: () => void
  onAddTask: () => void
  onToggleSession: () => void
  onQuickCapture?: () => void
}

export interface ShortcutRegistrationFailure {
  accelerator: string
  /** 'duplicate': another era action already uses it; 'unavailable': the OS refused it. */
  reason: 'duplicate' | 'unavailable'
}

export class GlobalShortcutManager {
  private registeredAccelerators: string[] = []
  private actions: GlobalShortcutActions

  constructor(actions: GlobalShortcutActions) {
    this.actions = actions
  }

  /**
   * Register or re-register all global desktop shortcuts based on configured bindings.
   */
  public registerAll(customShortcuts?: Record<string, string>): {
    registered: string[]
    failed: ShortcutRegistrationFailure[]
  } {
    this.unregisterAll()

    const registered: string[] = []
    const failed: ShortcutRegistrationFailure[] = []
    const claimed = new Set<string>()

    const logAccelerator = customShortcuts?.['global-log'] ?? DEFAULT_SHORTCUTS['global-log']
    const frontAccelerator = customShortcuts?.['global-front'] ?? DEFAULT_SHORTCUTS['global-front']
    const addTaskAccelerator =
      customShortcuts?.['global-add-task'] ?? DEFAULT_SHORTCUTS['global-add-task']
    const toggleSessionAccelerator =
      customShortcuts?.['global-toggle-session'] ?? DEFAULT_SHORTCUTS['global-toggle-session']
    const quickCaptureAccelerator =
      customShortcuts?.['global-quick-capture'] ?? DEFAULT_SHORTCUTS['global-quick-capture']

    const configs: Array<{ id: string; accelerator: string; action: () => void }> = [
      { id: 'global-log', accelerator: logAccelerator, action: this.actions.onLog },
      { id: 'global-front', accelerator: frontAccelerator, action: this.actions.onBringToFront },
      { id: 'global-add-task', accelerator: addTaskAccelerator, action: this.actions.onAddTask },
      {
        id: 'global-toggle-session',
        accelerator: toggleSessionAccelerator,
        action: this.actions.onToggleSession
      },
      {
        id: 'global-quick-capture',
        accelerator: quickCaptureAccelerator,
        action: () => this.actions.onQuickCapture?.()
      }
    ]

    for (const { id, accelerator, action } of configs) {
      if (
        !accelerator ||
        accelerator.trim().toLowerCase() === 'none' ||
        accelerator.trim() === ''
      ) {
        // Explicitly disabled by user to prevent any collision
        logger.info('main:shortcuts', `Global shortcut ${id} is disabled by user`)
        continue
      }

      const normalized = normalizeAccelerator(accelerator, process.platform === 'darwin')
      if (claimed.has(normalized)) {
        failed.push({ accelerator, reason: 'duplicate' })
        logger.warn(
          'main:shortcuts',
          `Global shortcut ${id} (${accelerator}) is already used by another era action`
        )
        continue
      }
      claimed.add(normalized)

      try {
        const success = globalShortcut.register(accelerator, action)
        if (success) {
          registered.push(accelerator)
          this.registeredAccelerators.push(accelerator)
          logger.info('main:shortcuts', `Registered global shortcut ${id}: ${accelerator}`)
        } else {
          failed.push({ accelerator, reason: 'unavailable' })
          logger.warn(
            'main:shortcuts',
            `Failed to register global shortcut ${id} (${accelerator}): Shortcut may collide with another application`
          )
        }
      } catch (err) {
        failed.push({ accelerator, reason: 'unavailable' })
        logger.warn(
          'main:shortcuts',
          `Error registering global shortcut ${id} (${accelerator}):`,
          err
        )
      }
    }

    return { registered, failed }
  }

  /**
   * Unregister all currently registered global shortcuts.
   */
  public unregisterAll(): void {
    for (const accelerator of this.registeredAccelerators) {
      try {
        globalShortcut.unregister(accelerator)
      } catch (err) {
        logger.warn('main:shortcuts', `Failed to unregister global shortcut (${accelerator}):`, err)
      }
    }
    this.registeredAccelerators = []
  }
}
