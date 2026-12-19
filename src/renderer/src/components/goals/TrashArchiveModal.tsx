import type React from 'react'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { type Task } from '@shared/types/task'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { useToast } from '../../lib/useToast'
import { getGroupTheme, type GroupColorId } from '../../lib/groupTheme'
import { useDialogA11y } from '../../lib/useDialogA11y'
import { ConfirmDialog } from '../ui/dialog'

interface TrashArchiveModalProps {
  isOpen: boolean
  onClose: () => void
  onGoalRestored?: (goal: Task) => void
}

const PAGE_SIZE = 50

export function TrashArchiveModal({
  isOpen,
  onClose,
  onGoalRestored
}: TrashArchiveModalProps): React.JSX.Element | null {
  const toast = useToast()
  const toastRef = useRef(toast)
  useEffect(() => {
    toastRef.current = toast
  }, [toast])

  const [deletedGoals, setDeletedGoals] = useState<Task[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [confirmEmptyTrashOpen, setConfirmEmptyTrashOpen] = useState(false)
  const [goalToDeletePermanently, setGoalToDeletePermanently] = useState<Task | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const loadDeletedGoals = useCallback(async (query?: string) => {
    setIsLoading(true)
    try {
      const q = typeof query === 'string' ? query.trim() || undefined : undefined
      const res = q
        ? await window.api.goals.getDeleted(PAGE_SIZE, 0, q)
        : await window.api.goals.getDeleted(PAGE_SIZE, 0)
      setDeletedGoals(res.goals)
      setTotalCount(res.totalCount)
    } catch (err) {
      console.error('Failed to load deleted goals:', err)
      toastRef.current.error('Could not load trash items.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  const handleLoadMore = async (): Promise<void> => {
    if (isLoadingMore || deletedGoals.length >= totalCount) return
    setIsLoadingMore(true)
    try {
      const q = searchQuery.trim() || undefined
      const currentOffset = deletedGoals.length
      const res = q
        ? await window.api.goals.getDeleted(PAGE_SIZE, currentOffset, q)
        : await window.api.goals.getDeleted(PAGE_SIZE, currentOffset)
      setDeletedGoals((prev) => {
        const ids = new Set(prev.map((g) => g.id))
        return [...prev, ...res.goals.filter((g) => !ids.has(g.id))]
      })
      setTotalCount(res.totalCount)
    } catch (err) {
      console.error('Failed to load more deleted goals:', err)
      toastRef.current.error('Could not load more trash items.')
    } finally {
      setIsLoadingMore(false)
    }
  }

  const isFirstMountRef = useRef(true)
  useEffect(() => {
    if (!isOpen) {
      isFirstMountRef.current = true
      return
    }
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false
      setSearchQuery('')
      loadDeletedGoals()
      return
    }
    const timer = setTimeout(() => {
      loadDeletedGoals(searchQuery)
    }, 200)
    return () => clearTimeout(timer)
  }, [isOpen, searchQuery, loadDeletedGoals])

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (confirmEmptyTrashOpen) {
          setConfirmEmptyTrashOpen(false)
          return
        }
        if (goalToDeletePermanently) {
          setGoalToDeletePermanently(null)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, confirmEmptyTrashOpen, goalToDeletePermanently])

  const handleRestore = async (goal: Task): Promise<void> => {
    setRestoringId(goal.id)
    try {
      const restored = await window.api.goals.restore(goal.id)
      if (restored) {
        setDeletedGoals((prev) => prev.filter((g) => g.id !== goal.id))
        setTotalCount((prev) => Math.max(0, prev - 1))
        const today = new Date().toLocaleDateString('en-CA')
        if (restored.date && restored.date !== today) {
          toast.success(`Task "${restored.title}" restored to ${restored.date}.`, 'Task Restored')
        } else {
          toast.success(`Task "${restored.title}" restored.`, 'Task Restored')
        }
        onGoalRestored?.(restored)
      }
    } catch (err) {
      console.error('Failed to restore goal:', err)
      toast.error('Could not restore task.')
    } finally {
      setRestoringId(null)
    }
  }

  const handleEmptyTrash = async (): Promise<void> => {
    setIsDeleting(true)
    try {
      const res = await window.api.goals.emptyTrash()
      setDeletedGoals([])
      setTotalCount(0)
      setConfirmEmptyTrashOpen(false)
      toast.success(
        res?.count ? `Permanently removed ${res.count} tasks.` : 'Trash emptied.',
        'Trash Emptied'
      )
    } catch (err) {
      console.error('Failed to empty trash:', err)
      toast.error('Could not empty trash.')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleHardDelete = async (goal: Task): Promise<void> => {
    setIsDeleting(true)
    try {
      const res = await window.api.goals.hardDelete(goal.id)
      if (res.success) {
        setDeletedGoals((prev) => prev.filter((g) => g.id !== goal.id))
        setTotalCount((prev) => Math.max(0, prev - 1))
        setGoalToDeletePermanently(null)
        toast.success(`Task "${goal.title}" permanently deleted.`, 'Task Deleted')
      }
    } catch (err) {
      console.error('Failed to permanently delete task:', err)
      toast.error('Could not permanently delete task.')
    } finally {
      setIsDeleting(false)
    }
  }

  const filteredGoals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return deletedGoals
    return deletedGoals.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.date.toLowerCase().includes(q) ||
        (g.groupTag && g.groupTag.toLowerCase().includes(q)) ||
        (g.note && g.note.toLowerCase().includes(q))
    )
  }, [deletedGoals, searchQuery])

  const dialogRef = useDialogA11y<HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape: !confirmEmptyTrashOpen && !goalToDeletePermanently
  })

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-9999 flex items-center justify-center bg-black/50 animate-in fade-in duration-150 p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-archive-title"
        tabIndex={-1}
        className="w-full max-w-2xl rounded-xl border border-border/80 bg-popover p-6 shadow-apple-popover animate-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-border/60 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                <line x1="10" x2="10" y1="11" y2="17" />
                <line x1="14" x2="14" y1="11" y2="17" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3
                  id="trash-archive-title"
                  className="text-[16px] font-bold tracking-tight text-foreground"
                >
                  Trash and archive
                </h3>
                <span
                  className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-medium text-muted-foreground"
                  title={`${totalCount} total tasks in trash`}
                >
                  {totalCount > deletedGoals.length
                    ? `${deletedGoals.length} of ${totalCount}`
                    : totalCount}
                </span>
              </div>
              <p className="text-[12px] text-muted-foreground">
                Recover previously deleted tasks back to your workspace.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {totalCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmEmptyTrashOpen(true)}
                className="h-8 px-2.5 text-xs gap-1.5 cursor-pointer"
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
                <span>Empty Trash</span>
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
              aria-label="Close"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" x2="6" y1="6" y2="18" />
                <line x1="6" x2="18" y1="6" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Filter Input */}
        <div className="py-3 shrink-0">
          <Input
            placeholder="Search deleted tasks by title, date, or tag..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 text-[13px]"
          />
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 min-h-[220px]">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-2">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              <p className="text-xs">Loading deleted tasks...</p>
            </div>
          ) : filteredGoals.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-2">
              <svg
                width="32"
                height="32"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="opacity-40"
              >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              </svg>
              <p className="text-sm font-medium">
                {searchQuery ? 'No matching deleted tasks' : 'Trash is empty'}
              </p>
              <p className="text-xs opacity-70">
                {searchQuery
                  ? 'Try a different search query'
                  : 'Tasks you delete will appear here for recovery'}
              </p>
            </div>
          ) : (
            filteredGoals.map((goal) => {
              const groupTheme = goal.groupColor
                ? getGroupTheme((goal.groupColor as GroupColorId) || 'slate')
                : null
              const isRestoring = restoringId === goal.id

              return (
                <div
                  key={goal.id}
                  className="group flex items-center justify-between gap-3 p-3 rounded-xl border border-border/60 bg-surface/50 hover:bg-secondary/40 transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-foreground truncate">
                        {goal.title}
                      </span>
                      {goal.groupTag && groupTheme && (
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[12px] font-medium border ${groupTheme.badgeBg} ${groupTheme.badgeText} ${groupTheme.badgeBorder}`}
                        >
                          {goal.groupTag}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-[12px] text-muted-foreground">
                      <span>Date: {goal.date}</span>
                      {goal.deletedAt && (
                        <span>
                          Deleted: {new Date(goal.deletedAt).toLocaleDateString()}{' '}
                          {new Date(goal.deletedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isRestoring || isDeleting}
                      onClick={() => handleRestore(goal)}
                      className="gap-1.5 text-xs h-8 px-3 border-border hover:border-primary/50 hover:bg-primary/10 hover:text-primary transition-all cursor-pointer"
                    >
                      {isRestoring ? (
                        <div className="h-3 w-3 animate-spin rounded-full border border-primary border-t-transparent" />
                      ) : (
                        <svg
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="1 4 1 10 7 10" />
                          <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                        </svg>
                      )}
                      <span>Restore</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isRestoring || isDeleting}
                      onClick={() => setGoalToDeletePermanently(goal)}
                      className="h-8 px-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                      title="Delete permanently"
                      aria-label={`Permanently delete "${goal.title}"`}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M3 6h18" />
                        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      </svg>
                    </Button>
                  </div>
                </div>
              )
            })
          )}

          {deletedGoals.length < totalCount && (
            <div className="pt-2 pb-1 flex flex-col items-center gap-1.5 text-center">
              {searchQuery && (
                <p className="text-[12px] text-muted-foreground">
                  Showing matches from {deletedGoals.length} loaded tasks (
                  {totalCount - deletedGoals.length} older tasks not searched yet).
                </p>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isLoadingMore}
                onClick={handleLoadMore}
                className="gap-2 text-xs"
              >
                {isLoadingMore ? (
                  <>
                    <div className="h-3 w-3 animate-spin rounded-full border border-primary border-t-transparent" />
                    <span>Loading more...</span>
                  </>
                ) : (
                  <>
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                    <span>Load More Tasks ({totalCount - deletedGoals.length} remaining)</span>
                  </>
                )}
              </Button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-4 mt-2 border-t border-border/60 flex items-center justify-between text-xs text-muted-foreground shrink-0">
          <span>Press Esc to close</span>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Done
          </Button>
        </div>

        <ConfirmDialog
          open={confirmEmptyTrashOpen}
          onCancel={() => setConfirmEmptyTrashOpen(false)}
          onConfirm={handleEmptyTrash}
          title="Empty Trash?"
          description={`All ${totalCount} ${totalCount === 1 ? 'task' : 'tasks'} in Trash will be deleted for good${
            totalCount > deletedGoals.length
              ? `, including ${totalCount - deletedGoals.length} not shown yet`
              : ''
          }. This can't be undone.`}
          confirmLabel="Empty Trash"
          busy={isDeleting}
          busyLabel="Emptying…"
        />

        <ConfirmDialog
          open={Boolean(goalToDeletePermanently)}
          onCancel={() => setGoalToDeletePermanently(null)}
          onConfirm={() => goalToDeletePermanently && handleHardDelete(goalToDeletePermanently)}
          title="Delete permanently?"
          description={
            <>
              &ldquo;<span className="break-words">{goalToDeletePermanently?.title}</span>&rdquo;
              will be gone for good. This can&apos;t be undone.
            </>
          }
          confirmLabel="Delete permanently"
          busy={isDeleting}
          busyLabel="Deleting…"
        />
      </div>
    </div>
  )
}
