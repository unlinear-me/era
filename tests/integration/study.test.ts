import { afterEach, describe, expect, it, vi } from 'vitest'
import { StudyService } from '../../src/main/services/StudyService'
import { openData } from '../support/device'

function makeStudyJson(): string {
  return JSON.stringify({
    title: 'Sample 16-Idea Study',
    limitMinutes: 10,
    ideas: Array.from({ length: 16 }, (_, i) => ({
      id: `idea-${i + 1}`,
      title: `Idea ${i + 1}`,
      description: `Short summary of idea ${i + 1}`,
      questions: [
        { question: `Q1 for ${i + 1}?`, key: `K1 for ${i + 1}` },
        { question: `Q2 for ${i + 1}?`, key: `K2 for ${i + 1}` }
      ]
    }))
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('StudyService (SPEC-004)', () => {
  it('splits 8/8 stably, caps time, gates quiz to day 7, and keeps answers blind', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T10:00:00'), toFake: ['Date'] })
    const data = openData()
    const svc = new StudyService(data.getDb(), data.settingsRepo)

    const study = svc.importFromJson(makeStudyJson())
    expect(study.ideas.filter((i) => i.group === 'mad')).toHaveLength(8)
    expect(study.ideas.filter((i) => i.group === 'plain')).toHaveLength(8)

    // Re-reading preserves the split
    expect(svc.getStudy(study.id)?.ideas.map((i) => i.group)).toEqual(
      study.ideas.map((i) => i.group)
    )

    // Strict time cap
    const firstId = study.ideas[0].id
    const afterStudy = svc.logStudyTime({
      studyId: study.id,
      ideaId: firstId,
      seconds: 9999
    })
    expect(afterStudy.ideas[0].secondsUsed).toBe(600)

    // Quiz locked before day 7
    vi.setSystemTime(new Date('2026-01-07T10:00:00'))
    expect(svc.getStudyQuiz(study.id)).toHaveLength(0)

    // Opens on day 7
    vi.setSystemTime(new Date('2026-01-08T10:00:00'))
    expect(svc.getStudyQuiz(study.id)).toHaveLength(1)
    svc.submitStudyAnswer({ studyId: study.id, ideaId: firstId, questionIndex: 0, said: 'ans1' })
    svc.submitStudyAnswer({ studyId: study.id, ideaId: firstId, questionIndex: 1, said: 'ans2' })

    // Answers export omits group field (blind marking)
    const preview = svc.buildExportPreview(study.id)
    const answers = JSON.parse(preview.answersJson) as { ideas: Array<Record<string, unknown>> }
    expect(answers.ideas.every((i) => !('group' in i))).toBe(true)
    const key = JSON.parse(preview.keyJson) as { groups: Array<{ group: string }> }
    expect(key.groups.filter((g) => g.group === 'mad')).toHaveLength(8)
  })
})
