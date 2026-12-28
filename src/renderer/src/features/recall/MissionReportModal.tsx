import type React from 'react'
import { useState } from 'react'
import type { LearningOffer } from '@shared/types/learning'
import { Dialog, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

export interface MissionReportModalProps {
  offer: LearningOffer | null
  onClose: () => void
  onSubmit: (offerId: string, report: string) => Promise<void>
}

export function MissionReportModal({
  offer,
  onClose,
  onSubmit
}: MissionReportModalProps): React.JSX.Element | null {
  const [report, setReport] = useState('')
  const [saving, setSaving] = useState(false)

  if (!offer) return null

  const submit = async (text: string): Promise<void> => {
    setSaving(true)
    try {
      await onSubmit(offer.id, text)
      setReport('')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={Boolean(offer)} onClose={onClose} labelledBy="mission-report-title">
      <DialogHeader
        id="mission-report-title"
        title={offer.title}
        description={offer.ask || 'How did it go?'}
      />
      <textarea
        value={report}
        onChange={(e) => setReport(e.target.value)}
        rows={4}
        placeholder="Optional note to send back to MAD…"
        className="w-full resize-y rounded-xl border border-input bg-card p-3 text-[14px] text-foreground outline-none focus:border-accent/70"
      />
      <DialogFooter>
        <Button variant="ghost" disabled={saving} onClick={() => void submit('')}>
          Skip
        </Button>
        <Button disabled={saving} onClick={() => void submit(report)}>
          Save report
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
