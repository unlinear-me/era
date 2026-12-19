import type React from 'react'
import { type Task } from '@shared/types/task'
import { GROUP_THEMES, type GroupColorId } from '../../lib/groupTheme'
import { cn } from '../../lib/utils'
import { useDialogA11y } from '../../lib/useDialogA11y'
import { COLUMNS } from './types'
import { ConfirmDialog } from '../ui/dialog'

export interface GoalsModalsProps {
  // Edit Group Modal
  editGroupModal: {
    groupTag: string
    newTag: string
    color: GroupColorId
    taskCount: number
    isUntagged?: boolean
    isNewGroup?: boolean
    renameOnly?: boolean
    confirmMerge?: string
  } | null
  setEditGroupModal: React.Dispatch<React.SetStateAction<GoalsModalsProps['editGroupModal']>>
  onSaveEditGroup: () => Promise<void>
  onDeleteGroupWithTasks: (groupTag: string, isUntagged: boolean) => Promise<void>

  // Bulk Delete Modal
  bulkDeleteModalOpen: boolean
  setBulkDeleteModalOpen: (open: boolean) => void
  selectedCount: number
  onBulkDelete: () => Promise<void>

  // Shared
  dailyGoals: Task[]
  onMoveWholeGroup: (goals: Task[], status: Task['status']) => Promise<void>
}

