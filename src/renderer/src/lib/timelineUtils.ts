import { MIN_BREAK_MS, OFF_TIME_MS } from '@shared/breaks'
import { type LogEntry } from '@shared/types/log'
import { focusMinutesOf } from '@shared/logMinutes'

export function calculateMergedDurationMs(intervals: { startMs: number; endMs: number }[]): number {
  const valid = intervals
    .filter(
      (i) => typeof i.startMs === 'number' && typeof i.endMs === 'number' && i.endMs > i.startMs
    )
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)

  if (valid.length === 0) return 0

  let totalMs = 0
  let curStart = valid[0].startMs
  let curEnd = valid[0].endMs

  for (let i = 1; i < valid.length; i++) {
    const { startMs, endMs } = valid[i]
    if (startMs <= curEnd) {
      curEnd = Math.max(curEnd, endMs)
    } else {
      totalMs += curEnd - curStart
      curStart = startMs
      curEnd = endMs
    }
  }

  totalMs += curEnd - curStart
  return totalMs
}

const isBreakEntry = (log: LogEntry): boolean => log.activityType === 'break'

const parseLogTime = (iso?: string): number | null => {
  if (!iso) return null
  const t = new Date(iso).getTime()
  return isNaN(t) ? null : t
}

export const getLogTime = (log: LogEntry): { start: number; end: number } => {
  const parsedEnd = parseLogTime(log.endedAt) ?? parseLogTime(log.timestamp) ?? Date.now()
  const parsedStart =
    parseLogTime(log.startedAt) ??
    (log.durationMinutes && log.durationMinutes > 0
      ? parsedEnd - log.durationMinutes * 60000
      : parsedEnd - 60000)

  const start = Math.min(parsedStart, parsedEnd)
  const end = Math.max(parsedStart, parsedEnd)
  return { start, end: Math.max(end, start + 60000) }
}

function getProductiveMinutes(log: LogEntry): number {
  return Math.round(focusMinutesOf(log))
}

/** Each task of a log with its title, in order; titles stay aligned with their ids. */
function tasksOf(log: LogEntry): { id: string; title?: string }[] {
  if (log.goalIds && log.goalIds.length > 0) {
    return log.goalIds.map((id, i) => ({
      id,
      title: log.goalTitles?.[i] ?? (log.goalIds?.length === 1 ? log.goalTitle : undefined)
    }))
  }
  return log.goalId ? [{ id: log.goalId, title: log.goalTitle }] : []
}

/** The tasks of two merged logs, each once; only set when one of them names several. */
function joinTasks(a: LogEntry, b: LogEntry): Pick<LogEntry, 'goalIds' | 'goalTitles'> {
  if (!a.goalIds && !b.goalIds) return { goalIds: undefined, goalTitles: undefined }
  const byId = new Map<string, string | undefined>()
  for (const task of [...tasksOf(a), ...tasksOf(b)]) {
    if (!byId.has(task.id) || byId.get(task.id) === undefined) byId.set(task.id, task.title)
  }
  const goalIds = Array.from(byId.keys())
  const titles = goalIds.map((id) => byId.get(id))
  return {
    goalIds,
    goalTitles: titles.every((t) => t !== undefined) ? (titles as string[]) : undefined
  }
}

