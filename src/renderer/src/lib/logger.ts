import { type ClientLogPayload, type LogLevel } from '@shared/types/logging'

class RendererLogger {
  private static instance: RendererLogger
  private isHooked = false
  private lastLoggedMessage = ''
  private lastLoggedTime = 0

  private originalConsole = {
    error: console.error.bind(console),
    warn: console.warn.bind(console)
  }

  private constructor() {
    this.initHooks()
  }

  public static getInstance(): RendererLogger {
    if (!RendererLogger.instance) {
      RendererLogger.instance = new RendererLogger()
    }
    return RendererLogger.instance
  }

  private shouldThrottle(msg: string): boolean {
    const now = Date.now()
    if (this.lastLoggedMessage === msg && now - this.lastLoggedTime < 1000) {
      return true
    }
    this.lastLoggedMessage = msg
    this.lastLoggedTime = now
    return false
  }

  private sendToMain(payload: ClientLogPayload): void {
    try {
      if (window.api?.diagnostics) {
        window.api.diagnostics.logClientMessage(payload)
      }
    } catch (err) {
      this.originalConsole.warn('RendererLogger: failed to send client log to main:', err)
    }
  }

  private initHooks(): void {
    if (this.isHooked) return
    this.isHooked = true

    // Intercept unhandled JavaScript errors in window
    window.addEventListener('error', (event: ErrorEvent) => {
      const errorMsg = event.message || 'Unknown window error'
      const errorStack = event.error?.stack || `${event.filename}:${event.lineno}:${event.colno}`
      if (!this.shouldThrottle(errorMsg)) {
        this.sendToMain({
          level: 'error',
          tag: 'window:error',
          message: errorMsg,
          details: errorStack,
          timestamp: new Date().toISOString()
        })
      }
    })

    // Intercept unhandled promise rejections
    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const reason = event.reason
      const errorMsg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Unhandled promise rejection'
      const errorStack = reason instanceof Error ? reason.stack : JSON.stringify(reason)

      if (!this.shouldThrottle(errorMsg)) {
        this.sendToMain({
          level: 'error',
          tag: 'window:unhandledrejection',
          message: errorMsg,
          details: errorStack,
          timestamp: new Date().toISOString()
        })
      }
    })

    // Wrap console.error
    console.error = (...args: unknown[]) => {
      this.originalConsole.error(...args)
      const msg = args.map((a) => (a instanceof Error ? a.stack || a.message : String(a))).join(' ')
      if (!this.shouldThrottle(msg)) {
        this.sendToMain({
          level: 'error',
          tag: 'console:error',
          message: msg,
          timestamp: new Date().toISOString()
        })
      }
    }

    // Wrap console.warn
    console.warn = (...args: unknown[]) => {
      this.originalConsole.warn(...args)
      const msg = args.map((a) => (a instanceof Error ? a.stack || a.message : String(a))).join(' ')
      if (!this.shouldThrottle(msg)) {
        this.sendToMain({
          level: 'warn',
          tag: 'console:warn',
          message: msg,
          timestamp: new Date().toISOString()
        })
      }
    }
  }

  public log(level: LogLevel, tag: string, message: string, details?: unknown): void {
    let detailsStr: string | undefined
    if (details instanceof Error) {
      detailsStr = details.stack || details.message
    } else if (details !== undefined && details !== null) {
      try {
        detailsStr = typeof details === 'string' ? details : JSON.stringify(details)
      } catch {
        detailsStr = String(details)
      }
    }

    this.sendToMain({
      level,
      tag,
      message,
      details: detailsStr,
      timestamp: new Date().toISOString()
    })
  }

  public error(tag: string, message: string, details?: unknown): void {
    this.log('error', tag, message, details)
  }

  public async openGitHubIssue(
    customDescription?: string
  ): Promise<{ success: boolean; report: string }> {
    return await window.api.diagnostics.openGitHubIssue(customDescription)
  }
}

export const logger = RendererLogger.getInstance()
