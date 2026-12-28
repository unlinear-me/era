import fs from 'fs'
import path from 'path'
import { logger } from './logger'

const fileWriteQueues = new Map<string, Promise<void>>()

/** Windows refuses a rename for a moment while another program (an antivirus) has the file open. */
const RENAME_RETRY_DELAYS_MS = [20, 50, 100, 200, 400]
const TRANSIENT_RENAME_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** Replaces the file in one step, so a crash leaves either the old or the new content. */
async function executeAtomicWrite(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath)
  await fs.promises.mkdir(dir, { recursive: true })
  const tempPath = path.join(
    dir,
    `.era-atomic-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`
  )
  await fs.promises.writeFile(tempPath, content, 'utf-8')
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(tempPath, filePath)
      return
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code
      const delay = RENAME_RETRY_DELAYS_MS[attempt]
      if (code && TRANSIENT_RENAME_CODES.has(code) && delay !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, delay))
        continue
      }
      // The old file stays as it was; the caller logs the failure
      await fs.promises.unlink(tempPath).catch((unlinkErr) => {
        logger.debug('platform:fs', 'Failed to unlink temp file on atomicWrite error:', unlinkErr)
      })
      throw err
    }
  }
}

export async function atomicWriteText(filePath: string, content: string): Promise<void> {
  const previous = fileWriteQueues.get(filePath) || Promise.resolve()
  const current = previous.then(
    () => executeAtomicWrite(filePath, content),
    () => executeAtomicWrite(filePath, content)
  )
  fileWriteQueues.set(filePath, current)
  // Cleanup only: the caller handles a failed write through the promise returned below, so
  // this branch must not leave a second, unhandled rejection
  const forget = (): void => {
    if (fileWriteQueues.get(filePath) === current) fileWriteQueues.delete(filePath)
  }
  current.then(forget, forget)
  return current
}

export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  return atomicWriteText(filePath, JSON.stringify(data, null, 2))
}