function mergeLogs(a: LogEntry, b: LogEntry): LogEntry {
  const timeA = getLogTime(a)
  const timeB = getLogTime(b)
  const startMs = Math.min(timeA.start, timeB.start)
  const endMs = Math.max(timeA.end, timeB.end)

  const spanMinutes = Math.round((endMs - startMs) / 60000)
  const sumDuration = (a.durationMinutes || 0) + (b.durationMinutes || 0)
  const durationMinutes = Math.max(1, sumDuration > 0 ? sumDuration : spanMinutes)

  const prodMinutesA = getProductiveMinutes(a)
  const prodMinutesB = getProductiveMinutes(b)
  const totalProdMinutes = prodMinutesA + prodMinutesB

  const bothBreak = a.activityType === 'break' && b.activityType === 'break'
  const activityType: LogEntry['activityType'] = bothBreak
    ? 'break'
    : totalProdMinutes > 0
      ? 'productive'
      : a.activityType || b.activityType

  // Deduplicate notes cleanly
  const notesSet = new Set<string>()
  if (a.note?.trim()) notesSet.add(a.note.trim())
  if (b.note?.trim()) notesSet.add(b.note.trim())

  let combinedNote: string | undefined
  if (notesSet.size > 0) {
    combinedNote = Array.from(notesSet).join(' · ')
  }

  let combinedText = a.text
  if (b.text && a.text !== b.text && !a.text.includes(b.text)) {
    combinedText = `${a.text} · ${b.text}`
  }

  return {
    ...a,
    id: a.id,
    timestamp: b.timestamp || new Date(endMs).toISOString(),
    text: combinedText,
    startedAt: new Date(startMs).toISOString(),
    endedAt: new Date(endMs).toISOString(),
    goalId: a.goalId || b.goalId,
    goalTitle: a.goalTitle || b.goalTitle,
    ...joinTasks(a, b),
    note: combinedNote || a.note || b.note,
    activityType,
    durationMinutes,
    productiveMinutes: bothBreak ? undefined : totalProdMinutes > 0 ? totalProdMinutes : undefined
  }
}

/**
 * Automatically clips and splits overlapping tasks and breaks so all timeline activities
 * line up edge-to-edge sequentially on a single line with zero overlap.
 * When a break occurs during a task, the task's endedAt is clipped to the break's start time
 * (or split around the break if work continued afterward).
 */
