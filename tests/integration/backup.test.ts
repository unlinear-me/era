import { gzipSync } from 'zlib'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  utimesSync,
  writeFileSync
} from 'fs'
import { join } from 'path'
import Database from 'better-sqlite3'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { recoverMissing } from '../../src/main/backup/recover'
import { createSnapshot, openSnapshot, type Snapshot } from '../../src/main/backup/snapshot'
import { maybePerformDailyBackup } from '../../src/main/backup/dataBackup'
import { DataManager } from '../../src/main/db/dataManager'
import { openData, tempDir } from '../support/device'
import { makeLog } from '../support/factories'

const DATE = '2026-03-10'

/** A database with a bit of everything that refers to each other. */
async function seed(data: DataManager): Promise<{ taskId: string; logId: string }> {
  const task = await data.goalsRepo.addGoal(DATE, 'Report', undefined, 'n', 'work', 'red')
  const log = makeLog(`${DATE}T09:00:00`, `${DATE}T09:30:00`, { goalId: task.id })
  await data.logsRepo.appendLog(DATE, log)
  data.settingsRepo.setGroupColor('work', 'red')
  const item = data.learningRepo.createEraItem({
    id: `item-${task.id}`,
    title: 'Topic',
    originDate: DATE,
    originalGoalId: task.id
  })
  await data.goalsRepo.updateGoal(DATE, {
    ...task,
    recallTopicId: item.topicId,
    recallTaskKind: 'recall'
  })
  return { taskId: task.id, logId: log.id }
}

/** A task with time logged on it, carried over to the next day. */
async function seedCarried(): Promise<{ source: DataManager; carriedId: string }> {
  const source = openData()
  const task = await source.goalsRepo.addGoal(DATE, 'Report')
  const log = makeLog(`${DATE}T09:00:00`, `${DATE}T09:30:00`, { goalId: task.id })
  await source.logsRepo.appendLog(DATE, log)
  const carried = await source.goalsRepo.carryGoal(DATE, '2026-03-11', task.id)
  return { source, carriedId: carried.id }
}

const restore = (
  data: DataManager,
  { content }: Snapshot
): Promise<ReturnType<typeof recoverMissing>> =>
  openSnapshot(data.getDataPath(), content, (db) => recoverMissing(data, db))

