import { useLayoutEffect, useRef, useState } from 'react'
import type React from 'react'
import { type Task } from '@shared/types/task'
import { isDeadlineOverdue } from '../../lib/utils'
import { type ColumnId } from './types'
import { RescheduleSubmenu } from './contextMenu/RescheduleSubmenu'
import { GroupAssignSubmenu } from './contextMenu/GroupAssignSubmenu'
import { HorizonLinkSubmenu } from '@/features/horizon-goals/components/HorizonLinkSubmenu'

export interface GoalsContextMenuProps {
  contextMenu: { goal: Task; x: number; y: number } | null
  setContextMenu: (menu: GoalsContextMenuProps['contextMenu']) => void
  selectedGoalIds: Set<string>

  // Bulk operations
  onBulkMoveStatus: (status: ColumnId) => Promise<unknown>
  onBulkReschedule: (deadline?: string) => Promise<void>
  onBulkAssignGroup: (tag?: string, color?: string) => Promise<void>
  onBulkDelete: () => void
  onClearSelection: () => void

  // Single card operations
  onToggleSelect: (goalId: string, isShift: boolean, isToggle: boolean) => void
  onStartEdit: (goal: Task) => void
  onMoveGoal: (goal: Task, status: Task['status']) => Promise<void>
  onDeleteGoal: (goal: Task) => Promise<void>
  onAssignTaskGroup: (goal: Task, tag?: string, color?: string) => Promise<void>
  onCarryToToday?: (goal: Task) => Promise<void>
  onRescheduleGoal?: (goal: Task, deadline?: string) => Promise<void>

  // Group data
  existingGroups: { tag: string; color: string }[]
}

