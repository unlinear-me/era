import { randomInt, randomUUID } from 'crypto'
import type Database from 'better-sqlite3'
import { shiftDate } from '@shared/date'
import type {
  StudyExportPreview,
  StudyGroup,
  StudyIdea,
  StudyIdeaState,
  StudyQuizItem,
  StudyRecord,
  StudySummary
} from '@shared/types/study'
import type { SettingsRepository } from '../repositories/SettingsRepository'

const MAX_STUDY_FILE_BYTES = 1024 * 1024
const EXPECTED_IDEA_COUNT = 16
const DEFAULT_LIMIT_SECONDS = 600
const QUIZ_DELAY_DAYS = 7

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

interface StudyRow {
  id: string
  data: string
  createdAt: string
  updatedAt: string
}

export function validateStudyFileJson(raw: string): {
  title: string
  limitSeconds: number
  ideas: StudyIdea[]
} {
  if (Buffer.byteLength(raw, 'utf8') > MAX_STUDY_FILE_BYTES) {
    throw new Error('Study file exceeds 1 MB limit.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Study file is not valid JSON.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid study file format.')
  }
  const obj = parsed as Record<string, unknown>
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 120)
      : 'Untitled study'
  const rawLimit = obj.limitMinutes
  const limitSeconds =
    typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit <= 60
      ? Math.round(rawLimit * 60)
      : DEFAULT_LIMIT_SECONDS

  if (!Array.isArray(obj.ideas) || obj.ideas.length !== EXPECTED_IDEA_COUNT) {
    throw new Error(`Study file must contain exactly ${EXPECTED_IDEA_COUNT} ideas.`)
  }
  const seenIds = new Set<string>()
  const ideas: StudyIdea[] = obj.ideas.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') throw new Error(`Invalid idea at index ${idx}.`)
    const item = entry as Record<string, unknown>
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 64)
        : `idea-${idx + 1}`
    if (seenIds.has(id)) throw new Error(`Duplicate idea ID "${id}".`)
    seenIds.add(id)
    if (typeof item.title !== 'string' || !item.title.trim()) {
      throw new Error(`Idea "${id}" is missing a title.`)
    }
    if (typeof item.description !== 'string' || !item.description.trim()) {
      throw new Error(`Idea "${id}" is missing a description.`)
    }
    if (!Array.isArray(item.questions) || item.questions.length !== 2) {
      throw new Error(`Idea "${id}" must have exactly 2 quiz questions.`)
    }
    const questions = item.questions.map((q, qIdx) => {
      if (!q || typeof q !== 'object') {
        throw new Error(`Invalid question ${qIdx + 1} for idea "${id}".`)
      }
      const qr = q as Record<string, unknown>
      if (typeof qr.question !== 'string' || !qr.question.trim()) {
        throw new Error(`Question ${qIdx + 1} for idea "${id}" is missing text.`)
      }
      if (typeof qr.key !== 'string' || !qr.key.trim()) {
        throw new Error(`Question ${qIdx + 1} for idea "${id}" is missing its key.`)
      }
      return {
        question: qr.question.trim().slice(0, 2000),
        key: qr.key.trim().slice(0, 2000)
      }
    })
    return {
      id,
      title: item.title.trim().slice(0, 120),
      description: item.description.trim().slice(0, 500),
      questions
    }
  })
  return { title, limitSeconds, ideas }
}

export class StudyService {
  private readonly db: Database.Database
  private readonly settingsRepo: SettingsRepository

  constructor(db: Database.Database, settingsRepo: SettingsRepository) {
    this.db = db
    this.settingsRepo = settingsRepo
  }

  private saveRecord(record: StudyRecord): void {
    const now = new Date().toISOString()
    this.db
      .prepare(
        `INSERT INTO studies (id, data, createdAt, updatedAt)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt`
      )
      .run(record.id, JSON.stringify(record), record.createdAt, now)
  }

