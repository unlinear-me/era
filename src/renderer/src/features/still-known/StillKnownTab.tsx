import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { LearningOffer, StillKnownEvidence, StillKnownSummary } from '@shared/types/learning'
import { localDateStr, shiftDate } from '@shared/date'
import { EmptyState, PageHeader, PageShell } from '@/components/DashboardLayout'
import { Dialog, DialogHeader, Spinner } from '@/components/ui/dialog'
import { dialogButton } from '@/components/ui/dialogButton'
import { useToast } from '@/lib/useToast'

function formatRate(pass: number, total: number, rate: number | null): string {
  if (rate === null) return `Not enough recalls yet (${total}/10)`
  return `${rate}% (${pass}/${total})`
}

export function StillKnownTab(): React.JSX.Element {
  const toast = useToast()
  const [data, setData] = useState<StillKnownSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [evidence, setEvidence] = useState<StillKnownEvidence | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await window.api.learning.getStillKnown())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    const unsub = window.api.events.onDataUpdated((target) => {
      if (target?.syncLearning) void load()
    })
    return () => {
      window.clearTimeout(t)
      unsub?.()
    }
  }, [load])

  const openEvidence = async (itemId: string): Promise<void> => {
    const ev = await window.api.learning.getStillKnownEvidence(itemId)
    if (ev) setEvidence(ev)
  }

  const handlePlanOffer = async (offer: LearningOffer, day: string): Promise<void> => {
    await window.api.learning.planOffer({ offerId: offer.id, day })
    toast.success(`Scheduled "${offer.title}" for ${day}.`, 'Planned')
    await load()
  }

  const handleCopyForMad = async (topicId: string): Promise<void> => {
    const text = await window.api.madLink.getCopyText(topicId)
    if (!text) return
    await navigator.clipboard.writeText(text)
    toast.success('Copied topic status for MAD.', 'Copy for MAD')
  }

  const today = localDateStr(new Date())
  const tomorrow = shiftDate(today, 1)

  return (
    <PageShell className="custom-scrollbar flex flex-col overflow-y-auto">
      <PageHeader title="What you still know" />

      <p className="mb-5 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
        You marked these answers yourself, with no AI in era. era can&apos;t see whether you had
        help elsewhere. Ideas appear once your latest counted recall was a pass at least 14 days
        after the idea was last asked, used, or taught.
      </p>

      {loading && (
        <div className="flex items-center justify-center py-12">
          <Spinner />
        </div>
      )}

      {!loading && (!data || data.topics.length === 0) && (
        <EmptyState
          title="No delayed recalls yet"
          description="Complete a learning task or connect MAD. Ideas recalled after 14+ days will appear here with the evidence behind them."
        />
      )}

      {!loading && data && data.topics.length > 0 && (
        <div className="space-y-4">
          {data.topics.map((topic) => (
            <section
              key={topic.topicId}
              className="space-y-3 rounded-2xl border border-border bg-card p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-semibold text-foreground">{topic.topicTitle}</h2>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    {topic.ideas.length} idea(s) still known · {topic.minutesSpent} min spent
                  </p>
                </div>
                {topic.source === 'mad' && (
                  <button
                    type="button"
                    onClick={() => void handleCopyForMad(topic.topicId)}
                    className={dialogButton.secondary}
                  >
                    Copy for MAD
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-surface/60 p-3 text-[13px]">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Recalled after 14+ days
                  </div>
                  <div className="mt-1 font-medium text-foreground">
                    {formatRate(topic.recall14Pass, topic.recall14Count, topic.recall14Rate)}
                  </div>
                </div>
                <div className="rounded-xl bg-surface/60 p-3 text-[13px]">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    When you were sure
                  </div>
                  <div className="mt-1 font-medium text-foreground">
                    {formatRate(topic.surePass, topic.sureCount, topic.sureRate)}
                  </div>
                </div>
              </div>

              {topic.ideas.length > 0 && (
                <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
                  {topic.ideas.map((idea) => (
                    <li key={idea.itemId}>
                      <button
                        type="button"
                        onClick={() => void openEvidence(idea.itemId)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-surface/70"
                      >
                        <span className="font-medium text-foreground">
                          {idea.conceptRef ? `${idea.conceptRef} · ` : ''}
                          {idea.title}
                        </span>
                        <span className="shrink-0 text-[12px] text-muted-foreground">
                          {idea.gapDays}d gap · {idea.day}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {topic.offer && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface/50 px-3.5 py-3 text-[13px]">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {topic.offer.kind === 'mission' ? 'Open mission' : 'Next lesson'}
                    </span>
                    <div className="font-medium text-foreground">{topic.offer.title}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handlePlanOffer(topic.offer!, today)}
                      className={dialogButton.primary}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePlanOffer(topic.offer!, tomorrow)}
                      className={dialogButton.secondary}
                    >
                      Tomorrow
                    </button>
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {evidence && (
        <Dialog
          open={Boolean(evidence)}
          onClose={() => setEvidence(null)}
          labelledBy="still-known-evidence-title"
          className="max-w-lg"
        >
          <DialogHeader
            id="still-known-evidence-title"
            title={evidence.title}
            description={`${evidence.topicTitle} · ${evidence.day} (${evidence.gapDays} days gap)`}
          />
          <div className="space-y-3 text-[13px]">
            {evidence.mode === 'do' && (
              <div className="rounded-md bg-surface px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
                Practised, marked by you
              </div>
            )}
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Question
              </div>
              <div className="mt-1 whitespace-pre-wrap text-foreground">{evidence.question}</div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Answer key
              </div>
              <div className="mt-1 whitespace-pre-wrap text-foreground">{evidence.answerKey}</div>
            </div>
            {evidence.said !== undefined && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Your answer
                </div>
                <div className="mt-1 whitespace-pre-wrap text-foreground">{evidence.said}</div>
              </div>
            )}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setEvidence(null)}
                className={dialogButton.secondary}
              >
                Close
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </PageShell>
  )
}
