import { afterEach, describe, expect, it, vi } from 'vitest'
import { openData } from '../support/device'

const DATE = '2026-03-10'

afterEach(() => {
  vi.useRealTimers()
})

describe('recall schedule & tasks (SPEC-001)', () => {
  it('completing a learning task creates one active item due tomorrow; reopening removes it if unreviewed', async () => {
    vi.useFakeTimers({ now: new Date(`${DATE}T10:00:00`), toFake: ['Date'] })
    const data = openData()
    const goal = await data.goalsRepo.addGoal(
      DATE,
      'Learn SQL joins',
      undefined,
      'Keep left rows with NULLs',
      'learning'
    )
    const before = data.learningService.captureStatuses([goal.id])
    const done = await data.goalsRepo.updateGoal(DATE, { ...goal, status: 'done' })
    await data.learningService.onGoalsSaved([done], before)

    const items = data.learningRepo.getAllItems()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      source: 'era',
      title: 'Learn SQL joins',
      step: 1,
      dueDate: '2026-03-11'
    })

    // Materialize on 2026-03-11
    vi.setSystemTime(new Date('2026-03-11T10:00:00'))
    const changed = await data.learningService.materializeForDate('2026-03-11')
    expect(changed).toContain('2026-03-11')
    const board = await data.goalsRepo.getBoardGoals('2026-03-11', true)
    expect(
      board.some((g) => g.title === 'Recall: Learn SQL joins' && g.recallTaskKind === 'recall')
    ).toBe(true)

    // Reopening the original task before any review removes the item and its planned recall task
    const beforeReopen = data.learningService.captureStatuses([done.id])
    const reopened = await data.goalsRepo.updateGoal(DATE, { ...done, status: 'in_progress' })
    await data.learningService.onGoalsSaved([reopened], beforeReopen)
    expect(data.learningRepo.getAllItems()).toHaveLength(0)
  })

  it('AC-10: completing a recall task or a carried copy creates no new item', async () => {
    const data = openData()
    const item = data.learningRepo.createEraItem({
      id: 'item-1',
      title: 'Indexing',
      originDate: DATE
    })
    const recallTask = await data.goalsRepo.addGoal(
      '2026-03-11',
      'Recall: Indexing',
      undefined,
      undefined,
      'learning',
      'learning-yellow',
      undefined,
      'planned',
      item.topicId,
      'recall',
      'learning'
    )
    const before = data.learningService.captureStatuses([recallTask.id])
    const done = await data.goalsRepo.updateGoal('2026-03-11', { ...recallTask, status: 'done' })
    await data.learningService.onGoalsSaved([done], before)
    expect(data.learningRepo.getAllItems()).toHaveLength(1)
  })

  it('runs a full recall session, retry, mark change, note save, pause/resume, and offer flow', async () => {
    vi.useFakeTimers({ now: new Date('2026-03-10T10:00:00'), toFake: ['Date'] })
    const data = openData()
    const item = data.learningRepo.createEraItem({
      id: 'item-a',
      title: 'Binary Search',
      originDate: '2026-03-09'
    })
    // Due today (2026-03-10)
    await data.learningService.materializeForDate('2026-03-10')
    const [recallTask] = await data.goalsRepo.getBoardGoals('2026-03-10', true)
    expect(recallTask?.recallTaskKind).toBe('recall')

    // Missing note -> save note -> session reflects it
    const s0 = await data.learningService.getRecallSession(recallTask.id)
    expect(s0.items).toHaveLength(1)
    expect(s0.items[0].hasNote).toBe(false)
    data.learningService.saveRecallNote({ itemId: item.id, note: 'Halves search space each step' })

    // Submit miss -> retry queued -> change mark to pass
    const missRes = await data.learningService.submitRecall({
      id: 'rev-1',
      goalId: recallTask.id,
      itemId: item.id,
      said: 'forgot',
      sure: true,
      result: 'miss',
      seconds: 12,
      retry: false,
      mode: 'type'
    })
    expect(missRes.remainingCount).toBe(1)
    const s1 = await data.learningService.getRecallSession(recallTask.id)
    expect(s1.items[0].isRetry).toBe(true)

    // Idempotent duplicate review ID
    const dup = await data.learningService.submitRecall({
      id: 'rev-1',
      goalId: recallTask.id,
      itemId: item.id,
      said: 'forgot',
      result: 'miss',
      retry: false
    })
    expect(dup.remainingCount).toBe(1)

    // Change mark to pass
    const changed = await data.learningService.changeRecallMark({
      reviewId: 'rev-1',
      result: 'pass'
    })
    expect(changed.remainingCount).toBe(0)

    // Pause & resume
    data.learningService.setTopicPaused(item.topicId, true)
    expect(data.learningService.getPausedTopics()).toHaveLength(1)
    data.learningService.setTopicPaused(item.topicId, false)
    expect(data.learningService.getPausedTopics()).toHaveLength(0)

    // Offers: lesson + mission + hide + plan + report + still known
    const nowIso = new Date().toISOString()
    data.learningOffersRepo.upsertOffer({
      id: 'offer-lesson',
      topicId: item.topicId,
      kind: 'lesson',
      title: 'Tree Search',
      minutes: 15,
      createdAt: nowIso,
      updatedAt: nowIso
    })
    data.learningOffersRepo.upsertOffer({
      id: 'offer-mission',
      topicId: item.topicId,
      kind: 'mission',
      title: 'Implement binary search',
      task: 'Write it from scratch',
      ask: 'Which edge case tripped you?',
      createdAt: nowIso,
      updatedAt: nowIso
    })
    expect(data.learningService.getLearningOffer(item.topicId)?.kind).toBe('mission')
    expect(data.learningService.hideLearningOffer('offer-mission')).toBe(true)
    expect(data.learningService.getLearningOffer(item.topicId)?.kind).toBe('lesson')
    const planned = await data.learningService.planLearningOffer({
      offerId: 'offer-lesson',
      day: '2026-03-11'
    })
    expect(planned.recallTaskKind).toBe('lesson')
    data.learningService.saveMissionReport({ offerId: 'offer-mission', report: 'Off by one' })
    expect(data.learningOffersRepo.getById('offer-mission')?.report).toBe('Off by one')

    // Still known summary & evidence
    const summary = data.learningService.getStillKnown()
    expect(Array.isArray(summary.topics)).toBe(true)
    expect(data.learningService.getStillKnownEvidence(item.id)).toBeNull()
  })

  it('handles MAD sure-miss fix tasks, question flagging, and do-it skip', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T10:00:00'), toFake: ['Date'] })
    const data = openData()
    const nowIso = new Date().toISOString()
    data.learningRepo.upsertItem({
      id: 'mad-item-1',
      source: 'mad',
      topicId: 'mad:guitar',
      topicTitle: 'Guitar',
      conceptRef: 'C1',
      title: 'F barre chord',
      startAt: '2026-12-10T00:00:00Z',
      startStep: 1,
      startDue: '2026-12-20',
      status: 'active',
      step: 1,
      dueDate: '2026-12-20',
      missStreak: 0,
      sureMiss: false,
      createdAt: nowIso,
      updatedAt: nowIso
    })
    data.learningRepo.upsertQuestion({
      id: 'q-do',
      itemId: 'mad-item-1',
      question: 'Play F barre slowly',
      answerKey: 'All 6 strings ring',
      mode: 'do',
      seconds: 90,
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z'
    })
    data.learningRepo.upsertQuestion({
      id: 'q-type',
      itemId: 'mad-item-1',
      question: 'Where does your thumb sit?',
      answerKey: 'Behind the neck',
      why: 'Gives leverage',
      mode: 'type',
      createdAt: '2026-12-11T00:00:00Z',
      updatedAt: '2026-12-11T00:00:00Z'
    })
    await data.learningService.materializeForDate('2026-12-20')
    const [task] = await data.goalsRepo.getBoardGoals('2026-12-20', true)
    const s1 = await data.learningService.getRecallSession(task.id)
    expect(s1.items[0].canSkipDoIt).toBe(true)

    const s2 = await data.learningService.skipDoItQuestion({
      goalId: task.id,
      itemId: 'mad-item-1',
      questionId: 'q-do'
    })
    expect(s2.items[0].questionId).toBe('q-type')

    // Flagging the only remaining unskipped question leaves 0 prompts cleanly
    const s3 = await data.learningService.flagRecallQuestion({
      goalId: task.id,
      itemId: 'mad-item-1',
      questionId: 'q-type'
    })
    expect(s3.items).toHaveLength(0)

    // Add a fresh question and submit a confident miss -> creates a fix task
    data.learningRepo.upsertQuestion({
      id: 'q-fresh',
      itemId: 'mad-item-1',
      question: 'Which finger bars fret 1?',
      answerKey: 'Index finger on its bony side',
      mode: 'type',
      createdAt: '2026-12-12T00:00:00Z',
      updatedAt: '2026-12-12T00:00:00Z'
    })
    await data.learningService.submitRecall({
      id: 'rev-sure-miss',
      goalId: task.id,
      itemId: 'mad-item-1',
      questionId: 'q-fresh',
      result: 'miss',
      sure: true,
      mode: 'type',
      retry: false
    })
    const board = await data.goalsRepo.getBoardGoals('2026-12-20', true)
    expect(board.some((g) => g.recallTaskKind === 'fix')).toBe(true)
  })
})
