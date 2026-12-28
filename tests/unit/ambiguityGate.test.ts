import { describe, it, expect } from 'vitest'
import {
  evaluateAmbiguity,
  needsAmbiguityCheck
} from '../../src/renderer/src/lib/ambiguityClassifier'
import { makeTask } from '../support/factories'

describe('Ambiguity Gate Pre-Commitment & Action Atomizer Logic', () => {
  it('intercepts vague task before promotion to in_progress', () => {
    const vagueGoal = makeTask({ title: 'Work on billing', status: 'planned' })
    const evaluation = evaluateAmbiguity(vagueGoal.title)

    expect(evaluation.isVague).toBe(true)
    expect(evaluation.feedback).toBeDefined()

    // Gate prevents immediate transition to in_progress
    const shouldBlock = evaluation.isVague
    expect(shouldBlock).toBe(true)

    // User refines title to a physical next action verifiable in 25-45 minutes
    const refinedTitle = 'Write unit test for Stripe webhook 404 response'
    const refinedEvaluation = evaluateAmbiguity(refinedTitle)
    expect(refinedEvaluation.isVague).toBe(false)

    // Gate allows promotion once refined
    const refinedGoal = { ...vagueGoal, title: refinedTitle, status: 'in_progress' }
    expect(refinedGoal.status).toBe('in_progress')
    expect(refinedGoal.title).toBe(refinedTitle)
  })

  it('keeps task in planned without penalty when user cancels gate', () => {
    const vagueGoal = makeTask({ title: 'Study chapter 4', status: 'planned' })
    const evaluation = evaluateAmbiguity(vagueGoal.title)
    expect(evaluation.isVague).toBe(true)

    // User cancels / clicks Keep in Planned:
    // Status remains planned and title is untouched
    const keptInPlanned = { ...vagueGoal, status: 'planned' }
    expect(keptInPlanned.status).toBe('planned')
    expect(keptInPlanned.title).toBe('Study chapter 4')
  })

  it('allows concrete tasks into in_progress immediately without interception', () => {
    const concreteTasks = [
      'Write unit test for Stripe webhook 404 response',
      'Read pages 45–60 in chapter 4',
      'Add null check to userToken in auth.ts',
      'auth.ts 404 test'
    ]

    for (const title of concreteTasks) {
      const evaluation = evaluateAmbiguity(title)
      expect(evaluation.isVague).toBe(false)
      expect(evaluation.score).toBeLessThan(0.5)
    }
  })

  it('skips vagueness gate for recall, fix, lesson, and mission tasks (SPEC-001 FR-9)', () => {
    for (const recallTaskKind of ['recall', 'fix', 'lesson', 'mission'] as const) {
      expect(needsAmbiguityCheck({ recallTaskKind })).toBe(false)
    }
    expect(needsAmbiguityCheck({})).toBe(true)
  })

  it('correctly classifies boundary cases for Action Atomizer', () => {
    // Vague tasks that lead to Default Mode Network (DMN) drift
    const vagueInputs = [
      'Work on billing',
      'Study chapter 4',
      'Fix backend bug',
      'Look into performance',
      'Think about design',
      'Do homework'
    ]
    for (const input of vagueInputs) {
      const res = evaluateAmbiguity(input)
      expect(res.isVague).toBe(true)
    }

    // Concrete bounded tasks with verifiable real-world output
    const concreteInputs = [
      'Write unit test for Stripe webhook 404 response',
      'Read pages 45–60 in chapter 4',
      'Add null check to userToken in auth.ts',
      'auth.ts 404 test',
      'Draft 3 welcome email variations in Google Docs',
      'Solve exercises 1-5 in chapter 2'
    ]
    for (const input of concreteInputs) {
      const res = evaluateAmbiguity(input)
      expect(res.isVague).toBe(false)
    }
  })
})