export function GoalsContextMenu({
  contextMenu,
  setContextMenu,
  selectedGoalIds,
  onBulkMoveStatus,
  onBulkReschedule,
  onBulkAssignGroup,
  onBulkDelete,
  onClearSelection,
  onToggleSelect,
  onStartEdit,
  onMoveGoal,
  onDeleteGoal,
  onAssignTaskGroup,
  onCarryToToday,
  onRescheduleGoal,
  existingGroups
}: GoalsContextMenuProps): React.ReactElement | null {
  const [showGroupAssignMenu, setShowGroupAssignMenu] = useState(false)
  const [showRescheduleMenu, setShowRescheduleMenu] = useState(false)
  const [showHorizonMenu, setShowHorizonMenu] = useState(false)

  const menuRef = useRef<HTMLDivElement>(null)
  const [adjustedPos, setAdjustedPos] = useState<{ x: number; y: number } | null>(null)
  const [prevContextMenu, setPrevContextMenu] = useState(contextMenu)

  if (contextMenu !== prevContextMenu) {
    setPrevContextMenu(contextMenu)
    if (!contextMenu) {
      setAdjustedPos(null)
      setShowRescheduleMenu(false)
      setShowGroupAssignMenu(false)
      setShowHorizonMenu(false)
    }
  }

  useLayoutEffect(() => {
    if (!contextMenu) return
    const el = menuRef.current
    if (el) {
      const rect = el.getBoundingClientRect()
      let x = contextMenu.x
      let y = contextMenu.y
      const margin = 8
      if (rect.bottom > window.innerHeight - margin) {
        y = Math.max(margin, window.innerHeight - rect.height - margin)
      }
      if (rect.right > window.innerWidth - margin) {
        x = Math.max(margin, window.innerWidth - rect.width - margin)
      }
      setAdjustedPos(x !== contextMenu.x || y !== contextMenu.y ? { x, y } : null)
    }
  }, [contextMenu, showGroupAssignMenu, showRescheduleMenu, showHorizonMenu])

  if (!contextMenu) return null

  const { goal } = contextMenu
  const isBulk = selectedGoalIds.size > 1 && selectedGoalIds.has(goal.id)
  const isCardOverdue = isDeadlineOverdue(goal.deadline, goal.status === 'done')

  const reschedule = (deadline?: string): void => {
    if (isBulk) void onBulkReschedule(deadline)
    else void onRescheduleGoal?.(goal, deadline)
    setContextMenu(null)
  }

  const assignGroup = (tag?: string, color?: string): void => {
    if (isBulk) void onBulkAssignGroup(tag, color)
    else void onAssignTaskGroup(goal, tag, color)
    setContextMenu(null)
  }

  const rescheduleItem = (
    <RescheduleSubmenu
      isOpen={showRescheduleMenu}
      isBulk={isBulk}
      selectedCount={selectedGoalIds.size}
      hasDeadline={Boolean(goal.deadline)}
      onToggle={() => {
        setShowRescheduleMenu((v) => !v)
        setShowGroupAssignMenu(false)
        setShowHorizonMenu(false)
      }}
      onReschedule={reschedule}
    />
  )

  const groupItem = (
    <GroupAssignSubmenu
      isOpen={showGroupAssignMenu}
      isBulk={isBulk}
      selectedCount={selectedGoalIds.size}
      currentGroupTag={goal.groupTag}
      existingGroups={existingGroups}
      onToggle={() => {
        setShowGroupAssignMenu((v) => !v)
        setShowRescheduleMenu(false)
        setShowHorizonMenu(false)
      }}
      onAssignGroup={assignGroup}
    />
  )

  const trashIcon = (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  )

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Task Actions"
      data-portal="true"
      style={{ left: adjustedPos?.x ?? contextMenu.x, top: adjustedPos?.y ?? contextMenu.y }}
      className="fixed z-9999 min-w-[220px] max-w-[260px] max-h-[calc(100vh-16px)] overflow-y-auto custom-scrollbar rounded-xl border border-border/80 bg-popover p-1.5 shadow-apple-popover animate-in fade-in zoom-in-95 duration-100 select-none text-[13px] apple-popover"
      onClick={(e) => e.stopPropagation()}
    >
      {isBulk ? (
        <>
          <div className="px-2.5 py-1 text-[12px] font-semibold text-muted-foreground border-b border-border/40 mb-1 flex items-center justify-between">
            <span>{selectedGoalIds.size} tasks selected</span>
            <button
              type="button"
              onClick={() => {
                onClearSelection()
                setContextMenu(null)
              }}
              className="text-[12px] text-muted-foreground hover:text-foreground"
            >
              Deselect (Esc)
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void onBulkMoveStatus('planned')
              setContextMenu(null)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
          >
            <div className="h-2 w-2 rounded-full bg-muted-foreground/60 shrink-0" />
            <span>Move {selectedGoalIds.size} to Planned</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void onBulkMoveStatus('in_progress')
              setContextMenu(null)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
          >
            <div className="h-2 w-2 rounded-full bg-apple-green shrink-0" />
            <span>Move {selectedGoalIds.size} to In Progress</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void onBulkMoveStatus('done')
              setContextMenu(null)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
          >
            <div className="h-2 w-2 rounded-full bg-foreground shrink-0" />
            <span>Move {selectedGoalIds.size} to Completed</span>
          </button>

          <div className="my-1 border-t border-border/50" />

          {rescheduleItem}
          {groupItem}
          <HorizonLinkSubmenu
            isOpen={showHorizonMenu}
            selectedId={goal.horizonGoalId}
            onToggle={() => {
              setShowHorizonMenu((v) => !v)
              setShowRescheduleMenu(false)
              setShowGroupAssignMenu(false)
            }}
            onSelect={(horizonGoalId) => {
              void window.api.horizonGoals.linkTask(goal.id, horizonGoalId)
              setContextMenu(null)
            }}
          />

          <div className="my-1 border-t border-border/50" />

          <button
            type="button"
            onClick={() => {
              onBulkDelete()
              setContextMenu(null)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-apple-red hover:bg-apple-red/10 transition-colors"
          >
            {trashIcon}
            <span className="font-medium">Delete {selectedGoalIds.size} tasks</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => {
              onToggleSelect(goal.id, false, true)
              setContextMenu(null)
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
          >
            <div className="flex items-center gap-2">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>{selectedGoalIds.has(goal.id) ? 'Deselect task' : 'Select task'}</span>
            </div>
            <span className="text-[12px] text-muted-foreground">Shift/Cmd</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onStartEdit(goal)
              setContextMenu(null)
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
          >
            <div className="flex items-center gap-2">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
              <span className="font-medium">Edit task</span>
            </div>
            <span className="text-[12px] text-muted-foreground">Double-click</span>
          </button>

          {isCardOverdue && onCarryToToday && (
            <button
              type="button"
              onClick={() => {
                void onCarryToToday(goal)
                setContextMenu(null)
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-apple-red hover:bg-apple-red/10 transition-colors font-medium"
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
                <polyline points="9 18 15 12 9 6" />
              </svg>
              <span>Carry to today</span>
            </button>
          )}

          {rescheduleItem}
          {groupItem}
          <HorizonLinkSubmenu
            isOpen={showHorizonMenu}
            selectedId={goal.horizonGoalId}
            onToggle={() => {
              setShowHorizonMenu((v) => !v)
              setShowRescheduleMenu(false)
              setShowGroupAssignMenu(false)
            }}
            onSelect={(horizonGoalId) => {
              void window.api.horizonGoals.linkTask(goal.id, horizonGoalId)
              setContextMenu(null)
            }}
          />

          <div className="my-1 border-t border-border/50" />

          {goal.status !== 'planned' && (
            <button
              type="button"
              onClick={() => {
                void onMoveGoal(goal, 'planned')
                setContextMenu(null)
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
            >
              <div className="h-2 w-2 rounded-full bg-muted-foreground/60" />
              <span>Move to Planned</span>
            </button>
          )}

          {goal.status !== 'in_progress' && (
            <button
              type="button"
              onClick={() => {
                void onMoveGoal(goal, 'in_progress')
                setContextMenu(null)
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
            >
              <div className="h-2 w-2 rounded-full bg-apple-green" />
              <span>Move to In progress</span>
            </button>
          )}

          {goal.status !== 'done' && (
            <button
              type="button"
              onClick={() => {
                void onMoveGoal(goal, 'done')
                setContextMenu(null)
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-foreground hover:bg-secondary transition-colors"
            >
              <div className="h-2 w-2 rounded-full bg-foreground" />
              <span>Mark as Completed</span>
            </button>
          )}

          <div className="my-1 border-t border-border/50" />

          <button
            type="button"
            onClick={() => {
              void onDeleteGoal(goal)
              setContextMenu(null)
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-apple-red hover:bg-apple-red/10 transition-colors"
          >
            {trashIcon}
            <span className="font-medium">Delete task</span>
          </button>
        </>
      )}
    </div>
  )
}