describe('cloud backups', () => {
  it('contain the data but no sign-in', async () => {
    const data = openData()
    await seed(data)
    data.settingsRepo.patchSettings({ driveRefreshToken: 'secret-token' })
    const { content, isEmpty } = await createSnapshot(data)
    expect(isEmpty).toBe(false)

    await openSnapshot(data.getDataPath(), content, (db) => {
      expect(db.serialize().includes('secret-token')).toBe(false)
      expect(db.prepare('SELECT count(*) FROM sync_state').pluck().get()).toBe(0)
      expect(db.prepare('SELECT title FROM daily_goals').pluck().get()).toBe('Report')
    })
  })

  it('have the same fingerprint until the data changes', async () => {
    const data = openData()
    await seed(data)
    const first = await createSnapshot(data)
    data.settingsRepo.setSyncManifest({ version: 1, lastSyncedAt: 5, files: {} })
    expect((await createSnapshot(data)).dataHash).toBe(first.dataHash)
    await data.goalsRepo.addGoal(DATE, 'Another')
    expect((await createSnapshot(data)).dataHash).not.toBe(first.dataHash)
  })

  it('bring back deleted records with their links', async () => {
    const data = openData()
    const { taskId } = await seed(data)
    const snapshot = await createSnapshot(data)
    await data.goalsRepo.deleteGoal(taskId)

    expect((await restore(data, snapshot)).counts).toEqual({
      tasks: 1,
      logs: 0,
      learningItems: 0,
      horizonGoals: 0
    })
    expect((await data.goalsRepo.getGoals(DATE))[0]).toMatchObject({ id: taskId, note: 'n' })
    expect((await data.logsRepo.getLogs(DATE))[0].goalId).toBe(taskId)
  })

  it('bring back a check-in on several tasks with each task and its title', async () => {
    const source = openData()
    const log = makeLog(`${DATE}T09:00:00`, `${DATE}T09:30:00`, {
      goalId: 'a',
      goalIds: ['a', 'b'],
      goalTitles: ['Report', 'Slides']
    })
    await source.logsRepo.appendLog(DATE, log)
    const target = openData()
    await restore(target, await createSnapshot(source))
    expect((await target.logsRepo.getLogs(DATE))[0]).toMatchObject({
      goalIds: ['a', 'b'],
      goalTitles: ['Report', 'Slides']
    })
  })

  it('restore everything on an empty computer', async () => {
    const source = openData()
    const { taskId } = await seed(source)
    const target = openData()
    await restore(target, await createSnapshot(source))
    expect((await target.logsRepo.getLogs(DATE))[0].goalId).toBe(taskId)
    const [item] = target.learningRepo.getAllItems()
    expect(item.originalGoalId).toBe(taskId)
    expect((await target.goalsRepo.getGoalById(taskId))?.recallTopicId).toBe(item.topicId)
    expect(target.getGroupColors()).toEqual({ work: 'red' })
  })

  it('keep the time that was logged before a task was carried over', async () => {
    const { source, carriedId } = await seedCarried()
    const target = openData()
    const snapshot = await createSnapshot(source)
    expect((await restore(target, snapshot)).counts.tasks).toBe(1)
    expect((await restore(target, snapshot)).counts.tasks).toBe(0)
    expect(await target.analyticsService.getGoalLoggedMinutesMap([carriedId])).toEqual({
      [carriedId]: 30
    })
    expect(await target.goalsRepo.getGoals(DATE)).toEqual([])
  })

  it('do not bring back a task next to the copy it was carried to', async () => {
    const data = openData()
    const task = await data.goalsRepo.addGoal(DATE, 'Report')
    const snapshot = await createSnapshot(data)
    const copy = await data.goalsRepo.carryGoal(DATE, '2026-03-11', task.id)
    await data.goalsRepo.carryGoal('2026-03-11', '2026-03-12', copy.id)
    expect((await restore(data, snapshot)).counts.tasks).toBe(0)

    const [last] = await data.goalsRepo.getGoals('2026-03-12')
    await data.goalsRepo.deleteGoal(last.id)
    expect((await restore(data, snapshot)).counts.tasks).toBe(1)
  })

  it('never change records that still exist', async () => {
    const data = openData()
    const { taskId } = await seed(data)
    const snapshot = await createSnapshot(data)
    const task = (await data.goalsRepo.getGoalById(taskId))!
    await data.goalsRepo.updateGoal(DATE, { ...task, title: 'Newer' })
    expect((await restore(data, snapshot)).counts.tasks).toBe(0)
    expect((await data.goalsRepo.getGoalById(taskId))?.title).toBe('Newer')
  })

  it('bring back purged tasks under a new id, once, and relink their time', async () => {
    const data = openData()
    const { taskId } = await seed(data)
    const snapshot = await createSnapshot(data)
    await data.goalsRepo.deleteGoal(taskId)
    await data.goalsRepo.emptyTrash()

    await restore(data, snapshot)
    expect((await restore(data, snapshot)).counts.tasks).toBe(0)
    const goals = await data.goalsRepo.getGoals(DATE)
    expect(goals).toHaveLength(1)
    expect(goals[0].id).not.toBe(taskId)
    expect((await data.logsRepo.getLogs(DATE))[0].goalId).toBe(goals[0].id)
  })

  it('are refused when damaged, foreign or from a newer version', async () => {
    const data = openData()
    await seed(data)
    const open = (content: Buffer): Promise<unknown> =>
      openSnapshot(data.getDataPath(), content, () => 'opened')
    const database = (sql: string): Buffer => {
      const db = new Database(':memory:')
      db.exec(sql)
      const bytes = db.serialize()
      db.close()
      return gzipSync(bytes)
    }
    await expect(open(gzipSync(Buffer.from('not a database'.repeat(100))))).rejects.toThrow()
    await expect(open(database('CREATE TABLE notes (id)'))).rejects.toThrow('not an era backup')
    await expect(
      open(database('CREATE TABLE daily_goals (id); PRAGMA user_version = 999'))
    ).rejects.toThrow('newer version')
    expect(readdirSync(data.getDataPath()).filter((f) => f.startsWith('cloud-'))).toEqual([])
  })
})

