export interface CleanCacheResult {
  success: boolean
  freedBytes: number
  cleanedFiles: string[]
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type ClientLogPayload = {
  level: LogLevel
  message: string
  tag?: string
  details?: string
  timestamp?: string
}
