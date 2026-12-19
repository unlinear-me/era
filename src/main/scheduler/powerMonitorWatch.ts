import { powerMonitor } from 'electron'
import { logger } from '../platform/logger'

/** How often a locked screen is checked for an unlock the OS did not report. */
const LOCK_WATCH_MS = 30_000

export interface PowerMonitorCallbacks {
  onSuspendOrLock: (event: 'suspend' | 'lock') => void
  onResume: () => void
}

/**
 * Wraps Electron `powerMonitor` listeners and a lock-watch polling fallback for OSes
 * that drop unlock events after lock -> sleep -> wake.
 */
export class PowerMonitorWatch {
  private isScreenLocked = false
  private lockWatchId: NodeJS.Timeout | null = null
  private suspendHandler: (() => void) | null = null
  private resumeHandler: (() => void) | null = null
  private lockHandler: (() => void) | null = null
  private unlockHandler: (() => void) | null = null
  private callbacks: PowerMonitorCallbacks

  constructor(callbacks: PowerMonitorCallbacks) {
    this.callbacks = callbacks
    this.setup()
  }

  private setup(): void {
    this.suspendHandler = () => {
      logger.info('scheduler', 'System suspended, pausing timer')
      this.callbacks.onSuspendOrLock('suspend')
    }

    this.resumeHandler = () => {
      logger.info('scheduler', 'System resumed, recalculating next prompt')
      // Nobody is back until the screen is unlocked
      if (this.isScreenLocked) return
      this.callbacks.onResume()
    }

    this.lockHandler = () => {
      logger.debug('scheduler', 'Screen locked, pausing timer')
      this.isScreenLocked = true
      this.callbacks.onSuspendOrLock('lock')
      this.startLockWatch()
    }

    this.unlockHandler = () => {
      logger.debug('scheduler', 'Screen unlocked')
      this.handleUnlock()
    }

    try {
      powerMonitor.on('suspend', this.suspendHandler)
      powerMonitor.on('resume', this.resumeHandler)
      powerMonitor.on('lock-screen', this.lockHandler)
      powerMonitor.on('unlock-screen', this.unlockHandler)
    } catch (err) {
      logger.warn('scheduler', 'Failed to register powerMonitor event listeners:', err)
    }
  }

  private handleUnlock(): void {
    this.stopLockWatch()
    this.isScreenLocked = false
    this.callbacks.onResume()
  }

  /**
   * The OS can fail to report an unlock (lock, then sleep, then wake), which would leave check-ins
   * stopped until the app restarts. Input on a screen the OS no longer reports as locked counts as one.
   */
  private startLockWatch(): void {
    if (this.lockWatchId) return
    this.lockWatchId = setInterval(() => {
      let state: string
      try {
        state = powerMonitor.getSystemIdleState(LOCK_WATCH_MS / 1000)
      } catch (err) {
        logger.debug('scheduler', 'Could not read the system idle state:', err)
        return
      }
      if (state !== 'active') return
      logger.info('scheduler', 'Input on an unlocked screen without an unlock event, resuming')
      this.handleUnlock()
    }, LOCK_WATCH_MS)
  }

  private stopLockWatch(): void {
    if (this.lockWatchId) {
      clearInterval(this.lockWatchId)
      this.lockWatchId = null
    }
  }

  public destroy(): void {
    this.stopLockWatch()
    try {
      if (this.suspendHandler) {
        powerMonitor.removeListener('suspend', this.suspendHandler)
        this.suspendHandler = null
      }
      if (this.resumeHandler) {
        powerMonitor.removeListener('resume', this.resumeHandler)
        this.resumeHandler = null
      }
      if (this.lockHandler) {
        powerMonitor.removeListener('lock-screen', this.lockHandler)
        this.lockHandler = null
      }
      if (this.unlockHandler) {
        powerMonitor.removeListener('unlock-screen', this.unlockHandler)
        this.unlockHandler = null
      }
    } catch (err) {
      logger.warn(
        'scheduler',
        'Error removing powerMonitor listeners during scheduler destroy:',
        err
      )
    }
  }
}
