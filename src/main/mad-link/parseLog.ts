import type { LearningQuestionMode, LearningReviewResult } from '@shared/types/learning'
import type { MadRejectedLine } from '@shared/types/madLink'
import { shiftDate } from '@shared/date'
import { stableId } from '../services/learningIds'

export const MAD_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const MAD_CONCEPT_RE = /^C[0-9]{1,4}$/
export const MAD_MAX_FILES = 200
export const MAD_MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAD_MAX_LINE_BYTES = 16 * 1024

export const MAD_LIMITS = {
  question: 2000,
  key: 2000,
  said: 4000,
  why: 200,
  title: 80,
  task: 500,
  ask: 500,
  minSeconds: 30,
  maxSeconds: 300,
  minMinutes: 5,
  maxMinutes: 60
} as const

export type ParsedMadRecord =
  | {
      kind: 'concept'
      topicSlug: string
      conceptRef: string
      itemId: string
      topicTitle: string
      name: string
      at: string
      day: string
      box?: 1 | 2 | 3 | 4 | 5
      due?: string
      retired?: boolean
    }
  | {
      kind: 'question'
      topicSlug: string
      conceptRef: string
      itemId: string
      id: string
      at: string
      day: string
      question: string
      answerKey: string
      why?: string
      mode: LearningQuestionMode
      seconds?: number
    }
  | {
      kind: 'review'
      topicSlug: string
      conceptRef: string
      itemId: string
      id: string
      at: string
      day: string
      question?: string
      answerKey?: string
      said?: string
      result: LearningReviewResult
      hints?: number
    }
  | {
      kind: 'implied' | 'taught'
      topicSlug: string
      conceptRef: string
      itemId: string
      id: string
      at: string
      day: string
    }
  | {
      kind: 'regrade'
      topicSlug: string
      conceptRef: string
      itemId: string
      id: string
      at: string
      day: string
      regradeOf: string
      result: LearningReviewResult
      reason?: string
    }
  | {
      kind: 'next'
      topicSlug: string
      id: string
      at: string
      day: string
      title: string
      minutes: number
    }
  | {
      kind: 'mission'
      topicSlug: string
      id: string
      at: string
      day: string
      title: string
      task: string
      ask: string
    }

const ISO_DAY_RE = /^(\d{4}-\d{2}-\d{2})/
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

export function madItemId(topicSlug: string, conceptRef: string): string {
  return `mad:${topicSlug}:${conceptRef}`
}

export function madTopicId(topicSlug: string): string {
  return `mad:${topicSlug}`
}

export function madQuestionId(
  topicSlug: string,
  conceptRef: string,
  question: string,
  key: string,
  mode: LearningQuestionMode
): string {
  return stableId('mad-q', topicSlug, conceptRef, question, key, mode)
}

function isPlainString(value: unknown, maxLen: number, allowEmpty = false): value is string {
  if (typeof value !== 'string') return false
  if (value.length > maxLen) return false
  return allowEmpty || value.trim().length > 0
}

function isValidIsoAt(value: unknown, maxDay: string): { at: string; day: string } | null {
  if (typeof value !== 'string') return null
  const m = ISO_DAY_RE.exec(value)
  if (!m) return null
  const day = m[1]
  if (Number.isNaN(Date.parse(value))) return null
  if (day > maxDay) return null
  return { at: value, day }
}

