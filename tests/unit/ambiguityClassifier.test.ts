import { describe, it, expect } from 'vitest'
import { evaluateAmbiguity } from '../../src/renderer/src/lib/ambiguityClassifier'

describe('Ambiguity Classifier & Action Atomizer', () => {
  describe('Spec Acceptance Criteria (Section 7.1)', () => {
    it('REJECTS "Work on billing" (isVague: true)', () => {
      const res = evaluateAmbiguity('Work on billing')
      expect(res.isVague).toBe(true)
      expect(res.score).toBeGreaterThanOrEqual(0.5)
      expect(res.feedback).toBeDefined()
    })

    it('ALLOWS "Write unit test for Stripe webhook 404 response" (isVague: false)', () => {
      const res = evaluateAmbiguity('Write unit test for Stripe webhook 404 response')
      expect(res.isVague).toBe(false)
      expect(res.score).toBeLessThan(0.5)
    })

    it('REJECTS "Study chapter 4" (isVague: true)', () => {
      const res = evaluateAmbiguity('Study chapter 4')
      expect(res.isVague).toBe(true)
      expect(res.score).toBeGreaterThanOrEqual(0.5)
      expect(res.feedback).toContain('page limits')
    })

    it('ALLOWS "Read pages 45–60 in chapter 4" (isVague: false)', () => {
      const res = evaluateAmbiguity('Read pages 45–60 in chapter 4')
      expect(res.isVague).toBe(false)
      expect(res.score).toBeLessThan(0.5)
    })

    it('REJECTS "Fix backend bug" (isVague: true)', () => {
      const res = evaluateAmbiguity('Fix backend bug')
      expect(res.isVague).toBe(true)
      expect(res.score).toBeGreaterThanOrEqual(0.5)
      expect(res.feedback).toBeDefined()
    })

    it('ALLOWS "Add null check to userToken in auth.ts" (isVague: false)', () => {
      const res = evaluateAmbiguity('Add null check to userToken in auth.ts')
      expect(res.isVague).toBe(false)
      expect(res.score).toBeLessThan(0.5)
    })

    it('ALLOWS telegraphic code shorthand "auth.ts 404 test" (isVague: false)', () => {
      const res = evaluateAmbiguity('auth.ts 404 test')
      expect(res.isVague).toBe(false)
      expect(res.score).toBeLessThan(0.5)
    })
  })

  describe('Additional Vagueness Edge Cases', () => {
    it('REJECTS empty or 1-word vague tasks', () => {
      expect(evaluateAmbiguity('').isVague).toBe(true)
      expect(evaluateAmbiguity('   ').isVague).toBe(true)
      expect(evaluateAmbiguity('Code').isVague).toBe(true)
      expect(evaluateAmbiguity('Research').isVague).toBe(true)
      expect(evaluateAmbiguity('Homework').isVague).toBe(true)
    })

    it('REJECTS ungrounded vague verbs', () => {
      expect(evaluateAmbiguity('Look into stuff').isVague).toBe(true)
      expect(evaluateAmbiguity('Think about architecture').isVague).toBe(true)
      expect(evaluateAmbiguity('Cleanup code').isVague).toBe(true)
      expect(evaluateAmbiguity('Do chores').isVague).toBe(true)
      expect(evaluateAmbiguity('Improve UI').isVague).toBe(true)
    })

    it('ALLOWS concrete bounded tasks across different domains', () => {
      expect(evaluateAmbiguity('Draft welcome email to new subscribers').isVague).toBe(false)
      expect(evaluateAmbiguity('Review PR #142 for database migration').isVague).toBe(false)
      expect(evaluateAmbiguity('Solve exercises 1-5 in physics chapter 2').isVague).toBe(false)
      expect(evaluateAmbiguity('Create 10 flashcards for Spanish vocab').isVague).toBe(false)
      expect(evaluateAmbiguity('Deploy v1.2 release to staging server').isVague).toBe(false)
    })

    it('ALLOWS everyday tasks with no vague signal', () => {
      const titles = [
        'Reply to Sarah about the contract',
        'Pay electricity bill',
        'Email John the invoice',
        'Go for a run',
        'Buy groceries',
        'Revise: Linear algebra notes',
        'Prepare slides for Monday meeting',
        'Read chapter 4',
        'Call the dentist',
        'Write blog post intro',
        'Review PR'
      ]
      for (const title of titles) {
        const res = evaluateAmbiguity(title)
        expect(res.isVague, title).toBe(false)
        expect(res.score, title).toBeLessThan(0.5)
      }
    })

    it('reads everyday titles by what they say', () => {
      const allowed = [
        'Work out',
        'Practice guitar for 20 min',
        'Organize desk drawer',
        'Research flights to Tokyo for May 3'
      ]
      for (const title of allowed) expect(evaluateAmbiguity(title).isVague, title).toBe(false)
      // A product name such as "iPhone" is not a code identifier
      const rejected = ['Try the new iPhone app', 'Read', 'Work', 'Practice guitar', 'Learn React']
      for (const title of rejected) expect(evaluateAmbiguity(title).isVague, title).toBe(true)
    })

    it('ALLOWS diverse telegraphic shorthand examples', () => {
      expect(evaluateAmbiguity('session.ts fix typo').isVague).toBe(false)
      expect(evaluateAmbiguity('server.py 500 error debug').isVague).toBe(false)
      expect(evaluateAmbiguity('UserProfile.tsx button wire').isVague).toBe(false)
    })
  })

  describe('Ordinary tasks that name a broad subject', () => {
    it('ALLOWS titles where the subject only qualifies a specific thing', () => {
      const titles = [
        'Buy math textbook',
        'Pay app subscription',
        'Email design team about logo',
        'Renew project insurance',
        'Pick up homework from school'
      ]
      for (const title of titles) expect(evaluateAmbiguity(title).isVague, title).toBe(false)
    })

    it('ALLOWS errands whose object is a broad word', () => {
      for (const title of ['Pay for app', 'Buy the app', 'Install app', 'Order math']) {
        expect(evaluateAmbiguity(title).isVague, title).toBe(false)
      }
    })

    it('REJECTS a broad subject regardless of trailing punctuation', () => {
      for (const title of ['Fix the app.', 'Do homework!', 'Finish math homework', 'Code?']) {
        expect(evaluateAmbiguity(title).isVague, title).toBe(true)
      }
    })
  })

  describe('titles in other languages', () => {
    it('are not judged by the odd English word in another script', () => {
      for (const title of [
        'Работа над app',
        'Работа над приложением',
        'アプリ code',
        'ऐप design'
      ]) {
        expect(evaluateAmbiguity(title).isVague).toBe(false)
      }
    })

    it('keep accented letters as part of their words', () => {
      // "café" is not cut down to "caf", and "Réviser" does not lose its first letter
      expect(evaluateAmbiguity('Écrire le café app').isVague).toBe(
        evaluateAmbiguity('Ecrire le cafe app').isVague
      )
      expect(evaluateAmbiguity('Réviser chapitre 4').isVague).toBe(false)
    })
  })

  it('evaluates well under 5 ms per title', () => {
    const start = performance.now()
    for (let i = 0; i < 50; i++) {
      evaluateAmbiguity('Write unit test for Stripe webhook 404 response')
    }
    expect((performance.now() - start) / 50).toBeLessThan(5)
  })
})
