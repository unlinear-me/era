import { lazy } from 'react'
import { type Task } from '@shared/types/task'
import { type GroupColorId } from '../../lib/groupTheme'
import { LazyModal } from '../LazyModal'
import { GoalsColorPicker } from './GoalsColorPicker'
import { GoalsGroupMenu } from './GoalsGroupMenu'
import { GoalsContextMenu } from './GoalsContextMenu'
import { GoalsBulkActionsBar } from './GoalsBulkActionsBar'
import { GoalsModals, type GoalsModalsProps } from './GoalsModals'
import type { ColumnId } from './types'

const ShortcutGuideModal = lazy(() =>
  import('../ShortcutGuideModal').then((m) => ({ default: m.ShortcutGuideModal }))
)
const TrashArchiveModal = lazy(() =>
  import('./TrashArchiveModal').then((m) => ({ default: m.TrashArchiveModal }))
)

export interface GoalsPanelOverlaysProps {
  isMac: boolean
  dailyGoals: Task[]
  existingGroups: { tag: string; color: string }[]
  visibleCount: number
  selectedGoalIds: Set<string>
  selectedCount: number
  activeGroupColorPicker: { groupTag: string; x: number; y: number } | null
  setActiveGroupColorPicker: (picker: { groupTag: string; x: number; y: number } | null) => void
  updateGroupColorTheme: (groupTag: string, colorId: GroupColorId) => Promise<void>
  activeGroupMenu: {
    groupTag: string
    sourceCol: ColumnId
    goals: Task[]
    isUntagged?: boolean
    x: number
    y: number
  } | null
  setActiveGroupMenu: React.Dispatch<
    React.SetStateAction<GoalsPanelOverlaysProps['activeGroupMenu']>
  >
  onEditGroupFromMenu: (
    groupTag: string,
    isUntagged: boolean,
    count: number,
    color: GroupColorId
  ) => void
  moveWholeGroup: (goals: Task[], status: Task['status']) => Promise<void>
  handleDissolveGroup: (groupTag: string) => void
  handleDeleteGroupWithTasks: (groupTag: string, isUntagged: boolean) => Promise<void>
  contextMenu: { goal: Task; x: number; y: number } | null
  setContextMenu: (menu: { goal: Task; x: number; y: number } | null) => void
  handleSelectAllVisible: () => void
  handleClearSelection: () => void
  handleBulkMoveStatus: (status: ColumnId) => Promise<number>
  handleBulkReschedule: (deadline?: string) => Promise<void>
  handleBulkAssignGroup: (groupTag?: string, groupColor?: string) => Promise<void>
  handleBulkDelete: () => Promise<void>
  toggleSelectGoal: (goalId: string, isShift: boolean, isSpace: boolean) => void
  startEdit: (goal: Task) => void
  moveGoal: (goal: Task, newStatus: Task['status']) => Promise<void>
  deleteGoal: (goal: Task) => Promise<void>
  handleAssignTaskGroup: (goal: Task, groupTag?: string, groupColor?: string) => Promise<void>
  handleCarryToToday: (goal: Task) => Promise<void>
  handleRescheduleGoal: (goal: Task, deadline?: string) => Promise<void>
  editGroupModal: GoalsModalsProps['editGroupModal']
  setEditGroupModal: GoalsModalsProps['setEditGroupModal']
  handleSaveEditGroup: () => Promise<void>
  bulkDeleteModalOpen: boolean
  setBulkDeleteModalOpen: (open: boolean) => void
  showShortcutsHelp: boolean
  setShowShortcutsHelp: (open: boolean) => void
  onOpenCustomizeShortcuts?: () => void
  showTrashModal: boolean
  setShowTrashModal: (open: boolean) => void
  onGoalRestored?: (goal: Task) => void | Promise<void>
}

export function GoalsPanelOverlays(p: GoalsPanelOverlaysProps): React.JSX.Element {
  return (
    <>
      <GoalsColorPicker
        picker={p.activeGroupColorPicker}
        onSelectColor={p.updateGroupColorTheme}
        onClose={() => p.setActiveGroupColorPicker(null)}
      />
      <GoalsGroupMenu
        menu={p.activeGroupMenu}
        onClose={() => p.setActiveGroupMenu(null)}
        onEditGroup={p.onEditGroupFromMenu}
        onChangeColor={(groupTag, x, y) => {
          p.setActiveGroupColorPicker({ groupTag, x, y })
          p.setActiveGroupMenu(null)
        }}
        onMoveAll={async (goals, status) => {
          await p.moveWholeGroup(goals, status)
          p.setActiveGroupMenu(null)
        }}
        onDissolve={(groupTag) => {
          p.handleDissolveGroup(groupTag)
          p.setActiveGroupMenu(null)
        }}
        onDelete={async (groupTag, isUntagged) => {
          p.setActiveGroupMenu(null)
          await p.handleDeleteGroupWithTasks(groupTag, isUntagged)
        }}
      />
      <GoalsContextMenu
        contextMenu={p.contextMenu}
        setContextMenu={p.setContextMenu}
        selectedGoalIds={p.selectedGoalIds}
        onBulkMoveStatus={p.handleBulkMoveStatus}
        onBulkReschedule={p.handleBulkReschedule}
        onBulkAssignGroup={p.handleBulkAssignGroup}
        onBulkDelete={() => p.setBulkDeleteModalOpen(true)}
        onClearSelection={p.handleClearSelection}
        onToggleSelect={p.toggleSelectGoal}
        onStartEdit={p.startEdit}
        onMoveGoal={p.moveGoal}
        onDeleteGoal={p.deleteGoal}
        onAssignTaskGroup={p.handleAssignTaskGroup}
        onCarryToToday={p.handleCarryToToday}
        onRescheduleGoal={p.handleRescheduleGoal}
        existingGroups={p.existingGroups}
      />
      <GoalsBulkActionsBar
        selectedGoalIds={p.selectedGoalIds}
        totalVisibleCount={p.visibleCount}
        onSelectAll={p.handleSelectAllVisible}
        onClearSelection={p.handleClearSelection}
        onBulkMoveStatus={p.handleBulkMoveStatus}
        onBulkReschedule={p.handleBulkReschedule}
        onBulkAssignGroup={p.handleBulkAssignGroup}
        onBulkDelete={() => p.setBulkDeleteModalOpen(true)}
        existingGroups={p.existingGroups}
      />
      <GoalsModals
        editGroupModal={p.editGroupModal}
        setEditGroupModal={p.setEditGroupModal}
        onSaveEditGroup={p.handleSaveEditGroup}
        onDeleteGroupWithTasks={p.handleDeleteGroupWithTasks}
        bulkDeleteModalOpen={p.bulkDeleteModalOpen}
        setBulkDeleteModalOpen={p.setBulkDeleteModalOpen}
        selectedCount={p.selectedCount}
        onBulkDelete={p.handleBulkDelete}
        dailyGoals={p.dailyGoals}
        onMoveWholeGroup={p.moveWholeGroup}
      />
      <LazyModal isOpen={p.showShortcutsHelp}>
        <ShortcutGuideModal
          isOpen={p.showShortcutsHelp}
          onClose={() => p.setShowShortcutsHelp(false)}
          isMac={p.isMac}
          defaultCategory="planner"
          onOpenCustomize={p.onOpenCustomizeShortcuts}
        />
      </LazyModal>
      <LazyModal isOpen={p.showTrashModal}>
        <TrashArchiveModal
          isOpen={p.showTrashModal}
          onClose={() => p.setShowTrashModal(false)}
          onGoalRestored={p.onGoalRestored}
        />
      </LazyModal>
    </>
  )
}