function autoClipSequentialLogs(logs: LogEntry[]): LogEntry[] {
  if (!logs || logs.length <= 1) return logs || []

  interface TimeBoundLog {
    log: LogEntry
    startMs: number
    endMs: number
  }

  // 1. Parse all logs into time intervals
  const parsed: TimeBoundLog[] = logs
    .map((log) => {
      const times = getLogTime(log)
      return {
        log,
        startMs: times.start,
        endMs: times.end
      }
    })
    .filter((item) => item.endMs > item.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)

  if (parsed.length <= 1) return parsed.map((p) => p.log)

  // 2. Separate break logs and task logs
  const rawBreaks = parsed.filter((p) => isBreakEntry(p.log))
  const rawTasks = parsed.filter((p) => !isBreakEntry(p.log))

  // 3. Merge overlapping breaks so breaks form unified contiguous intervals
  const mergedBreaks: TimeBoundLog[] = []
  for (const b of rawBreaks) {
    if (mergedBreaks.length === 0) {
      mergedBreaks.push({ ...b })
    } else {
      const last = mergedBreaks[mergedBreaks.length - 1]
      if (b.startMs <= last.endMs) {
        const newEnd = Math.max(last.endMs, b.endMs)
        const durationMins = Math.max(1, Math.round((newEnd - last.startMs) / 60000))
        last.endMs = newEnd
        last.log = {
          ...last.log,
          startedAt: new Date(last.startMs).toISOString(),
          endedAt: new Date(newEnd).toISOString(),
          timestamp: new Date(newEnd).toISOString(),
          durationMinutes: durationMins,
          productiveMinutes: 0
        }
      } else {
        mergedBreaks.push({ ...b })
      }
    }
  }

  // Breaks of a minute or less are too small to draw
  const visibleBreaks = mergedBreaks.filter((b) => b.endMs - b.startMs > MIN_BREAK_MS)

  // 4. Clip or split each task around visible breaks
  const clippedTasks: TimeBoundLog[] = []
  for (const task of rawTasks) {
    let currentIntervals: { startMs: number; endMs: number }[] = [
      { startMs: task.startMs, endMs: task.endMs }
    ]

    for (const b of visibleBreaks) {
      const nextIntervals: { startMs: number; endMs: number }[] = []
      for (const seg of currentIntervals) {
        const overlapStart = Math.max(seg.startMs, b.startMs)
        const overlapEnd = Math.min(seg.endMs, b.endMs)

        if (overlapStart >= overlapEnd) {
          // No overlap
          nextIntervals.push(seg)
        } else {
          // Break clips or splits segment
          // Left portion before break:
          if (seg.startMs < b.startMs) {
            nextIntervals.push({ startMs: seg.startMs, endMs: b.startMs })
          }
          // Right portion after break:
          if (seg.endMs > b.endMs) {
            nextIntervals.push({ startMs: b.endMs, endMs: seg.endMs })
          }
        }
      }
      currentIntervals = nextIntervals
    }

    // Keep intervals with >= 30 seconds
    const validIntervals = currentIntervals.filter((iv) => iv.endMs - iv.startMs >= 30000)

    // Share the task's productive time across its pieces without losing minutes to rounding
    const keptMs = validIntervals.reduce((sum, iv) => sum + iv.endMs - iv.startMs, 0)
    const productive = Math.min(
      task.log.productiveMinutes ?? Math.round(keptMs / 60000),
      Math.ceil(keptMs / 60000)
    )
    let passedMs = 0

    for (let i = 0; i < validIntervals.length; i++) {
      const iv = validIntervals[i]
      const durationMinutes = Math.max(1, Math.round((iv.endMs - iv.startMs) / 60000))
      const startIso = new Date(iv.startMs).toISOString()
      const endIso = new Date(iv.endMs).toISOString()

      const before = Math.round((productive * passedMs) / keptMs)
      passedMs += iv.endMs - iv.startMs
      const pieceProductive = Math.round((productive * passedMs) / keptMs) - before

      clippedTasks.push({
        startMs: iv.startMs,
        endMs: iv.endMs,
        log: {
          ...task.log,
          id: i === 0 ? task.log.id : `${task.log.id}-split-${i}`,
          startedAt: startIso,
          endedAt: endIso,
          timestamp: endIso,
          durationMinutes,
          productiveMinutes: pieceProductive
        }
      })
    }
  }

  // 5. Combine clipped tasks and breaks, then sort by startMs
  const byStart = (a: TimeBoundLog, b: TimeBoundLog): number =>
    a.startMs - b.startMs || a.endMs - b.endMs
  const queue = [...clippedTasks, ...visibleBreaks].sort(byStart)

  // 6. Final sequential pass: ensure strictly sequential non-overlapping boundaries
  // If an interval slightly overlaps the next one, clip its endMs to next.startMs
  const finalResult: LogEntry[] = []
  while (queue.length > 0) {
    const cur = queue.shift()!
    const next = queue[0]

    let curEndMs = cur.endMs
    if (next && curEndMs > next.startMs) {
      if (curEndMs > next.endMs) {
        // The rest continues after the entry that lies inside this one
        const total = cur.log.productiveMinutes
        const share = (curEndMs - next.endMs) / (curEndMs - cur.startMs)
        const rest = total === undefined ? undefined : Math.round(total * share)
        const remainder: TimeBoundLog = {
          log: {
            ...cur.log,
            id: `${cur.log.id}-rest`,
            startedAt: new Date(next.endMs).toISOString(),
            productiveMinutes: rest
          },
          startMs: next.endMs,
          endMs: curEndMs
        }
        const insertAt = queue.findIndex((item) => byStart(remainder, item) < 0)
        if (insertAt === -1) queue.push(remainder)
        else queue.splice(insertAt, 0, remainder)
        if (total !== undefined) cur.log = { ...cur.log, productiveMinutes: total - rest! }
      }
      curEndMs = next.startMs
    }

    // Only keep if at least 30s. Pauses longer than MIN_BREAK_MS are recorded breaks of their
    // own; what productive time leaves out of the span beyond them is shorter pauses, which are
    // not breaks, so the entry keeps its whole span and its own focus minutes.
    if (curEndMs - cur.startMs >= 30000) {
      const curSpanMs = curEndMs - cur.startMs
      const durationMinutes = Math.max(1, Math.round(curSpanMs / 60000))
      const endIso = new Date(curEndMs).toISOString()
      finalResult.push({
        ...cur.log,
        startedAt: new Date(cur.startMs).toISOString(),
        endedAt: endIso,
        timestamp: endIso,
        durationMinutes,
        productiveMinutes:
          cur.log.activityType === 'break'
            ? 0
            : cur.log.productiveMinutes !== undefined
              ? Math.min(cur.log.productiveMinutes, Math.ceil(curSpanMs / 60000))
              : durationMinutes
      })
    }
  }

  return finalResult
}

