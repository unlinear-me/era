/**
 * Prepares a copied database for upload off the main thread: VACUUM, the integrity check and the
 * data hash can take long enough on a large database to stall the app's timers, which then mistake
 * the stall for sleep. Imports nothing but Node and better-sqlite3, so it runs on its own.
 */
import crypto from 'node:crypto'
import { parentPort, workerData } from 'node:worker_threads'
import Database from 'better-sqlite3'

export interface SnapshotWorkerInput {
  file: string
}

export type SnapshotWorkerResult =
  { ok: true; dataHash: string; isEmpty: boolean } | { ok: false; message: string }

const DEVICE_SETTINGS = ['driveRefreshToken', 'syncProvider']
const DATA_TABLES = [
  'learning_items',
  'learning_questions',
  'learning_reviews',
  'learning_offers',
  'horizon_goals',
  'daily_goals',
  'logs',
  'group_colors'
]

function prepare(file: string): { dataHash: string; isEmpty: boolean } {
  const db = new Database(file)
  try {
    db.pragma('journal_mode = DELETE')
    db.exec('DELETE FROM sync_state')
    const dropSetting = db.prepare('DELETE FROM settings WHERE key = ?')
    DEVICE_SETTINGS.forEach((key) => dropSetting.run(key))
    db.exec('VACUUM') // deleted values would otherwise stay readable in free pages
    const [result] = db.pragma('integrity_check') as { integrity_check: string }[]
    if (result?.integrity_check !== 'ok') throw new Error('The backup failed its integrity check')

    const hash = crypto.createHash('sha256')
    let rows = 0
    for (const table of DATA_TABLES) {
      hash.update(`\n${table}\n`)
      for (const row of db.prepare(`SELECT * FROM ${table} ORDER BY 1`).raw().iterate()) {
        hash.update(JSON.stringify(row))
        rows++
      }
    }
    return { dataHash: hash.digest('hex'), isEmpty: rows === 0 }
  } finally {
    db.close()
  }
}

if (parentPort) {
  const { file } = workerData as SnapshotWorkerInput
  let result: SnapshotWorkerResult
  try {
    result = { ok: true, ...prepare(file) }
  } catch (err) {
    result = { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
  parentPort.postMessage(result)
}
