import fs from 'fs'
import os from 'os'
import path from 'path'
import type Database from 'better-sqlite3'
import type {
  ConnectMadResult,
  ImportMadPasteResult,
  MadLinkStatus,
  MadPastePreview,
  MadRejectedLine
} from '@shared/types/madLink'
import { logger } from '../platform/logger'
import type { LearningRepository } from '../repositories/LearningRepository'
import type { LearningOffersRepository } from '../repositories/LearningOffersRepository'
import type { SettingsRepository } from '../repositories/SettingsRepository'
import type { LearningService } from '../services/LearningService'
import { MAD_MAX_FILE_BYTES, MAD_MAX_FILES, MAD_SLUG_RE, parseMadLogContent } from './parseLog'
import { parseMadPaste } from './parsePaste'
import { importMadRecords } from './importLog'
import { buildMadCopyText } from './copyText'
import { writeMadBackFiles } from './writeBack'

const STATE_CONNECTED = 'madLinkConnected'
const STATE_FOLDER = 'madLinkFolder'
const STATE_LAST_READ = 'madLinkLastReadAt'
const STATE_LAST_WRITE = 'madLinkLastWriteAt'
const STATE_FOLDER_TOPICS = 'madLinkFolderTopics'
const POLL_INTERVAL_MS = 60_000
const DAY_MS = 24 * 60 * 60 * 1000

export function getDefaultMadFolderPath(): string {
  return path.join(os.homedir(), 'mad-learning')
}

export class MadLinkService {
  private readonly db: Database.Database
  private readonly learningRepo: LearningRepository
  private readonly offersRepo: LearningOffersRepository
  private readonly settingsRepo: SettingsRepository
  private readonly learningService: LearningService
  private readonly userDataPath: string
  private readonly onImported: () => Promise<void>

  private readonly fileStats = new Map<string, string>()
  private rejected: MadRejectedLine[] = []
  private lastError: string | undefined
  private pollTimer: NodeJS.Timeout | null = null
  private syncQueue: Promise<void> = Promise.resolve()

  constructor(deps: {
    db: Database.Database
    learningRepo: LearningRepository
    offersRepo: LearningOffersRepository
    settingsRepo: SettingsRepository
    learningService: LearningService
    userDataPath: string
    onImported: () => Promise<void>
  }) {
    this.db = deps.db
    this.learningRepo = deps.learningRepo
    this.offersRepo = deps.offersRepo
    this.settingsRepo = deps.settingsRepo
    this.learningService = deps.learningService
    this.userDataPath = deps.userDataPath
    this.onImported = deps.onImported
  }

  public getDefaultFolder(): string {
    return getDefaultMadFolderPath()
  }

  private getState(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM sync_state WHERE key = ?').get(key) as
      { value: string | null } | undefined
    return row?.value ?? null
  }

  private setState(key: string, value: string | null): void {
    if (value === null) {
      this.db.prepare('DELETE FROM sync_state WHERE key = ?').run(key)
    } else {
      this.db
        .prepare('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)')
        .run(key, value)
    }
  }

  public isConnected(): boolean {
    return this.getState(STATE_CONNECTED) === '1' && Boolean(this.getState(STATE_FOLDER))
  }

  public getFolderPath(): string | undefined {
    return this.getState(STATE_FOLDER) ?? undefined
  }

  public isTopicFolderLinked(topicId: string): boolean {
    if (!this.isConnected() || !topicId.startsWith('mad:')) return false
    const raw = this.getState(STATE_FOLDER_TOPICS)
    if (!raw) return false
    try {
      const slugs = JSON.parse(raw) as string[]
      return slugs.includes(topicId.slice(4))
    } catch {
      return false
    }
  }

  public validateFolder(folderPath: string): string | null {
    const resolved = path.resolve(folderPath)
    const root = path.parse(resolved).root
    if (resolved.toLowerCase() === root.toLowerCase()) {
      return 'Choose a dedicated folder, not a drive root.'
    }
    if (resolved.toLowerCase() === path.resolve(os.homedir()).toLowerCase()) {
      return 'Choose a subfolder inside your home directory, not the home folder itself.'
    }
    const userDataResolved = path.resolve(this.userDataPath).toLowerCase()
    if (
      resolved.toLowerCase() === userDataResolved ||
      resolved.toLowerCase().startsWith(`${userDataResolved}${path.sep}`)
    ) {
      return "Choose a folder outside era's own data directory."
    }
    return null
  }

