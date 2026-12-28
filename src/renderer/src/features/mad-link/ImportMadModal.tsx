import type React from 'react'
import { useEffect, useState } from 'react'
import type { MadPastePreview } from '@shared/types/madLink'
import { localDateStr } from '@shared/date'
import { Dialog, DialogHeader } from '@/components/ui/dialog'
import { dialogButton } from '@/components/ui/dialogButton'
import { useToast } from '@/lib/useToast'

export interface ImportMadModalProps {
  isOpen: boolean
  onClose: () => void
  onImported?: () => Promise<void>
}

export function ImportMadModal({
  isOpen,
  onClose,
  onImported
}: ImportMadModalProps): React.JSX.Element | null {
  const toast = useToast()
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<MadPastePreview | null>(null)
  const [day, setDay] = useState(() => localDateStr(new Date()))
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (!isOpen || !text.trim()) {
        setPreview(null)
        if (!isOpen) setText('')
        return
      }
      window.api.madLink
        .previewPaste(text)
        .then((res) => {
          if (cancelled) return
          setPreview(res)
          if (res.day) setDay(res.day)
        })
        .catch(() => {
          if (!cancelled) setPreview(null)
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [isOpen, text])

  const today = localDateStr(new Date())
  const isFutureDay = day > today

  const handleImport = async (): Promise<void> => {
    if (!preview?.valid || isFutureDay || importing) return
    setImporting(true)
    try {
      const res = await window.api.madLink.importPaste({ text, day })
      if (!res.success) {
        toast.error(res.error, 'Import Failed')
        return
      }
      toast.success(
        `Added ${res.conceptsAdded} concept(s), ${res.questionsAdded} question(s), and ${res.reviewsAdded} answer(s).`,
        'Imported from MAD'
      )
      await onImported?.()
      onClose()
    } finally {
      setImporting(false)
    }
  }

  if (!isOpen) return null

  return (
    <Dialog open={isOpen} onClose={onClose} labelledBy="import-mad-title" className="max-w-xl">
      <DialogHeader
        id="import-mad-title"
        title="Import from MAD"
        description='Paste a block created by saying "save for era" in your MAD web chat. Desktop users can connect a shared folder instead.'
      />

      <div className="space-y-4">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder="MAD v1 | topic-slug | Topic Title | 2026-12-20"
          className="w-full rounded-xl border border-input bg-card p-3 font-mono text-[12px] text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
        />

        {preview && !preview.valid && (
          <div className="rounded-lg border border-apple-red/30 bg-apple-red/10 p-3 text-[13px] text-apple-red">
            {preview.error}
          </div>
        )}

        {preview && preview.valid && (
          <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-3.5 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-foreground">{preview.topicTitle}</div>
                <div className="text-[12px] text-muted-foreground">{preview.topicSlug}</div>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                Study date
                <input
                  type="date"
                  value={day}
                  max={today}
                  onChange={(e) => setDay(e.target.value)}
                  className="rounded-md border border-input bg-card px-2 py-1 text-[12px] text-foreground"
                />
              </label>
            </div>

            {isFutureDay && (
              <div className="text-[12px] text-apple-red">
                A future date cannot be imported. Change the date to today or earlier.
              </div>
            )}

            <div className="flex flex-wrap gap-4 text-[12px] text-foreground">
              <span>
                Concepts: <strong>{preview.conceptCount}</strong> ({preview.newConceptCount} new)
              </span>
              <span>
                Questions: <strong>{preview.questionCount}</strong> ({preview.newQuestionCount} new)
              </span>
              <span>
                Answers: <strong>{preview.answerCount}</strong> ({preview.newAnswerCount} new)
              </span>
            </div>

            {preview.alreadyImported && (
              <div className="text-[12px] font-medium text-muted-foreground">Already imported</div>
            )}

            {preview.rejected.length > 0 && (
              <div className="space-y-1 rounded-lg bg-apple-amber/10 p-2 text-[12px]">
                <div className="font-medium text-apple-amber">
                  {preview.rejected.length} line(s) skipped
                </div>
                {preview.rejected.slice(0, 5).map((r, i) => (
                  <div key={`${r.line}-${i}`} className="text-muted-foreground">
                    Line {r.line}: {r.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={dialogButton.secondary}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!preview?.valid || isFutureDay || importing}
            onClick={() => void handleImport()}
            className={dialogButton.primary}
          >
            {importing ? 'Importing…' : 'Import'}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