  private loadRecord(studyId: string): StudyRecord | null {
    const row = this.db
      .prepare('SELECT id, data, createdAt, updatedAt FROM studies WHERE id = ?')
      .get(studyId) as StudyRow | undefined
    if (!row) return null
    return JSON.parse(row.data) as StudyRecord
  }

  private toSummary(record: StudyRecord): StudySummary {
    const today = this.settingsRepo.getTodayDate()
    const ideaMap = new Map(record.ideas.map((i) => [i.id, i]))
    const ideas = record.states.map((s) => {
      const idea = ideaMap.get(s.ideaId)!
      const quizOpen = Boolean(s.quizDueDay && today >= s.quizDueDay)
      const quizCompleted = (s.answers?.length ?? 0) >= idea.questions.length
      return {
        id: idea.id,
        title: idea.title,
        description: idea.description,
        group: s.group,
        secondsUsed: s.secondsUsed,
        remainingSeconds: Math.max(0, record.limitSeconds - s.secondsUsed),
        lastStudiedDay: s.lastStudiedDay,
        quizDueDay: s.quizDueDay,
        quizOpen,
        quizCompleted
      }
    })
    const completedQuizCount = ideas.filter((i) => i.quizCompleted).length
    return {
      id: record.id,
      title: record.title,
      limitSeconds: record.limitSeconds,
      createdAt: record.createdAt,
      firstGroup: record.firstGroup,
      ideas,
      totalIdeas: ideas.length,
      completedQuizCount,
      finished: completedQuizCount === ideas.length
    }
  }

  public importFromJson(raw: string): StudySummary {
    const validated = validateStudyFileJson(raw)
    const shuffled = shuffle(validated.ideas)
    const half = shuffled.length / 2
    const groupById = new Map<string, StudyGroup>()
    shuffled.forEach((idea, idx) => {
      groupById.set(idea.id, idx < half ? 'mad' : 'plain')
    })
    const firstGroup: StudyGroup = randomInt(2) === 0 ? 'mad' : 'plain'
    const states: StudyIdeaState[] = validated.ideas.map((idea) => ({
      ideaId: idea.id,
      group: groupById.get(idea.id)!,
      secondsUsed: 0
    }))
    const record: StudyRecord = {
      id: randomUUID(),
      title: validated.title,
      limitSeconds: validated.limitSeconds,
      createdAt: new Date().toISOString(),
      firstGroup,
      ideas: validated.ideas,
      states,
      quizOrder: shuffle(validated.ideas.map((i) => i.id))
    }
    this.saveRecord(record)
    return this.toSummary(record)
  }

  public listStudies(): StudySummary[] {
    const rows = this.db
      .prepare('SELECT id, data, createdAt, updatedAt FROM studies ORDER BY createdAt DESC')
      .all() as StudyRow[]
    return rows.map((r) => this.toSummary(JSON.parse(r.data) as StudyRecord))
  }

  public getStudy(studyId: string): StudySummary | null {
    const record = this.loadRecord(studyId)
    return record ? this.toSummary(record) : null
  }

  public logStudyTime(payload: { studyId: string; ideaId: string; seconds: number }): StudySummary {
    const record = this.loadRecord(payload.studyId)
    if (!record) throw new Error(`Study "${payload.studyId}" not found`)
    const state = record.states.find((s) => s.ideaId === payload.ideaId)
    if (!state) throw new Error(`Idea "${payload.ideaId}" not found in study`)
    const delta = Math.max(0, Math.min(payload.seconds, record.limitSeconds - state.secondsUsed))
    const today = this.settingsRepo.getTodayDate()
    state.secondsUsed = Math.min(record.limitSeconds, state.secondsUsed + delta)
    state.lastStudiedAt = new Date().toISOString()
    state.lastStudiedDay = today
    state.quizDueDay = shiftDate(today, QUIZ_DELAY_DAYS)
    this.saveRecord(record)
    return this.toSummary(record)
  }