  public getStatus(): MadLinkStatus {
    const connected = this.isConnected()
    const folderPath = this.getFolderPath()
    const madTopics = new Set(
      this.learningRepo
        .getAllItems()
        .filter((i) => i.source === 'mad')
        .map((i) => i.topicId)
    )
    const budget = this.learningService.getBudgetInfo()
    return {
      connected,
      folderPath: connected ? folderPath : undefined,
      defaultFolderPath: this.getDefaultFolder(),
      lastReadAt: this.getState(STATE_LAST_READ) ?? undefined,
      hasTopics: madTopics.size > 0,
      topicCount: madTopics.size,
      rejectedCount: this.rejected.length,
      rejected: this.rejected.slice(0, 50),
      acceptNew: budget.acceptNew,
      lastError: this.lastError
    }
  }

  public start(): void {
    this.stop()
    if (!this.isConnected()) return
    void this.syncNow()
    this.pollTimer = setInterval(() => void this.syncNow(), POLL_INTERVAL_MS)
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  public async connect(folderPath: string): Promise<ConnectMadResult> {
    const err = this.validateFolder(folderPath)
    if (err) return { success: false, error: err }
    const resolved = path.resolve(folderPath)
    try {
      fs.mkdirSync(resolved, { recursive: true })
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Unable to access folder'
      }
    }
    this.setState(STATE_CONNECTED, '1')
    this.setState(STATE_FOLDER, resolved)
    this.fileStats.clear()
    this.lastError = undefined
    await this.syncNow({ forceWriteBack: true })
    this.start()
    return { success: true, status: this.getStatus() }
  }

  public async disconnect(removeImported: boolean): Promise<void> {
    this.stop()
    const folder = this.getFolderPath()
    this.setState(STATE_CONNECTED, null)
    this.setState(STATE_FOLDER, null)
    this.setState(STATE_FOLDER_TOPICS, null)
    this.fileStats.clear()
    this.rejected = []

    if (folder) {
      try {
        await writeMadBackFiles({
          folderPath: folder,
          linked: false,
          today: this.settingsRepo.getTodayDate(),
          rejected: [],
          learningRepo: this.learningRepo,
          offersRepo: this.offersRepo,
          learningService: this.learningService
        })
      } catch (err) {
        logger.warn('mad-link', 'Failed to write unlinked schedule.json on disconnect:', err)
      }
    }

    if (removeImported) {
      const topicIds = this.learningRepo.removeAllMadData()
      this.offersRepo.deleteForTopics(topicIds)
      await this.onImported()
    }
  }

  public async handleDeleteAllData(): Promise<void> {
    this.stop()
    const folder = this.getFolderPath()
    this.setState(STATE_CONNECTED, null)
    this.setState(STATE_FOLDER, null)
    this.setState(STATE_FOLDER_TOPICS, null)
    this.setState(STATE_LAST_READ, null)
    this.setState(STATE_LAST_WRITE, null)
    this.fileStats.clear()
    this.rejected = []
    if (folder) {
      const eraDir = path.join(folder, 'era')
      for (const name of ['schedule.json', 'answers.jsonl']) {
        try {
          fs.rmSync(path.join(eraDir, name), { force: true })
        } catch (err) {
          logger.debug('mad-link', `Failed to remove ${name} during deleteAllData:`, err)
        }
      }
    }
  }

  public refresh(): Promise<void> {
    return this.syncNow()
  }

  public wipeEraFiles(): Promise<void> {
    return this.handleDeleteAllData()
  }

  public scheduleWriteBack(): void {
    if (!this.isConnected()) return
    void this.syncNow({ forceWriteBack: true })
  }

  public syncNow(options: { forceWriteBack?: boolean } = {}): Promise<void> {
    this.syncQueue = this.syncQueue.then(async () => {
      if (!this.isConnected()) return
      const folder = this.getFolderPath()
      if (!folder) return
      try {
        const importedAny = await this.importFolder(folder)
        const lastWrite = Number(this.getState(STATE_LAST_WRITE) ?? 0)
        const dueDailyWrite = Date.now() - lastWrite >= DAY_MS
        if (options.forceWriteBack || importedAny || dueDailyWrite) {
          await writeMadBackFiles({
            folderPath: folder,
            linked: true,
            today: this.settingsRepo.getTodayDate(),
            rejected: this.rejected,
            learningRepo: this.learningRepo,
            offersRepo: this.offersRepo,
            learningService: this.learningService
          })
          this.setState(STATE_LAST_WRITE, String(Date.now()))
        }
        this.lastError = undefined
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        this.lastError = msg
        logger.warn('mad-link', 'MAD link sync failed:', msg)
      }
    })
    return this.syncQueue
  }

