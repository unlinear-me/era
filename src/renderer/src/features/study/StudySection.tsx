import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { StudyExportPreview, StudyQuizItem, StudySummary } from '@shared/types/study'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { useToast } from '@/lib/useToast'

export function StudySection(): React.JSX.Element {
  const toast = useToast()
  const [studies, setStudies] = useState<StudySummary[]>([])
  const [activeQuiz, setActiveQuiz] = useState<{ studyId: string; items: StudyQuizItem[] } | null>(
    null
  )
  const [exportPreview, setExportPreview] = useState<StudyExportPreview | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      setStudies(await window.api.study.list())
    } catch (err) {
      console.warn('Failed to load studies:', err)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const handleImport = async (): Promise<void> => {
    const res = await window.api.study.importStudy()
    if (!res.success) {
      if (!res.canceled) toast.error(res.error)
      return
    }
    toast.success(`Imported study "${res.study.title}"`)
    await load()
  }

  const openQuiz = async (studyId: string): Promise<void> => {
    const items = await window.api.study.getQuiz(studyId)
    setActiveQuiz({ studyId, items })
  }

  const openExport = async (studyId: string): Promise<void> => {
    setExportPreview(await window.api.study.previewExport(studyId))
  }

  const handleExportSave = async (): Promise<void> => {
    if (!exportPreview) return
    const res = await window.api.study.exportStudy(exportPreview.studyId)
    if (res.success) {
      toast.success('Exported answers and blind key files')
      setExportPreview(null)
    } else if (!res.canceled && res.error) {
      toast.error(res.error)
    }
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[14px] font-medium text-foreground">Delayed recall study</div>
          <div className="text-[13px] text-muted-foreground">
            Optional blind comparison runner for a 16-idea study file.
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => void handleImport()}>
          Import study
        </Button>
      </div>

      {studies.map((study) => (
        <div
          key={study.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface/60 px-3 py-2 text-[13px]"
        >
          <div>
            <div className="font-medium text-foreground">{study.title}</div>
            <div className="text-[12px] text-muted-foreground">
              {study.completedQuizCount}/{study.totalIdeas} quizzed
              {study.finished ? ' · Finished' : ' · In progress'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void openQuiz(study.id)}>
              Quiz
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void openExport(study.id)}>
              Export
            </Button>
          </div>
        </div>
      ))}

      <Dialog open={Boolean(activeQuiz)} onClose={() => setActiveQuiz(null)} className="max-w-lg">
        <DialogHeader
          title="Delayed quiz"
          description="Groups and answer keys stay hidden until export."
        />
        <div className="max-h-80 space-y-3 overflow-y-auto">
          {activeQuiz?.items.length === 0 && (
            <p className="text-[13px] text-muted-foreground">No ideas are due for quiz yet.</p>
          )}
          {activeQuiz?.items.map((item) => (
            <div key={item.ideaId} className="space-y-2 rounded-lg border border-border p-3">
              <div className="text-[13px] font-semibold">{item.title}</div>
              {item.questions.map((q) => {
                const key = `${item.ideaId}:${q.questionIndex}`
                return (
                  <div key={key} className="space-y-1">
                    <div className="text-[12px] text-muted-foreground">{q.question}</div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={answers[key] ?? ''}
                        onChange={(e) => setAnswers((p) => ({ ...p, [key]: e.target.value }))}
                        className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-[12px]"
                      />
                      <Button
                        size="sm"
                        onClick={async () => {
                          await window.api.study.submitAnswer({
                            studyId: activeQuiz.studyId,
                            ideaId: item.ideaId,
                            questionIndex: q.questionIndex,
                            said: answers[key] ?? ''
                          })
                          await openQuiz(activeQuiz.studyId)
                          await load()
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button onClick={() => setActiveQuiz(null)}>Close</Button>
        </DialogFooter>
      </Dialog>

      <Dialog
        open={Boolean(exportPreview)}
        onClose={() => setExportPreview(null)}
        className="max-w-xl"
      >
        <DialogHeader
          title="Export study files"
          description={
            exportPreview?.finished
              ? 'Answers and blind key will be saved as two separate files.'
              : 'This study is unfinished and will be marked as unfinished in the export.'
          }
        />
        <pre className="max-h-60 overflow-auto rounded-lg bg-surface p-3 text-[11px]">
          {exportPreview?.answersJson}
        </pre>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setExportPreview(null)}>
            Cancel
          </Button>
          <Button onClick={() => void handleExportSave()}>Save files</Button>
        </DialogFooter>
      </Dialog>
    </div>
  )
}
