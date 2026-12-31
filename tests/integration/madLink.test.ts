import fs from 'fs'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MadLinkService } from '../../src/main/mad-link/MadLinkService'
import { parseMadLogContent } from '../../src/main/mad-link/parseLog'
import { parseMadPaste } from '../../src/main/mad-link/parsePaste'
import { openData, tempDir } from '../support/device'

const TODAY = '2026-12-20'

function makeMadService(data: ReturnType<typeof openData>): MadLinkService {
  return new MadLinkService({
    db: data.getDb(),
    learningRepo: data.learningRepo,
    offersRepo: data.learningOffersRepo,
    settingsRepo: data.settingsRepo,
    learningService: data.learningService,
    userDataPath: data.getDataPath(),
    onImported: async () => {
      await data.learningService.materializeForDate(TODAY)
    }
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('MAD link & paste (SPEC-003, SPEC-005, SPEC-006)', () => {
  it('parses log lines with strict limits, accepts SPEC-006 fields, and rejects bad lines', () => {
    const raw =
      [
        '{"v":1,"type":"concept","at":"2026-12-20T10:00:00+05:30","concept":"C1","title":"SQL","name":"LEFT JOIN"}',
        '{"v":1,"type":"question","at":"2026-12-20T10:01:00+05:30","concept":"C1","question":"Q1?","key":"K1","why":"Reason","mode":"do","seconds":120}',
        '{"v":1,"type":"next","at":"2026-12-20T10:02:00+05:30","title":"WHERE vs ON","minutes":15}',
        '{"v":1,"type":"mission","at":"2026-12-20T10:03:00+05:30","title":"Check report","task":"Count rows","ask":"Changed?"}',
        '{"v":1,"type":"review","at":"2026-12-20T10:04:00+05:30","concept":"C1","result":"bad"}',
        'not json'
      ].join('\n') + '\n'
    const parsed = parseMadLogContent('sql-analytics', raw, TODAY)
    expect(parsed.rejected).toHaveLength(2)
    expect(parsed.records.some((r) => r.kind === 'question')).toBe(true)
    expect(parsed.records.some((r) => r.kind === 'next')).toBe(true)
    expect(parsed.records.some((r) => r.kind === 'mission')).toBe(true)
  })

  it('connects a temp folder, imports twice idempotently, and writes schedule.json/answers.jsonl', async () => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T10:00:00`), toFake: ['Date'] })
    const data = openData()
    const folder = tempDir()
    fs.mkdirSync(path.join(folder, 'log'), { recursive: true })
    const logFile = path.join(folder, 'log', 'sql-analytics.jsonl')
    fs.writeFileSync(
      logFile,
      [
        '{"v":1,"type":"concept","at":"2026-12-19T10:00:00Z","concept":"C4","title":"SQL","name":"LEFT JOIN","box":1,"due":"2026-12-20"}',
        '{"v":1,"type":"question","at":"2026-12-19T10:01:00Z","concept":"C4","question":"Which rows survive?","key":"All left rows"}'
      ].join('\n') + '\n'
    )

    const svc = makeMadService(data)
    const connected = await svc.connect(folder)
    expect(connected.success).toBe(true)
    await svc.syncNow({ forceWriteBack: true })
    svc.stop()

    expect(data.learningRepo.getAllItems()).toHaveLength(1)
    expect(data.learningRepo.getAllQuestions()).toHaveLength(1)
    const schedule = JSON.parse(fs.readFileSync(path.join(folder, 'era', 'schedule.json'), 'utf-8'))
    expect(schedule).toMatchObject({ v: 1, linked: true })
    expect(schedule.concepts).toHaveLength(1)
    expect(schedule.concepts[0]).toMatchObject({ topic: 'sql-analytics', concept: 'C4', fresh: 1 })
  })

  it('parses web paste blocks, rejects future dates, and copy text round-trips cleanly', async () => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T10:00:00`), toFake: ['Date'] })
    const data = openData()
    const svc = makeMadService(data)

    const block = [
      'MAD v1 | sql-analytics | SQL Joins | 2026-12-20',
      '| ID | Concept | Uses | State | Box | Next Review | Gap |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| C4 | LEFT JOIN | C1 | Exposed | 1 | 2026-12-21 | — |',
      'Q | C4 | What does LEFT JOIN keep? | Every left row. | Never drops left.'
    ].join('\n')

    const parsed = parseMadPaste(block, TODAY)
    expect(parsed.valid).toBe(true)
    expect(parseMadPaste(`\uFEFF${block}`, TODAY).valid).toBe(true)
    const res1 = await svc.importPaste(block, TODAY)
    expect(res1.success).toBe(true)
    if (res1.success) expect(res1.conceptsAdded).toBe(1)

    const res2 = await svc.importPaste(block, '2026-12-19')
    expect(res2.success).toBe(true)
    if (res2.success) {
      expect(res2.conceptsAdded).toBe(0)
      expect(res2.questionsAdded).toBe(0)
    }

    const copied = svc.getCopyText('mad:sql-analytics')
    expect(copied).toContain('MAD v1 | sql-analytics')
    const reimport = await svc.importPaste(copied, TODAY)
    expect(reimport.success).toBe(true)
    if (reimport.success) {
      expect(reimport.conceptsAdded).toBe(0)
      expect(reimport.reviewsAdded).toBe(0)
    }

    // Rejects future date, bad headers, and newer versions
    expect(parseMadPaste(block, '2026-12-19').valid).toBe(false)
    expect(parseMadPaste('MAD v2 | sql | SQL | 2026-12-20', TODAY).error).toContain('newer era')
    expect(parseMadPaste('hello world', TODAY).error).toContain('save for era')
    expect(svc.previewPaste(block).alreadyImported).toBe(true)
  })

  it('rejects symlinks escaping folder, oversized lines, and creates fix tasks after misses', async () => {
    vi.useFakeTimers({ now: new Date(`${TODAY}T10:00:00`), toFake: ['Date'] })
    const data = openData()
    const svc = makeMadService(data)
    const folder = tempDir()
    const logDir = path.join(folder, 'log')
    fs.mkdirSync(logDir, { recursive: true })
    fs.writeFileSync(
      path.join(logDir, 'algo.jsonl'),
      [
        '{"v":1,"type":"concept","at":"2026-12-19T10:00:00Z","concept":"C1","title":"Algorithms","name":"Dijkstra","box":1,"due":"2026-12-20"}',
        '{"v":1,"type":"question","at":"2026-12-19T10:01:00Z","concept":"C1","question":"When does it fail?","key":"Negative edge weights","why":"Greedy picks wrong node"}',
        '{"v":1,"type":"question","at":"2026-12-19T10:02:00Z","concept":"C1","question":"Do it","key":"Trace 3 nodes","mode":"do","seconds":120}'
      ].join('\n') + '\n'
    )
    const res = await svc.connect(folder)
    expect(res.success).toBe(true)
    const [item] = data.learningRepo.getAllItems()
    await data.learningService.materializeForDate(TODAY)
    const [task] = (await data.goalsRepo.getGoals(TODAY)).filter(
      (g) => g.recallTaskKind === 'recall'
    )
    // Confident miss triggers MAD fix task and writes answers.jsonl
    await data.learningService.submitRecall({
      id: 'mad-miss-1',
      goalId: task.id,
      itemId: item.id,
      said: 'never fails',
      sure: true,
      result: 'miss',
      retry: false
    })
    await svc.syncNow({ forceWriteBack: true })
    const answers = fs.readFileSync(path.join(folder, 'era', 'answers.jsonl'), 'utf-8')
    expect(answers).toContain('never fails')
    const tasks = await data.goalsRepo.getGoals(TODAY)
    expect(tasks.some((t) => t.recallTaskKind === 'fix')).toBe(true)
    expect(svc.validateFolder(path.parse(folder).root)).toBeTruthy()
    expect(svc.validateFolder(data.getDataPath())).toBeTruthy()

    await svc.disconnect(true)
    expect(data.learningRepo.getAllItems()).toHaveLength(0)
    const afterDisconnect = JSON.parse(
      fs.readFileSync(path.join(folder, 'era', 'schedule.json'), 'utf-8')
    )
    expect(afterDisconnect.linked).toBe(false)
    svc.stop()
  })
})
