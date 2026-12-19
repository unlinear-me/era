import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import { Worker } from 'worker_threads'
import zlib from 'zlib'
import Database from 'better-sqlite3'
export interface SnapshotSource {
  getDataPath(): string
  backupDatabaseToFile(destPath: string): Promise<unknown>
}
import { initDatabaseSchema, SCHEMA_VERSION } from '../db/databaseSchema'
import type { SnapshotWorkerInput, SnapshotWorkerResult } from './snapshotWorker'

const gzip = promisify(zlib.gzip)
const gunzip = promisify(zlib.gunzip)

const MAX_SNAPSHOT_BYTES = 1024 * 1024 * 1024
// Built next to the main bundle as an entry of its own; the tests run it from source
const WORKER_FILE = path.join(__dirname, `snapshotWorker${path.extname(__filename)}`)

export interface Snapshot {
  content: Buffer
  /** Fingerprint of the user's data, equal for two snapshots with the same records. */
  dataHash: string
  isEmpty: boolean
}

const TEMP_DIR_PREFIX = 'cloud-backup-'

/** Removes the working folders a backup or restore left behind when the app stopped mid-way. */
export function removeLeftoverSnapshotDirs(parent: string): void {
  let names: string[]
  try {
    names = fs.readdirSync(parent)
  } catch {
    return
  }
  for (const name of names) {
    if (!name.startsWith(TEMP_DIR_PREFIX)) continue
    try {
      fs.rmSync(path.join(parent, name), { recursive: true, force: true })
    } catch {
      // Still open somewhere; the next start tries again
    }
  }
}

async function withTempDir<T>(parent: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.promises.mkdtemp(path.join(parent, TEMP_DIR_PREFIX))
  try {
    return await fn(dir)
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
}

function assertIntact(db: Database.Database): void {
  const [result] = db.pragma('integrity_check') as { integrity_check: string }[]
  if (result?.integrity_check !== 'ok') throw new Error('The backup failed its integrity check')
}

/** Strips device state from a copied database, compacts and checks it, and hashes its data. */
function prepareInWorker(file: string): Promise<{ dataHash: string; isEmpty: boolean }> {
  return new Promise((resolve, reject) => {
    const input: SnapshotWorkerInput = { file }
    const worker = new Worker(WORKER_FILE, { workerData: input })
    let settled = false
    worker.once('message', (result: SnapshotWorkerResult) => {
      settled = true
      if (result.ok) resolve({ dataHash: result.dataHash, isEmpty: result.isEmpty })
      else reject(new Error(result.message))
    })
    worker.once('error', (err) => {
      settled = true
      reject(err)
    })
    worker.once('exit', (code) => {
      if (!settled) reject(new Error(`The backup worker stopped with code ${code}`))
    })
  })
}

/** Takes a consistent, compressed copy of the database without sign-in or sync state. */
export async function createSnapshot(dataManager: SnapshotSource): Promise<Snapshot> {
  return withTempDir(dataManager.getDataPath(), async (dir) => {
    const file = path.join(dir, 'snapshot.db')
    await dataManager.backupDatabaseToFile(file)
    const summary = await prepareInWorker(file)
    return { content: await gzip(await fs.promises.readFile(file)), ...summary }
  })
}

/** Unpacks and verifies a snapshot, upgrades its schema and passes it to `fn`. */
export async function openSnapshot<T>(
  dataPath: string,
  content: Buffer,
  fn: (snapshot: Database.Database) => T
): Promise<T> {
  const isGzip = content[0] === 0x1f && content[1] === 0x8b
  const raw = isGzip ? await gunzip(content, { maxOutputLength: MAX_SNAPSHOT_BYTES }) : content
  return withTempDir(dataPath, async (dir) => {
    const file = path.join(dir, 'restore.db')
    await fs.promises.writeFile(file, raw)
    const db = new Database(file)
    try {
      db.pragma('trusted_schema = OFF')
      assertIntact(db)
      const version = db.pragma('user_version', { simple: true }) as number
      if (version > SCHEMA_VERSION) {
        throw new Error('This backup was made by a newer version of era. Update era first.')
      }
      const hasGoals = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'daily_goals'")
        .get()
      if (!hasGoals) throw new Error('This file is not an era backup')
      db.pragma('journal_mode = DELETE')
      initDatabaseSchema(db)
      return fn(db)
    } finally {
      db.close()
    }
  })
}