  public getStudyQuiz(studyId: string): StudyQuizItem[] {
    const record = this.loadRecord(studyId)
    if (!record) throw new Error(`Study "${studyId}" not found`)
    const today = this.settingsRepo.getTodayDate()
    const ideaMap = new Map(record.ideas.map((i) => [i.id, i]))
    const stateMap = new Map(record.states.map((s) => [s.ideaId, s]))
    const open: StudyQuizItem[] = []
    for (const ideaId of record.quizOrder) {
      const state = stateMap.get(ideaId)
      const idea = ideaMap.get(ideaId)
      if (!state || !idea || !state.quizDueDay || today < state.quizDueDay) continue
      const answered = new Set((state.answers ?? []).map((a) => a.questionIndex))
      if (answered.size >= idea.questions.length) continue
      open.push({
        ideaId: idea.id,
        title: idea.title,
        description: idea.description,
        questions: idea.questions
          .map((q, questionIndex) => ({ questionIndex, question: q.question }))
          .filter((q) => !answered.has(q.questionIndex))
      })
    }
    return open
  }

  public submitStudyAnswer(payload: {
    studyId: string
    ideaId: string
    questionIndex: number
    said: string
  }): StudySummary {
    const record = this.loadRecord(payload.studyId)
    if (!record) throw new Error(`Study "${payload.studyId}" not found`)
    const state = record.states.find((s) => s.ideaId === payload.ideaId)
    const idea = record.ideas.find((i) => i.id === payload.ideaId)
    if (!state || !idea) throw new Error(`Idea "${payload.ideaId}" not found`)
    const today = this.settingsRepo.getTodayDate()
    if (!state.quizDueDay || today < state.quizDueDay) {
      throw new Error('Quiz is not open yet for this idea.')
    }
    const answers = state.answers ?? []
    if (!answers.some((a) => a.questionIndex === payload.questionIndex)) {
      answers.push({
        questionIndex: payload.questionIndex,
        said: payload.said.trim().slice(0, 4000),
        answeredAt: new Date().toISOString()
      })
    }
    state.answers = answers
    this.saveRecord(record)
    return this.toSummary(record)
  }

  public buildExportPreview(studyId: string): StudyExportPreview {
    const record = this.loadRecord(studyId)
    if (!record) throw new Error(`Study "${studyId}" not found`)
    const summary = this.toSummary(record)
    const stateMap = new Map(record.states.map((s) => [s.ideaId, s]))
    const anonymousId = record.id

    const answersPayload = {
      v: 1,
      studyId: anonymousId,
      title: record.title,
      limitMinutes: Math.round(record.limitSeconds / 60),
      finished: summary.finished,
      ideas: record.quizOrder.map((ideaId) => {
        const idea = record.ideas.find((i) => i.id === ideaId)!
        const state = stateMap.get(ideaId)!
        const answeredDay = state.answers?.[0]?.answeredAt?.slice(0, 10)
        const delayDays =
          state.lastStudiedDay && answeredDay
            ? Math.round((Date.parse(answeredDay) - Date.parse(state.lastStudiedDay)) / 86_400_000)
            : null
        return {
          ideaId: idea.id,
          title: idea.title,
          minutesUsed: Math.round((state.secondsUsed / 60) * 100) / 100,
          quizDelayDays: delayDays,
          answers: (state.answers ?? []).map((a) => ({
            questionIndex: a.questionIndex,
            question: idea.questions[a.questionIndex]?.question ?? '',
            said: a.said
          }))
        }
      })
    }

    const keyPayload = {
      v: 1,
      studyId: anonymousId,
      firstGroup: record.firstGroup,
      finished: summary.finished,
      groups: record.states.map((s) => ({ ideaId: s.ideaId, group: s.group })),
      keys: record.ideas.map((i) => ({
        ideaId: i.id,
        questions: i.questions.map((q, idx) => ({ questionIndex: idx, key: q.key }))
      }))
    }

    return {
      studyId: anonymousId,
      finished: summary.finished,
      answersJson: JSON.stringify(answersPayload, null, 2),
      keyJson: JSON.stringify(keyPayload, null, 2)
    }
  }
}