  private async importFolder(folderPath: string): Promise<boolean> {
    const logDir = path.join(folderPath, 'log')
    if (!fs.existsSync(logDir)) return false

    const realRoot = fs.realpathSync(folderPath)
    const entries = fs
      .readdirSync(logDir, { withFileTypes: true })
      .filter((d) => d.name.endsWith('.jsonl'))
      .slice(0, MAD_MAX_FILES)

    const today = this.settingsRepo.getTodayDate()
    const folderSlugs: string[] = []
    const allRejected: MadRejectedLine[] = []
    let changed = false

    for (const entry of entries) {
      const slug = entry.name.slice(0, -'.jsonl'.length)
      if (!MAD_SLUG_RE.test(slug)) continue
      const candidate = path.join(logDir, entry.name)
      const prefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`
      const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
      let raw: string
      let realFile: string
      let sig: string
      let handle: fs.promises.FileHandle | undefined
      try {
        realFile = fs.realpathSync(candidate)
        if (!realFile.startsWith(prefix)) continue
        handle = await fs.promises.open(realFile, flags)
        const stat = await handle.stat()
        if (!stat.isFile() || stat.size > MAD_MAX_FILE_BYTES) continue
        folderSlugs.push(slug)
        sig = `${stat.size}:${stat.mtimeMs}`
        if (this.fileStats.get(realFile) === sig) continue
        raw = await handle.readFile({ encoding: 'utf-8' })
      } catch {
        continue
      } finally {
        await handle?.close()
      }
      const parsed = parseMadLogContent(slug, raw, today)
      const summary = importMadRecords(this.learningRepo, this.offersRepo, parsed.records, {
        sourceFile: `log/${entry.name}`
      })
      allRejected.push(...parsed.rejected, ...summary.heldBack)
      this.fileStats.set(realFile, sig)
      if (
        summary.conceptsAdded > 0 ||
        summary.questionsAdded > 0 ||
        summary.reviewsAdded > 0 ||
        summary.offersAdded > 0
      ) {
        changed = true
      }
      this.setState(STATE_LAST_READ, new Date().toISOString())
    }

    this.setState(STATE_FOLDER_TOPICS, JSON.stringify(folderSlugs))
    this.rejected = allRejected
    if (changed) await this.onImported()
    return changed
  }

  public previewPaste(text: string): MadPastePreview {
    const today = this.settingsRepo.getTodayDate()
    const parsed = parseMadPaste(text, today)
    if (!parsed.valid) {
      return {
        valid: false,
        error: parsed.error,
        conceptCount: 0,
        newConceptCount: 0,
        questionCount: 0,
        newQuestionCount: 0,
        answerCount: 0,
        newAnswerCount: 0,
        alreadyImported: false,
        rejected: parsed.rejected
      }
    }
    const concepts = parsed.records.filter(
      (r): r is Extract<typeof r, { kind: 'concept' }> => r.kind === 'concept'
    )
    const questions = parsed.records.filter(
      (r): r is Extract<typeof r, { kind: 'question' }> => r.kind === 'question'
    )
    const answers = parsed.records.filter(
      (r): r is Extract<typeof r, { kind: 'review' | 'taught' }> =>
        r.kind === 'review' || r.kind === 'taught'
    )
    const newConceptCount = concepts.filter((c) => !this.learningRepo.getItemById(c.itemId)).length
    const newQuestionCount = questions.filter(
      (q) => !this.learningRepo.getQuestionById(q.id)
    ).length
    const newAnswerCount = answers.filter((a) => !this.learningRepo.getReviewById(a.id)).length
    const alreadyImported =
      parsed.records.length > 0 &&
      newConceptCount === 0 &&
      newQuestionCount === 0 &&
      newAnswerCount === 0
    return {
      valid: true,
      topicSlug: parsed.topicSlug,
      topicTitle: parsed.topicTitle,
      day: parsed.day,
      conceptCount: concepts.length,
      newConceptCount,
      questionCount: questions.length,
      newQuestionCount,
      answerCount: answers.length,
      newAnswerCount,
      alreadyImported,
      rejected: parsed.rejected
    }
  }

  public async importPaste(text: string, day: string): Promise<ImportMadPasteResult> {
    const today = this.settingsRepo.getTodayDate()
    const parsed = parseMadPaste(text, today, day)
    if (!parsed.valid || !parsed.topicSlug || !parsed.topicTitle) {
      return { success: false, error: parsed.error ?? 'Invalid MAD block' }
    }
    const summary = importMadRecords(this.learningRepo, this.offersRepo, parsed.records, {
      reviveDeletedOnConcept: true,
      sourceFile: 'paste'
    })
    await this.onImported()
    this.scheduleWriteBack()
    return {
      success: true,
      topicSlug: parsed.topicSlug,
      topicTitle: parsed.topicTitle,
      conceptsAdded: summary.conceptsAdded,
      questionsAdded: summary.questionsAdded,
      reviewsAdded: summary.reviewsAdded,
      rejected: [
        ...parsed.rejected,
        ...summary.heldBack.map((h) => ({ line: h.line, reason: h.reason }))
      ]
    }
  }

  public getCopyText(topicId: string): string {
    return buildMadCopyText(this.learningRepo, topicId, this.settingsRepo.getTodayDate())
  }
}