/** Largest gap the bars draw straight through: the time lost when one session hands over to the next. */
const SMALL_GAP_MS = 2 * 60_000

function isSameTask(a: LogEntry, b: LogEntry): boolean {
  if ((a.activityType || 'productive') !== (b.activityType || 'productive')) return false
  if (a.goalId || b.goalId) return a.goalId === b.goalId
  const title = (l: LogEntry): string => (l.goalTitle || l.text || '').trim().toLowerCase()
  return title(a) === title(b)
}

function isAdjacent(a: LogEntry, b: LogEntry): boolean {
  return Math.abs(getLogTime(b).start - getLogTime(a).end) <= SMALL_GAP_MS
}

const GAP_ID_PREFIX = 'gap-'

/** Time between entries that nothing records: shown in place, but not taken for a break. */
export function isUnrecordedGap(log: LogEntry): boolean {
  return log.id.startsWith(GAP_ID_PREFIX)
}

/**
 * The day in order: breaks in place, overlaps clipped, neighbouring entries of one task joined.
 * A gap between entries appears as "No record", as the day summary counts it.
 */
export function buildTimelineSegments(logs: LogEntry[]): LogEntry[] {
  const result: LogEntry[] = []
  const sorted = [...autoClipSequentialLogs(logs)].sort(
    (a, b) => getLogTime(a).start - getLogTime(b).start
  )
  for (const log of sorted) {
    const last = result[result.length - 1]
    if (last && isSameTask(last, log) && isAdjacent(last, log)) {
      result[result.length - 1] = mergeLogs(last, log)
    } else {
      if (last) {
        const lastTime = getLogTime(last)
        const curTime = getLogTime(log)
        const gapMs = curTime.start - lastTime.end
        if (gapMs >= MIN_BREAK_MS && gapMs < OFF_TIME_MS) {
          const breakStartIso = new Date(lastTime.end).toISOString()
          const breakEndIso = new Date(curTime.start).toISOString()
          result.push({
            id: `${GAP_ID_PREFIX}${lastTime.end}`,
            startedAt: breakStartIso,
            endedAt: breakEndIso,
            timestamp: breakEndIso,
            text: 'No record',
            activityType: 'break',
            durationMinutes: Math.max(1, Math.round(gapMs / 60000)),
            productiveMinutes: 0
          })
        }
      }
      result.push(log)
    }
  }
  return result
}

interface TimelineCard {
  log: LogEntry
  /** Every segment this card stands for, so bar and list can highlight each other. */
  ids: string[]
  shortBreaks: number
  shortBreakMs: number
}

/** Shows all breaks >= 1 min as their own cards. Micro-breaks (< 1 min) are folded. */
export function buildTimelineCards(segments: LogEntry[]): TimelineCard[] {
  const cards: TimelineCard[] = []
  let prev: LogEntry | undefined

  for (const log of segments) {
    const card = cards[cards.length - 1]
    const { start, end } = getLogTime(log)
    const follows = Boolean(prev && isAdjacent(prev, log))

    if (isBreakEntry(log) && end - start <= MIN_BREAK_MS) {
      if (card && follows && !isBreakEntry(card.log)) {
        card.ids.push(log.id)
        card.shortBreaks += 1
        card.shortBreakMs += end - start
        prev = log
        continue
      }
    }

    cards.push({ log, ids: [log.id], shortBreaks: 0, shortBreakMs: 0 })
    prev = log
  }
  return cards
}

/** Where each block should stop being drawn. Small gaps close up; recorded times are unchanged. */
export function getVisualEnds(items: { startMs: number; endMs: number }[]): number[] {
  return items.map((item, i) => {
    const next = items[i + 1]
    const gap = next ? next.startMs - item.endMs : -1
    return gap > 0 && gap <= SMALL_GAP_MS ? next.startMs : item.endMs
  })
}