export function GoalsModals({
  editGroupModal,
  setEditGroupModal,
  onSaveEditGroup,
  onDeleteGroupWithTasks,
  bulkDeleteModalOpen,
  setBulkDeleteModalOpen,
  selectedCount,
  onBulkDelete,
  dailyGoals,
  onMoveWholeGroup
}: GoalsModalsProps): React.ReactElement | null {
  const editDialogRef = useDialogA11y<HTMLDivElement>({
    isOpen: Boolean(editGroupModal),
    onClose: () => setEditGroupModal(null),
    closeOnEscape: true
  })

  return (
    <>
      {/* --- INLINE MODAL: Edit Group (Rename, Color Theme, Bulk Move, Delete) --- */}
      {editGroupModal && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 animate-in fade-in duration-100"
          onClick={() => setEditGroupModal(null)}
        >
          <div
            ref={editDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={
              editGroupModal.isNewGroup
                ? 'Create New Group'
                : editGroupModal.isUntagged
                  ? 'Name Untagged Group'
                  : editGroupModal.renameOnly
                    ? 'Change Group Name'
                    : 'Edit Group'
            }
            tabIndex={-1}
            className="w-[340px] rounded-xl border border-border/80 bg-popover p-5 shadow-apple-popover text-[13px] space-y-4 focus-visible:outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-1 border-b border-border/50">
              <div className="font-semibold text-foreground text-[15px]">
                {editGroupModal.isNewGroup
                  ? 'Create New Group'
                  : editGroupModal.isUntagged
                    ? 'Name Untagged Group'
                    : editGroupModal.renameOnly
                      ? 'Change Group Name'
                      : 'Edit Group'}
              </div>
              {!editGroupModal.isNewGroup && (
                <span className="text-[12px] text-muted-foreground">
                  {editGroupModal.taskCount} {editGroupModal.taskCount === 1 ? 'task' : 'tasks'}
                </span>
              )}
            </div>

            {/* Group Name input */}
            <div className="space-y-1.5">
              <label className="text-[12px] font-medium text-muted-foreground">
                {editGroupModal.isNewGroup
                  ? 'Group Name'
                  : editGroupModal.isUntagged
                    ? 'Assign Group Name'
                    : 'Group Name'}
              </label>
              <input
                type="text"
                value={editGroupModal.newTag}
                onChange={(e) =>
                  setEditGroupModal((prev) => (prev ? { ...prev, newTag: e.target.value } : null))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSaveEditGroup()
                  if (e.key === 'Escape') setEditGroupModal(null)
                }}
                autoFocus
                placeholder={
                  editGroupModal.isUntagged
                    ? 'e.g. General, Inbox, Tasks...'
                    : 'e.g. Work, Health, Personal...'
                }
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-[13px] text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {editGroupModal.confirmMerge &&
                editGroupModal.confirmMerge === editGroupModal.newTag.trim() && (
                  <p role="alert" className="text-[12px] text-apple-red">
                    “{editGroupModal.confirmMerge}” already exists. Its tasks and these will be one
                    group, which cannot be undone.
                  </p>
                )}
              {editGroupModal.isUntagged && (
                <p className="text-[12px] text-muted-foreground">
                  Assigns this name and color to all {editGroupModal.taskCount} tasks currently in
                  Untagged.
                </p>
              )}
            </div>

            {/* Color Theme Selector */}
            {!editGroupModal.renameOnly && (
              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-muted-foreground">
                  Color Theme
                </label>
                <div className="grid grid-cols-8 gap-1.5">
                  {GROUP_THEMES.map((theme) => {
                    const isSelected = editGroupModal.color === theme.id

                    return (
                      <button
                        key={theme.id}
                        type="button"
                        aria-label={theme.name}
                        onClick={() =>
                          setEditGroupModal((prev) => (prev ? { ...prev, color: theme.id } : null))
                        }
                        className={cn(
                          'relative h-7 rounded-lg flex items-center justify-center border transition-all cursor-pointer',
                          theme.headerBg,
                          theme.headerBorder,
                          isSelected
                            ? 'ring-2 ring-primary scale-105 shadow-xs font-semibold'
                            : 'opacity-80 hover:opacity-100 hover:scale-105'
                        )}
                      >
                        <span className={cn('h-3.5 w-3.5 rounded-full', theme.dotClass)} />
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Move All Tasks Status in this Group */}
            {!editGroupModal.isNewGroup && !editGroupModal.renameOnly && (
              <div className="space-y-1.5 pt-1">
                <label className="text-[12px] font-medium text-muted-foreground">
                  Move all tasks to
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {COLUMNS.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={async () => {
                        const matching = dailyGoals.filter((g) => {
                          if (editGroupModal.isUntagged) return !g.groupTag?.trim()
                          return (
                            g.groupTag &&
                            g.groupTag.trim().toLowerCase() ===
                              editGroupModal.groupTag.toLowerCase()
                          )
                        })
                        await onMoveWholeGroup(matching, col.status)
                        setEditGroupModal(null)
                      }}
                      className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border border-border/80 bg-surface hover:bg-secondary text-[12px] font-medium text-foreground transition-all"
                    >
                      <span className={cn('h-1.5 w-1.5 rounded-full', col.accent)} />
                      <span>{col.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Footer Buttons */}
            <div className="flex items-center justify-between pt-2 border-t border-border/50">
              {!editGroupModal.isNewGroup && !editGroupModal.renameOnly ? (
                <button
                  type="button"
                  onClick={async () => {
                    const gTag = editGroupModal.groupTag
                    const isUntagged = Boolean(editGroupModal.isUntagged)
                    setEditGroupModal(null)
                    await onDeleteGroupWithTasks(gTag, isUntagged)
                  }}
                  className="text-[12px] text-apple-red hover:underline flex items-center gap-1"
                >
                  <span>Delete group</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditGroupModal(null)}
                  className="px-3 py-1.5 rounded-lg border border-border text-[12px] text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onSaveEditGroup}
                  disabled={!editGroupModal.newTag.trim()}
                  className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground font-semibold text-[12px] disabled:opacity-50 shadow-xs"
                >
                  {editGroupModal.isNewGroup
                    ? 'Create'
                    : editGroupModal.confirmMerge &&
                        editGroupModal.confirmMerge === editGroupModal.newTag.trim()
                      ? 'Merge'
                      : editGroupModal.isUntagged
                        ? 'Apply'
                        : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={bulkDeleteModalOpen}
        onCancel={() => setBulkDeleteModalOpen(false)}
        onConfirm={onBulkDelete}
        title={`Delete ${selectedCount} ${selectedCount === 1 ? 'task' : 'tasks'}?`}
        description={`${selectedCount === 1 ? 'It moves' : 'They move'} to Trash. You can restore ${selectedCount === 1 ? 'it' : 'them'} from there.`}
        confirmLabel={`Delete ${selectedCount} ${selectedCount === 1 ? 'task' : 'tasks'}`}
      />
    </>
  )
}