it('local backups are made daily, also when the app stays open', async () => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']
  })
  const data = new DataManager()
  onTestFinished(() => {
    data.close()
    vi.useRealTimers()
  })
  const backups = join(data.getDataPath(), 'backups')
  const count = (): number =>
    existsSync(backups) ? readdirSync(backups).filter((f) => f.startsWith('era-backup-')).length : 0
  vi.advanceTimersByTime(3000)
  await vi.waitFor(() => expect(count()).toBe(1))
  // The age of a backup comes from its file
  const [file] = readdirSync(backups)
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000)
  utimesSync(join(backups, file), old, old)
  vi.advanceTimersByTime(61 * 60 * 1000)
  await vi.waitFor(() => expect(count()).toBe(2))
})

it('local backups keep weekly and monthly copies, not only the last few days', async () => {
  const dataPath = tempDir()
  const backups = join(dataPath, 'backups')
  mkdirSync(backups)
  const DAY_MS = 24 * 60 * 60 * 1000
  for (let days = 1; days <= 90; days++) {
    const file = join(backups, `era-backup-${days}.db`)
    writeFileSync(file, '')
    const time = new Date(Date.now() - days * DAY_MS)
    utimesSync(file, time, time)
  }
  const db = new Database(':memory:')
  onTestFinished(() => void db.close())

  await maybePerformDailyBackup(db, dataPath)

  const kept = readdirSync(backups).filter((f) => f.startsWith('era-backup-'))
  const ages = kept.map((f) => Number(/^era-backup-(\d+)\.db$/.exec(f)?.[1] ?? 0))
  // Today's new one and the six days before it, then roughly one a week and one a month
  expect(ages.filter((age) => age <= 6)).toHaveLength(7)
  expect(ages.some((age) => age > 30)).toBe(true)
  expect(kept.length).toBeLessThan(20)
})

describe('a damaged database', () => {
  const corrupt = (dir: string): string => {
    const path = join(dir, 'era.db')
    writeFileSync(path, 'this is not a database '.repeat(500))
    return path
  }

  it('is set aside and replaced by the newest backup that is intact', async () => {
    const dir = tempDir()
    const data = openData(dir)
    await seed(data)
    await data.backupDatabaseToFile(join(dir, 'backups', 'era-backup-2026-03-01.db'))
    data.close()
    writeFileSync(join(dir, 'backups', 'era-backup-2026-03-02.db'), 'damaged too')
    corrupt(dir)

    const recovered = openData(dir)
    expect((await recovered.goalsRepo.getGoals(DATE)).map((g) => g.title)).toEqual(['Report'])
    expect(recovered.corruptionRecovery?.restoredBackupAt).toEqual(expect.any(Number))
    const aside = readdirSync(dir).find((f) => /^era\.db\.corrupt\.\d+$/.test(f))!
    expect(readFileSync(join(dir, aside), 'utf8')).toContain('this is not a database')
  })

  it('a damaged backup can still be deleted after it was tried', () => {
    const dir = tempDir()
    const backup = join(dir, 'backups', 'era-backup-2026-03-02.db')
    mkdirSync(join(dir, 'backups'))
    writeFileSync(backup, 'damaged too')
    corrupt(dir)
    openData(dir)
    unlinkSync(backup)
  })

  it('without a backup the app starts empty and the file is still kept', async () => {
    const dir = tempDir()
    corrupt(dir)
    const recovered = openData(dir)
    expect(await recovered.goalsRepo.getAllGoalDates()).toEqual([])
    expect(recovered.corruptionRecovery).toEqual({ restoredBackupAt: null })
    expect(readdirSync(dir).some((f) => f.includes('.corrupt.'))).toBe(true)
  })

  it('a file that merely cannot be opened is left untouched', () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'era.db'))
    expect(() => openData(dir)).toThrow()
    expect(readdirSync(dir)).toEqual(['era.db'])
  })
})
