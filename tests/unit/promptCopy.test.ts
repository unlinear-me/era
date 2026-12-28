import { describe, expect, it } from 'vitest'
import type { Task } from '@shared/types/task'
import { getPromptDetailCopy } from '@/components/prompt/promptCopy'

function makeGoal(overrides: Partial<Task> = {}): Task {
  return {
    id: 'g1',
    date: '2026-12-20',
    title: 'Test Task',
    status: 'in_progress',
    createdAt: '2026-12-20T09:00:00.000Z',
    ...overrides
  }
}

describe('getPromptDetailCopy (SPEC-002)', () => {
  it('uses recall wording for learning tasks by goalType or groupTag', () => {
    for (const goal of [
      makeGoal({ title: 'TCP Handshake', goalType: 'learning' }),
      makeGoal({ title: 'TCP Handshake', groupTag: 'Learning' })
    ]) {
      expect(getPromptDetailCopy({ type: 'goal', id: goal.id, title: goal.title, goal })).toEqual({
        heading: 'What do you remember?',
        helper: "Optional, but worth 20 seconds. Don't look it up.",
        placeholder: 'From memory, what were the main ideas?'
      })
    }
  })

  it('uses recall wording for lesson tasks and normal wording for recall/fix/mission tasks', () => {
    const lesson = makeGoal({ title: 'Learn: Joins', recallTaskKind: 'lesson', goalType: 'work' })
    expect(
      getPromptDetailCopy({ type: 'goal', id: lesson.id, title: lesson.title, goal: lesson })
        .heading
    ).toBe('What do you remember?')

    for (const recallTaskKind of ['recall', 'fix', 'mission'] as const) {
      const goal = makeGoal({ title: 'Recall: Joins', goalType: 'learning', recallTaskKind })
      expect(getPromptDetailCopy({ type: 'goal', id: goal.id, title: goal.title, goal })).toEqual({
        heading: 'Add a note',
        helper: 'Optional. Leave it empty and save.',
        placeholder: 'What did you do on "Recall: Joins"?'
      })
    }
  })

  it('uses normal wording for work tasks and required wording for other', () => {
    const work = makeGoal({ title: 'Write docs', goalType: 'work' })
    expect(
      getPromptDetailCopy({ type: 'goal', id: work.id, title: work.title, goal: work })
    ).toEqual({
      heading: 'Add a note',
      helper: 'Optional. Leave it empty and save.',
      placeholder: 'What did you do on "Write docs"?'
    })

    expect(getPromptDetailCopy({ type: 'other', id: 'other', title: 'Something else' })).toEqual({
      heading: 'What was it?',
      helper: 'A few words so you recognize it on your timeline.',
      placeholder: 'Describe what you worked on'
    })
  })
})
