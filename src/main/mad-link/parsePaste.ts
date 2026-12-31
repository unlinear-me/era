import {
  MAD_CONCEPT_RE,
  MAD_LIMITS,
  MAD_SLUG_RE,
  madItemId,
  madQuestionId,
  type ParsedMadRecord
} from './parseLog'
import { stableId } from '../services/learningIds'

export const PASTE_MAX_BYTES = 100 * 1024
export const PASTE_MAX_LINES = 500

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export interface ParsedPasteResult {
  valid: boolean
  error?: string
  topicSlug?: string
  topicTitle?: string
  day?: string
  records: ParsedMadRecord[]
  rejected: Array<{ line: number; reason: string }>
}

/** Splits a line by unescaped `|`, decoding `\|` and `\\`. */
function splitPipeFields(line: string): string[] {
  const fields: string[] = []
  let current = ''
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && (line[i + 1] === '|' || line[i + 1] === '\\')) {
      current += line[i + 1]
      i++
    } else if (line[i] === '|') {
      fields.push(current.trim())
      current = ''
    } else {
      current += line[i]
    }
  }
  fields.push(current.trim())
  return fields
}

function cleanConceptName(raw: string): string {
  const beforeDash = raw.split('—')[0].trim()
  return beforeDash.replace(/\*\*/g, '').trim()
}

