import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { LearningOffer, RecallPromptItem, RecallSessionData } from '@shared/types/learning'
import { shiftDate, localDateStr } from '@shared/date'
import { Dialog, DialogHeader, Spinner } from '@/components/ui/dialog'
import { dialogButton } from '@/components/ui/dialogButton'
import { useToast } from '@/lib/useToast'

export interface RecallModalProps {
  goalId: string | null
  onClose: () => void
  onCompleted?: (goalId: string) => Promise<void>
}

export function RecallModal({
  goalId,
  onClose,
  onCompleted
}: RecallModalProps): React.JSX.Element | null {
  const toast = useToast()
  const [session, setSession] = useState<RecallSessionData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const [noteDraft, setNoteDraft] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [sureChosen, setSureChosen] = useState<boolean | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [pickDay, setPickDay] = useState(() => shiftDate(localDateStr(new Date()), 2))
  const [showPickDay, setShowPickDay] = useState(false)

  // Do-it timer uses wall-clock elapsed time so sleep or hidden window never stretches it.
  const [doItStartedAt, setDoItStartedAt] = useState<number | null>(null)
  const [doItDone, setDoItDone] = useState(false)
  const [doItRemaining, setDoItRemaining] = useState<number>(0)
  const shownAtRef = useRef<number>(0)

  const resetCardState = useCallback((prompt?: RecallPromptItem) => {
    setSaid('')
    setNoteDraft('')
    setRevealed(false)
    setSureChosen(undefined)
    setDoItStartedAt(null)
    setDoItDone(false)
    setDoItRemaining(prompt?.seconds ?? 60)
    shownAtRef.current = Date.now()
  }, [])

  const loadSession = useCallback(async () => {
    if (!goalId) return
    setLoading(true)
    setError(null)
    try {
      const data = await window.api.learning.getRecallSession(goalId)
      setSession(data)
      resetCardState(data.items[0])
      if (data.items.length === 0) {
        setStatusMsg('All recall items complete.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [goalId, resetCardState])

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!goalId) {
        setSession(null)
        return
      }
      void loadSession()
    }, 0)
    return () => window.clearTimeout(t)
  }, [goalId, loadSession])

  const current = session?.items[0]
  const totalSeconds = current?.seconds ?? 60

  useEffect(() => {
    if (!doItStartedAt || doItDone) return
    const tick = (): void => {
      const elapsed = Math.floor((Date.now() - doItStartedAt) / 1000)
      const left = Math.max(0, totalSeconds - elapsed)
      setDoItRemaining(left)
      if (left <= 0) {
        setDoItDone(true)
        setRevealed(true)
        setStatusMsg('Timer finished. Check the sign and mark whether you got it.')
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [doItStartedAt, doItDone, totalSeconds])

  const submitAnswer = useCallback(
    async (result: 'pass' | 'miss', overrideSure?: boolean, overrideSaid?: string) => {
      if (!goalId || !current || submitting) return
      setSubmitting(true)
      try {
        const elapsedSec = Math.min(300, Math.max(0, (Date.now() - shownAtRef.current) / 1000))
        if (!current.hasNote && noteDraft.trim()) {
          await window.api.learning.saveRecallNote({
            itemId: current.item.id,
            note: noteDraft.trim()
          })
        }
        const id = crypto.randomUUID()
        await window.api.learning.submitRecall({
          id,
          goalId,
          itemId: current.item.id,
          questionId: current.questionId,
          question: current.question,
          answerKey: current.answerKey,
          said: current.mode === 'do' ? undefined : (overrideSaid ?? said),
          sure: current.isRetry || current.mode === 'do' ? undefined : (overrideSure ?? sureChosen),
          result,
          seconds: elapsedSec,
          retry: current.isRetry,
          mode: current.mode
        })
        setStatusMsg(result === 'pass' ? 'Marked got it.' : 'Marked missed it.')
        const next = await window.api.learning.getRecallSession(goalId)
        setSession(next)
        resetCardState(next.items[0])
        if (next.remainingCount === 0 && onCompleted) {
          await onCompleted(goalId)
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err), 'Recall Error')
      } finally {
        setSubmitting(false)
      }
    },
    [goalId, current, submitting, noteDraft, said, sureChosen, resetCardState, onCompleted, toast]
  )

  const handleFlagQuestion = async (): Promise<void> => {
    if (!goalId || !current?.questionId) return
    setSubmitting(true)
    try {
      const next = await window.api.learning.flagRecallQuestion({
        goalId,
        itemId: current.item.id,
        questionId: current.questionId
      })
      setSession(next)
      resetCardState(next.items[0])
      toast.info('Question marked as bad and skipped.', 'Bad question')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSkipDoIt = async (): Promise<void> => {
    if (!goalId || !current?.questionId) return
    setSubmitting(true)
    try {
      const next = await window.api.learning.skipDoItQuestion({
        goalId,
        itemId: current.item.id,
        questionId: current.questionId
      })
      setSession(next)
      resetCardState(next.items[0])
    } finally {
      setSubmitting(false)
    }
  }

  const handleChangeLastMark = async (
    reviewId: string,
    nextResult: 'pass' | 'miss'
  ): Promise<void> => {
    if (!goalId) return
    setSubmitting(true)
    try {
      await window.api.learning.changeRecallMark({ reviewId, result: nextResult })
      await loadSession()
      setStatusMsg(`Changed mark to ${nextResult === 'pass' ? 'got it' : 'missed it'}.`)
    } finally {
      setSubmitting(false)
    }
  }

  const handlePlanOffer = async (offer: LearningOffer, day: string): Promise<void> => {
    try {
      await window.api.learning.planOffer({ offerId: offer.id, day })
      toast.success(`Scheduled "${offer.title}" for ${day}.`, 'Offer Planned')
      setSession((prev) => (prev ? { ...prev, offer: null } : prev))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err), 'Could not schedule')
    }
  }

  const handleHideOffer = async (offer: LearningOffer): Promise<void> => {
    await window.api.learning.hideOffer(offer.id)
    setSession((prev) => (prev ? { ...prev, offer: null } : prev))
  }

  // Keyboard shortcuts for fast review (Sure=1, Not sure=2, Don't know=3, Got it=G, Missed=M)
  useEffect(() => {
    if (!goalId || !current) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) {
        if (!((e.ctrlKey || e.metaKey) && e.key === 'Enter')) return
      }
      if (!revealed && current.mode === 'type') {
        if (current.isRetry && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          setRevealed(true)
        } else if (!current.isRetry && e.altKey && e.key === '1') {
          e.preventDefault()
          setSureChosen(true)
          setRevealed(true)
        } else if (!current.isRetry && e.altKey && e.key === '2') {
          e.preventDefault()
          setSureChosen(false)
          setRevealed(true)
        } else if (!current.isRetry && e.altKey && e.key === '3') {
          e.preventDefault()
          void submitAnswer('miss', false, "I don't know")
        }
      } else if (revealed) {
        if (e.key.toLowerCase() === 'g' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          void submitAnswer('pass')
        } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          void submitAnswer('miss')
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goalId, current, revealed, submitAnswer])

  if (!goalId) return null

  const lastAnswer = session?.answers[session.answers.length - 1]

  return (
    <Dialog
      open={Boolean(goalId)}
      onClose={onClose}
      labelledBy="recall-modal-title"
      className="max-w-xl"
    >
      <DialogHeader
        id="recall-modal-title"
        title={session?.topicTitle || 'Recall'}
        description={
          session
            ? session.remainingCount > 0
              ? `${session.remainingCount} left in this session`
              : 'Session complete'
            : undefined
        }
      />

      <div aria-live="polite" className="sr-only">
        {statusMsg}
      </div>

      {loading && (
        <div className="flex items-center justify-center py-10">
          <Spinner />
        </div>
      )}

      {!loading && error && (
        <div className="rounded-lg border border-apple-red/30 bg-apple-red/10 p-3 text-[13px] text-apple-red">
          {error}
        </div>
      )}

      {!loading && !error && session && current && (
        <div className="space-y-4">
          {current.isRetry && (
            <div className="rounded-md bg-apple-amber/15 px-3 py-1.5 text-[12px] font-medium text-apple-amber">
              Retry — doesn&apos;t change your schedule
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[12px] font-medium text-muted-foreground">
              {current.item.title}
            </div>
            <div className="text-[16px] font-medium leading-snug text-foreground whitespace-pre-wrap">
              {current.question}
            </div>
          </div>

          {current.mode === 'do' ? (
            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
              <p className="text-[12px] font-medium text-apple-amber">Stop if it hurts.</p>
              {!revealed ? (
                <div className="flex flex-wrap items-center gap-3">
                  {!doItStartedAt ? (
                    <button
                      type="button"
                      onClick={() => setDoItStartedAt(Date.now())}
                      className={dialogButton.primary}
                    >
                      Start ({totalSeconds}s)
                    </button>
                  ) : (
                    <>
                      <span className="font-mono text-[20px] font-semibold tabular-nums">
                        {Math.floor(doItRemaining / 60)}:
                        {String(doItRemaining % 60).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDoItDone(true)
                          setRevealed(true)
                        }}
                        className={dialogButton.primary}
                      >
                        Done early
                      </button>
                    </>
                  )}
                  {current.canSkipDoIt && (
                    <button
                      type="button"
                      onClick={() => void handleSkipDoIt()}
                      className={dialogButton.secondary}
                    >
                      Can&apos;t do this now
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg bg-card p-3 text-[14px] text-foreground whitespace-pre-wrap">
                    <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Check for this sign
                    </div>
                    {current.answerKey}
                  </div>
                  <div className="text-[13px] font-medium text-foreground">Did you get it?</div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitAnswer('pass')}
                      className={dialogButton.primary}
                    >
                      Yes (G)
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitAnswer('miss')}
                      className={dialogButton.danger}
                    >
                      No (M)
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                value={said}
                onChange={(e) => setSaid(e.target.value)}
                disabled={revealed || submitting}
                rows={4}
                placeholder="Write your answer from memory…"
                className="w-full rounded-xl border border-input bg-card p-3 text-[14px] text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20 disabled:opacity-70"
              />

              {!revealed ? (
                <div className="flex flex-wrap items-center gap-2">
                  {current.isRetry ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setRevealed(true)}
                      className={dialogButton.primary}
                    >
                      Submit
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setSureChosen(true)
                          setRevealed(true)
                        }}
                        className={dialogButton.primary}
                      >
                        Sure (Alt+1)
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setSureChosen(false)
                          setRevealed(true)
                        }}
                        className={dialogButton.secondary}
                      >
                        Not sure (Alt+2)
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void submitAnswer('miss', false, "I don't know")}
                        className={dialogButton.ghost}
                      >
                        I don&apos;t know (Alt+3)
                      </button>
                    </>
                  )}
                  {current.canFlagQuestion && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleFlagQuestion()}
                      className={`${dialogButton.ghost} ml-auto text-muted-foreground`}
                    >
                      Bad question
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
                  {current.hasNote ? (
                    <div className="space-y-2 text-[14px] text-foreground whitespace-pre-wrap">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Answer key
                      </div>
                      {current.answerKey && <div>{current.answerKey}</div>}
                      {current.checkInNotes && (
                        <div className="mt-2 rounded-lg bg-card p-2.5 text-[13px]">
                          <div className="mb-1 text-[11px] font-semibold text-muted-foreground">
                            Your notes at the time
                          </div>
                          {current.checkInNotes}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[13px] text-foreground">
                        You have no notes on this. Check your source, then mark yourself.
                      </p>
                      <textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        rows={2}
                        placeholder="Write down the main ideas to save as your key next time…"
                        className="w-full rounded-lg border border-input bg-card p-2 text-[13px]"
                      />
                    </div>
                  )}

                  <p className="text-[12px] text-muted-foreground">
                    Got it means you had every main idea.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitAnswer('pass')}
                      className={dialogButton.primary}
                    >
                      Got it (G)
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitAnswer('miss')}
                      className={dialogButton.danger}
                    >
                      Missed it (M)
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {lastAnswer?.result === 'miss' && !revealed && current.why && (
            <div className="rounded-lg bg-apple-red/10 p-3 text-[13px] text-foreground">
              <span className="font-semibold">Why: </span>
              {current.why}
            </div>
          )}

          {lastAnswer && lastAnswer.canChangeMark && (
            <div className="flex items-center justify-between border-t border-border pt-2.5 text-[12px] text-muted-foreground">
              <span>
                Last answer ({lastAnswer.title}):{' '}
                <strong>{lastAnswer.result === 'pass' ? 'Got it' : 'Missed it'}</strong>
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  void handleChangeLastMark(
                    lastAnswer.reviewId,
                    lastAnswer.result === 'pass' ? 'miss' : 'pass'
                  )
                }
                className="cursor-pointer underline hover:text-foreground"
              >
                Change to {lastAnswer.result === 'pass' ? 'Missed it' : 'Got it'}
              </button>
            </div>
          )}
        </div>
      )}

      {!loading && !error && session && !current && (
        <div className="space-y-4">
          {session.answers.length === 0 ? (
            <p className="text-[14px] text-muted-foreground">Nothing left to recall today.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-[14px] font-medium text-foreground">
                Finished {session.answers.filter((a) => !a.retry).length} item(s).
              </p>
              {lastAnswer && lastAnswer.result === 'miss' && (
                <p className="text-[12px] text-muted-foreground">
                  Missed items will come back tomorrow.
                </p>
              )}
            </div>
          )}

          {session.offer && (
            <div className="space-y-3 rounded-xl border border-border bg-surface/60 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {session.offer.kind === 'mission' ? 'Suggested mission' : 'Next lesson'}
              </div>
              <div className="text-[15px] font-semibold text-foreground">{session.offer.title}</div>
              {session.offer.task && (
                <p className="text-[13px] text-muted-foreground whitespace-pre-wrap">
                  {session.offer.task}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handlePlanOffer(session.offer!, localDateStr(new Date()))}
                  className={dialogButton.primary}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handlePlanOffer(session.offer!, shiftDate(localDateStr(new Date()), 1))
                  }
                  className={dialogButton.secondary}
                >
                  Tomorrow
                </button>
                <button
                  type="button"
                  onClick={() => setShowPickDay((v) => !v)}
                  className={dialogButton.secondary}
                >
                  Pick a day
                </button>
                <button
                  type="button"
                  onClick={() => void handleHideOffer(session.offer!)}
                  className={dialogButton.ghost}
                >
                  Not now
                </button>
              </div>
              {showPickDay && (
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={pickDay}
                    min={localDateStr(new Date())}
                    onChange={(e) => setPickDay(e.target.value)}
                    className="rounded-lg border border-input bg-card px-2 py-1 text-[13px]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePlanOffer(session.offer!, pickDay)}
                    className={dialogButton.primary}
                  >
                    Schedule
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={dialogButton.secondary}>
              Close
            </button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
