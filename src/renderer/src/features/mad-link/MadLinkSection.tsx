import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { MadLinkStatus } from '@shared/types/madLink'
import type { PausedRecallTopic } from '@shared/types/learning'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { useToast } from '@/lib/useToast'
import { ImportMadModal } from './ImportMadModal'

export interface MadLinkSectionProps {
  recallMinutesPerDay: number
  onRecallMinutesChange: (mins: number) => void
  onChanged?: () => Promise<void>
}

export function MadLinkSection({
  recallMinutesPerDay,
  onRecallMinutesChange,
  onChanged
}: MadLinkSectionProps): React.JSX.Element {
  const toast = useToast()
  const [status, setStatus] = useState<MadLinkStatus | null>(null)
  const [pausedTopics, setPausedTopics] = useState<PausedRecallTopic[]>([])
  const [showConnectModal, setShowConnectModal] = useState(false)
  const [showDisconnectModal, setShowDisconnectModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([
        window.api.madLink.getStatus(),
        window.api.learning.getPausedTopics()
      ])
      setStatus(s)
      setPausedTopics(p)
    } catch (err) {
      console.warn('Failed to load MAD link status:', err)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const handleConnect = async (useDefault: boolean): Promise<void> => {
    const res = await window.api.madLink.connect({ useDefault })
    if (!res.success) {
      if (!res.canceled) toast.error(res.error)
      return
    }
    setShowConnectModal(false)
    setStatus(res.status)
    toast.success('MAD folder connected')
    await onChanged?.()
  }

  const handleDisconnect = async (removeImported: boolean): Promise<void> => {
    await window.api.madLink.disconnect({ removeImported })
    setShowDisconnectModal(false)
    toast.info(removeImported ? 'Disconnected and removed MAD concepts' : 'Disconnected MAD folder')
    await load()
    await onChanged?.()
  }

  const handleResume = async (topicId: string): Promise<void> => {
    await window.api.learning.setTopicPaused({ topicId, paused: false })
    toast.success('Topic resumed')
    await load()
    await onChanged?.()
  }

  return (
    <>
      <div className="divide-y divide-border">
        <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-foreground">Recall time per day</div>
            <div className="text-[13px] text-muted-foreground">
              Caps how many recall items era asks each day (5 to 60 minutes).
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={5}
              max={60}
              value={recallMinutesPerDay}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (Number.isFinite(n))
                  onRecallMinutesChange(Math.max(5, Math.min(60, Math.round(n))))
              }}
              aria-label="Recall time per day in minutes"
              className="h-8 w-16 rounded-lg border border-input bg-card px-2 text-center text-[13px] tabular-nums"
            />
            <span className="text-[12px] font-semibold text-muted-foreground">min</span>
          </div>
        </div>

        <div className="space-y-2.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">MAD link</div>
              <div className="text-[13px] text-muted-foreground">
                {status?.connected
                  ? `Connected to ${status.folderPath}`
                  : 'Sync concepts and reviews with a local MAD folder.'}
              </div>
              {status?.connected && status.lastReadAt && (
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  Last read: {new Date(status.lastReadAt).toLocaleString()}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setShowImportModal(true)}>
                Import from MAD
              </Button>
              {status?.connected ? (
                <Button size="sm" variant="ghost" onClick={() => setShowDisconnectModal(true)}>
                  Disconnect
                </Button>
              ) : (
                <Button size="sm" onClick={() => setShowConnectModal(true)}>
                  Connect MAD
                </Button>
              )}
            </div>
          </div>

          {status?.connected && !status.hasTopics && (
            <div className="rounded-lg bg-surface/80 p-3 text-[12px] text-muted-foreground">
              <span className="font-medium text-foreground">No MAD topics here yet.</span> Most AI
              apps may only write inside the current project. Give your app access to this folder,
              or choose the project&apos;s <code>mad-learning</code> folder here.
            </div>
          )}

          {status?.connected && status.rejectedCount > 0 && (
            <div className="rounded-lg bg-apple-amber/10 p-2.5 text-[12px] text-apple-amber">
              Skipped {status.rejectedCount} invalid line{status.rejectedCount === 1 ? '' : 's'} in
              MAD log files.
            </div>
          )}
        </div>

        {pausedTopics.length > 0 && (
          <div className="space-y-2 p-4">
            <div className="text-[14px] font-medium text-foreground">Paused recall topics</div>
            <div className="space-y-1.5">
              {pausedTopics.map((topic) => (
                <div
                  key={topic.topicId}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface/60 px-3 py-2 text-[13px]"
                >
                  <span className="truncate text-foreground">{topic.topicTitle}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleResume(topic.topicId)}
                  >
                    Resume
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={showConnectModal}
        onClose={() => setShowConnectModal(false)}
        labelledBy="connect-mad-title"
      >
        <DialogHeader
          id="connect-mad-title"
          title="Connect MAD folder"
          description="MAD's AI provider can read what is inside this folder. era only shares MAD concepts, questions, due dates, answers, and mission reports — never general logs or work tasks."
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => void handleConnect(false)}>
            Choose another folder
          </Button>
          <Button onClick={() => void handleConnect(true)}>
            Use {status?.defaultFolderPath ?? '~/mad-learning'}
          </Button>
        </DialogFooter>
      </Dialog>

      <Dialog
        open={showDisconnectModal}
        onClose={() => setShowDisconnectModal(false)}
        labelledBy="disconnect-mad-title"
      >
        <DialogHeader
          id="disconnect-mad-title"
          title="Disconnect MAD folder?"
          description="Choose whether to keep or remove the concepts imported from MAD."
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => void handleDisconnect(false)}>
            Keep imported concepts
          </Button>
          <Button variant="destructive" onClick={() => void handleDisconnect(true)}>
            Remove imported concepts
          </Button>
        </DialogFooter>
      </Dialog>

      <ImportMadModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={async () => {
          await load()
          await onChanged?.()
        }}
      />
    </>
  )
}