export function parseMadPaste(raw: string, today: string, overrideDay?: string): ParsedPasteResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return {
      valid: false,
      error: 'In your MAD chat, type "save for era" to get a block to paste here.',
      records: [],
      rejected: []
    }
  }
  if (Buffer.byteLength(raw, 'utf8') > PASTE_MAX_BYTES) {
    return {
      valid: false,
      error: 'Pasted block exceeds the 100 KB limit.',
      records: [],
      rejected: []
    }
  }

  const cleaned = raw.startsWith('\uFEFF') ? raw.slice(1) : raw
  const lines = cleaned.split(/\r?\n/)
  if (lines.length > PASTE_MAX_LINES) {
    return {
      valid: false,
      error: 'Pasted block exceeds the 500 line limit.',
      records: [],
      rejected: []
    }
  }

  let headerIdx = -1
  let topicSlug = ''
  let topicTitle = ''
  let parsedDay = ''

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('```')) continue
    if (/^MAD v\d+\s*\|/.test(trimmed)) {
      if (!trimmed.startsWith('MAD v1 |') && !trimmed.startsWith('MAD v1|')) {
        return {
          valid: false,
          error: 'This block needs a newer era.',
          records: [],
          rejected: []
        }
      }
      const parts = splitPipeFields(trimmed)
      if (parts.length < 4 || !MAD_SLUG_RE.test(parts[1]) || !DATE_RE.test(parts[3])) {
        return {
          valid: false,
          error: 'In your MAD chat, type "save for era" to get a valid header line.',
          records: [],
          rejected: []
        }
      }
      headerIdx = i
      topicSlug = parts[1]
      topicTitle = parts[2].slice(0, MAD_LIMITS.title).trim()
      parsedDay = parts[3]
      break
    }
  }

  if (headerIdx < 0) {
    return {
      valid: false,
      error: 'In your MAD chat, type "save for era" to get a block to paste here.',
      records: [],
      rejected: []
    }
  }

  const day = overrideDay && DATE_RE.test(overrideDay) ? overrideDay : parsedDay
  const at = `${day}T12:00:00`
  if (day > today) {
    return {
      valid: false,
      error: 'The study date cannot be in the future.',
      topicSlug,
      topicTitle,
      day,
      records: [],
      rejected: []
    }
  }

  const records: ParsedMadRecord[] = []
  const rejected: Array<{ line: number; reason: string }> = []
  let rIndex = 0

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const lineNum = i + 1
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('```')) continue
    if (trimmed.startsWith('Miss |') || trimmed.startsWith('Please write ')) continue

    if (trimmed.startsWith('Q |') || trimmed.startsWith('Q|')) {
      const parts = splitPipeFields(trimmed)
      const conceptRef = parts[1] ?? ''
      const question = parts[2] ?? ''
      const answerKey = parts[3] ?? ''
      const why = parts[4]?.trim() || undefined
      if (!MAD_CONCEPT_RE.test(conceptRef)) {
        rejected.push({ line: lineNum, reason: 'invalid concept ID' })
        continue
      }
      if (!question || question.length > MAD_LIMITS.question) {
        rejected.push({ line: lineNum, reason: 'invalid question text' })
        continue
      }
      if (!answerKey || answerKey.length > MAD_LIMITS.key) {
        rejected.push({ line: lineNum, reason: 'invalid answer key' })
        continue
      }
      if (why && why.length > MAD_LIMITS.why) {
        rejected.push({ line: lineNum, reason: 'why exceeds 200 characters' })
        continue
      }
      records.push({
        kind: 'question',
        topicSlug,
        conceptRef,
        itemId: madItemId(topicSlug, conceptRef),
        id: madQuestionId(topicSlug, conceptRef, question, answerKey, 'type'),
        at,
        day,
        question,
        answerKey,
        why,
        mode: 'type'
      })
      continue
    }

    if (trimmed.startsWith('R |') || trimmed.startsWith('R|')) {
      const parts = splitPipeFields(trimmed)
      const conceptRef = parts[1] ?? ''
      const resultRaw = (parts[2] ?? '').toLowerCase()
      const said = (parts[3] ?? '').slice(0, MAD_LIMITS.said)
      if (!MAD_CONCEPT_RE.test(conceptRef)) {
        rejected.push({ line: lineNum, reason: 'invalid concept ID' })
        continue
      }
      const secondsOffset = String(rIndex++).padStart(2, '0')
      const rAt = `${day}T12:00:${secondsOffset}`
      if (resultRaw === 'fixed') {
        records.push({
          kind: 'taught',
          topicSlug,
          conceptRef,
          itemId: madItemId(topicSlug, conceptRef),
          id: stableId('mad-paste-r', topicSlug, conceptRef, 'taught', said || parsedDay),
          at: rAt,
          day
        })
        continue
      }
      if (resultRaw !== 'pass' && resultRaw !== 'miss') {
        rejected.push({ line: lineNum, reason: 'result must be pass, miss, or fixed' })
        continue
      }
      // SPEC-005: IDs never use an overridden date; empty words fall back to original header date
      records.push({
        kind: 'review',
        topicSlug,
        conceptRef,
        itemId: madItemId(topicSlug, conceptRef),
        id: stableId('mad-paste-r', topicSlug, conceptRef, resultRaw, said || parsedDay),
        at: rAt,
        day,
        said: said || undefined,
        result: resultRaw
      })
      continue
    }

    if (trimmed.startsWith('|')) {
      const parts = splitPipeFields(trimmed.replace(/^\|/, '').replace(/\|$/, ''))
      const conceptRef = parts[0] ?? ''
      if (conceptRef === 'ID' || /^-+$/.test(conceptRef)) continue
      if (!MAD_CONCEPT_RE.test(conceptRef)) continue
      const name = cleanConceptName(parts[1] ?? '')
      const boxRaw = parts[4] ?? ''
      const dueRaw = (parts[5] ?? '').replace(/~$/, '').trim()
      if (!name || name.length > MAD_LIMITS.title) {
        rejected.push({ line: lineNum, reason: 'invalid concept name' })
        continue
      }
      let box: 1 | 2 | 3 | 4 | 5 | undefined
      if (boxRaw.toLowerCase() === 'vault') {
        box = 5
      } else if (/^[1-5]$/.test(boxRaw)) {
        box = Number(boxRaw) as 1 | 2 | 3 | 4 | 5
      }
      const due = DATE_RE.test(dueRaw) ? dueRaw : undefined
      records.push({
        kind: 'concept',
        topicSlug,
        conceptRef,
        itemId: madItemId(topicSlug, conceptRef),
        topicTitle,
        name,
        at,
        day,
        box,
        due
      })
    }
  }

  return {
    valid: true,
    topicSlug,
    topicTitle,
    day,
    records,
    rejected
  }
}