export function parseMadLogContent(
  topicSlug: string,
  raw: string,
  today: string
): { records: ParsedMadRecord[]; rejected: MadRejectedLine[] } {
  const records: ParsedMadRecord[] = []
  const rejected: MadRejectedLine[] = []
  const file = `log/${topicSlug}.jsonl`
  if (!MAD_SLUG_RE.test(topicSlug)) {
    return { records, rejected: [{ file, line: 0, reason: 'invalid topic slug' }] }
  }

  const cleaned = raw.startsWith('\uFEFF') ? raw.slice(1) : raw
  const endsWithNewline = cleaned.endsWith('\n') || cleaned.endsWith('\r')
  const lines = cleaned.split(/\r?\n/)
  const maxDay = shiftDate(today, 1)

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1
    const line = lines[i]
    if (!line || !line.trim()) continue
    if (Buffer.byteLength(line, 'utf8') > MAD_MAX_LINE_BYTES) {
      rejected.push({ file, line: lineNum, reason: 'line exceeds 16 KB limit' })
      continue
    }

    let obj: Record<string, unknown>
    try {
      const parsed = JSON.parse(line) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('not an object')
      }
      obj = parsed as Record<string, unknown>
    } catch {
      // A last line without a newline may still be mid-write by MAD.
      if (!endsWithNewline && i === lines.length - 1) continue
      rejected.push({ file, line: lineNum, reason: 'invalid JSON line' })
      continue
    }

    if (obj.v !== 1) {
      rejected.push({ file, line: lineNum, reason: 'unsupported version (expected v: 1)' })
      continue
    }

    const timing = isValidIsoAt(obj.at, maxDay)
    if (!timing) {
      rejected.push({ file, line: lineNum, reason: 'invalid or future timestamp' })
      continue
    }

    const type = obj.type
    if (type === 'next') {
      if (!isPlainString(obj.title, MAD_LIMITS.title)) {
        rejected.push({ file, line: lineNum, reason: 'invalid next lesson title' })
        continue
      }
      const minutes = obj.minutes
      if (
        typeof minutes !== 'number' ||
        !Number.isInteger(minutes) ||
        minutes < MAD_LIMITS.minMinutes ||
        minutes > MAD_LIMITS.maxMinutes
      ) {
        rejected.push({ file, line: lineNum, reason: 'minutes must be an integer 5–60' })
        continue
      }
      const title = obj.title.trim()
      records.push({
        kind: 'next',
        topicSlug,
        id: stableId('mad-next', topicSlug, title, timing.at),
        at: timing.at,
        day: timing.day,
        title,
        minutes
      })
      continue
    }

    if (type === 'mission') {
      if (
        !isPlainString(obj.title, MAD_LIMITS.title) ||
        !isPlainString(obj.task, MAD_LIMITS.task) ||
        !isPlainString(obj.ask, MAD_LIMITS.ask)
      ) {
        rejected.push({ file, line: lineNum, reason: 'invalid mission fields' })
        continue
      }
      const title = obj.title.trim()
      const task = obj.task.trim()
      records.push({
        kind: 'mission',
        topicSlug,
        id: stableId('mad-mission', topicSlug, title, task),
        at: timing.at,
        day: timing.day,
        title,
        task,
        ask: obj.ask.trim()
      })
      continue
    }

    const conceptRef = obj.concept
    if (typeof conceptRef !== 'string' || !MAD_CONCEPT_RE.test(conceptRef)) {
      rejected.push({ file, line: lineNum, reason: 'invalid concept ID' })
      continue
    }
    const itemId = madItemId(topicSlug, conceptRef)

    if (type === 'concept') {
      if (
        !isPlainString(obj.title, MAD_LIMITS.title) ||
        !isPlainString(obj.name, MAD_LIMITS.title)
      ) {
        rejected.push({ file, line: lineNum, reason: 'invalid concept title or name' })
        continue
      }
      let box: 1 | 2 | 3 | 4 | 5 | undefined
      if (obj.box !== undefined) {
        if (
          typeof obj.box !== 'number' ||
          !Number.isInteger(obj.box) ||
          obj.box < 1 ||
          obj.box > 5
        ) {
          rejected.push({ file, line: lineNum, reason: 'box must be an integer 1–5' })
          continue
        }
        box = obj.box as 1 | 2 | 3 | 4 | 5
      }
      let due: string | undefined
      if (obj.due !== undefined) {
        if (typeof obj.due !== 'string' || !DATE_ONLY_RE.test(obj.due)) {
          rejected.push({ file, line: lineNum, reason: 'due must be YYYY-MM-DD' })
          continue
        }
        due = obj.due
      }
      records.push({
        kind: 'concept',
        topicSlug,
        conceptRef,
        itemId,
        topicTitle: obj.title.trim(),
        name: obj.name.trim(),
        at: timing.at,
        day: timing.day,
        box,
        due,
        retired: obj.retired === true
      })
      continue
    }

    if (type === 'question') {
      if (
        !isPlainString(obj.question, MAD_LIMITS.question) ||
        !isPlainString(obj.key, MAD_LIMITS.key)
      ) {
        rejected.push({ file, line: lineNum, reason: 'invalid question or key' })
        continue
      }
      const mode: LearningQuestionMode = obj.mode === 'do' ? 'do' : 'type'
      if (obj.mode !== undefined && obj.mode !== 'type' && obj.mode !== 'do') {
        rejected.push({ file, line: lineNum, reason: 'mode must be type or do' })
        continue
      }
      let seconds: number | undefined
      if (mode === 'do') {
        if (
          typeof obj.seconds !== 'number' ||
          !Number.isInteger(obj.seconds) ||
          obj.seconds < MAD_LIMITS.minSeconds ||
          obj.seconds > MAD_LIMITS.maxSeconds
        ) {
          rejected.push({ file, line: lineNum, reason: 'seconds must be an integer 30–300' })
          continue
        }
        seconds = obj.seconds
      }
      let why: string | undefined
      if (obj.why !== undefined) {
        if (!isPlainString(obj.why, MAD_LIMITS.why, true)) {
          rejected.push({ file, line: lineNum, reason: 'why must be <= 200 characters' })
          continue
        }
        why = obj.why.trim() || undefined
      }
      const question = obj.question.trim()
      const answerKey = obj.key.trim()
      records.push({
        kind: 'question',
        topicSlug,
        conceptRef,
        itemId,
        id: madQuestionId(topicSlug, conceptRef, question, answerKey, mode),
        at: timing.at,
        day: timing.day,
        question,
        answerKey,
        why,
        mode,
        seconds
      })
      continue
    }

    if (type === 'review') {
      if (obj.result !== 'pass' && obj.result !== 'miss') {
        rejected.push({ file, line: lineNum, reason: 'result must be pass or miss' })
        continue
      }
      if (obj.said !== undefined && !isPlainString(obj.said, MAD_LIMITS.said, true)) {
        rejected.push({ file, line: lineNum, reason: 'said exceeds 4,000 characters' })
        continue
      }
      if (obj.question !== undefined && !isPlainString(obj.question, MAD_LIMITS.question, true)) {
        rejected.push({ file, line: lineNum, reason: 'question exceeds 2,000 characters' })
        continue
      }
      if (obj.key !== undefined && !isPlainString(obj.key, MAD_LIMITS.key, true)) {
        rejected.push({ file, line: lineNum, reason: 'key exceeds 2,000 characters' })
        continue
      }
      const hints =
        typeof obj.hints === 'number' && Number.isInteger(obj.hints) && obj.hints >= 0
          ? obj.hints
          : undefined
      const said = typeof obj.said === 'string' ? obj.said : undefined
      const question = typeof obj.question === 'string' ? obj.question : undefined
      const answerKey = typeof obj.key === 'string' ? obj.key : undefined
      records.push({
        kind: 'review',
        topicSlug,
        conceptRef,
        itemId,
        id: stableId(
          'mad-r',
          topicSlug,
          'review',
          timing.at,
          conceptRef,
          obj.result,
          said ?? '',
          question ?? '',
          answerKey ?? '',
          hints ?? ''
        ),
        at: timing.at,
        day: timing.day,
        question,
        answerKey,
        said,
        result: obj.result,
        hints
      })
      continue
    }

    if (type === 'implied' || type === 'taught') {
      records.push({
        kind: type,
        topicSlug,
        conceptRef,
        itemId,
        id: stableId('mad-r', topicSlug, type, timing.at, conceptRef),
        at: timing.at,
        day: timing.day
      })
      continue
    }

    if (type === 'regrade') {
      if (obj.result !== 'pass' && obj.result !== 'miss') {
        rejected.push({ file, line: lineNum, reason: 'result must be pass or miss' })
        continue
      }
      if (!isPlainString(obj.review, 256)) {
        rejected.push({ file, line: lineNum, reason: 'invalid regrade review ID' })
        continue
      }
      const reason =
        typeof obj.reason === 'string' ? obj.reason.trim().slice(0, MAD_LIMITS.why) : undefined
      records.push({
        kind: 'regrade',
        topicSlug,
        conceptRef,
        itemId,
        id: stableId('mad-r', topicSlug, 'regrade', timing.at, conceptRef, obj.review, obj.result),
        at: timing.at,
        day: timing.day,
        regradeOf: obj.review.trim(),
        result: obj.result,
        reason
      })
      continue
    }

    rejected.push({ file, line: lineNum, reason: `unknown line type: ${String(type)}` })
  }

  return { records, rejected }
}
