import { useCallback, useLayoutEffect, useMemo, useRef, useState, memo } from 'react'
import { type Task } from '@shared/types/task'
import { useToast } from '../lib/useToast'
import { type GroupColorId } from '../lib/groupTheme'
import type { GoalsPanelProps } from './goals/types'
import { GoalsToolbar } from './goals/GoalsToolbar'
import { GoalsPanelOverlays } from './goals/GoalsPanelOverlays'
import { useGoalsOrganize } from './goals/hooks/useGoalsOrganize'
import { useGoalsGroupManagement } from './goals/hooks/useGoalsGroupManagement'
import { useGoalsBulkActions } from './goals/hooks/useGoalsBulkActions'
import { useGoalsCrudHandlers } from './goals/hooks/useGoalsCrudHandlers'
import { useGoalsBulkOperations } from './goals/hooks/useGoalsBulkOperations'
import {
  buildEditGroupModalState,
  computeVisibleGoalsInOrder,
  useAmbiguityInterceptor,
  useGoalsPanelEffects
} from './goals/hooks/useGoalsPanelEffects'
import { useGoalsKeyboardNavigation } from './goals/hooks/useGoalsKeyboardNavigation'
import { useGoalsDragDrop } from './goals/hooks/useGoalsDragDrop'
import { GoalsDragGhost } from './goals/GoalsDragGhost'
import { GoalsKanbanView } from './goals/GoalsKanbanView'
import { GoalsContextProvider } from './goals/GoalsContext'

function GoalsPanelComponent({
  dailyGoals,
  onAddDailyGoal,
  onUpdateDailyGoal,
  onUpdateDailyGoals,
  onDeleteDailyGoal,
  onDeleteDailyGoals,
  onGoalRestored,
  onCarryDailyGoal,
  triggerAdd,
  onResetTriggerAdd,
  isActive = true,
  onOpenShortcuts,
  onOpenCustomizeShortcuts,
  onOpenAmbiguityGate
}: GoalsPanelProps): React.JSX.Element {
  const toast = useToast()
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<{ goal: Task; x: number; y: number } | null>(null)
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false)
  const [showTrashModal, setShowTrashModal] = useState(false)
  const [keyboardAnnouncement, setKeyboardAnnouncement] = useState<string | null>(null)
  const selectedGroupFilterRef = useRef('all')

  const {
    updateMultipleGoals,
    deleteMultipleGoals,
    moveGoal,
    handleSaveEdit,
    handleCarryToToday,
    handleRescheduleGoal,
    deleteGoal
  } = useGoalsCrudHandlers({
    dailyGoals,
    onUpdateDailyGoal,
    onUpdateDailyGoals,
    onDeleteDailyGoal,
    onDeleteDailyGoals,
    onCarryDailyGoal,
    onOpenAmbiguityGate,
    setEditingId,
    toast
  })

  const {
    groupRegistryVersion,
    setGroupRegistryVersion,
    customCreatedGroups,
    activeGroupColorPicker,
    setActiveGroupColorPicker,
    activeGroupMenu,
    setActiveGroupMenu,
    editGroupModal,
    setEditGroupModal,
    inlineEditingGroup,
    setInlineEditingGroup,
    updateGroupColorTheme,
    moveWholeGroup,
    handleSaveEditGroup,
    handleInlineRenameConfirm,
    handleDissolveGroup,
    handleDeleteGroupWithTasks,
    handleAssignTaskGroup
  } = useGoalsGroupManagement({
    dailyGoals,
    getSelectedGroupFilter: () => selectedGroupFilterRef.current,
    onFilterChange: (filter) => setSelectedGroupFilter(filter),
    updateMultipleGoals,
    deleteMultipleGoals,
    onUpdateDailyGoal,
    setContextMenu,
    toast
  })

  const {
    selectedGroupFilter,
    setSelectedGroupFilter,
    sortOption,
    setSortOption,
    groupByTag,
    setGroupByTag,
    collapsedGroups,
    setCollapsedGroups,
    collapsedCols,
    updateCollapsedCols,
    toggleCollapse,
    toggleFocusMode,
    existingGroups,
    groupCounts,
    processedGoalsByColumn
  } = useGoalsOrganize(dailyGoals, customCreatedGroups, groupRegistryVersion)

  useLayoutEffect(() => {
    selectedGroupFilterRef.current = selectedGroupFilter
  }, [selectedGroupFilter])

  const visibleGoalsInOrder = useMemo(
    () => computeVisibleGoalsInOrder(processedGoalsByColumn, groupByTag, collapsedCols),
    [processedGoalsByColumn, groupByTag, collapsedCols]
  )

  const {
    selectedGoalIds,
    setSelectedGoalIds,
    setLastSelectedGoalId,
    toggleSelectGoal,
    selectSingle,
    selectAll,
    clearSelection,
    selectedGoals
  } = useGoalsBulkActions(visibleGoalsInOrder)

  const {
    handleSelectAllVisible,
    handleClearSelection,
    handleBulkMoveStatus,
    handleBulkReschedule,
    handleBulkAssignGroup,
    handleBulkDelete
  } = useGoalsBulkOperations({
    dailyGoals,
    selectedGoalIds,
    selectedGoals,
    visibleGoalsInOrder,
    updateMultipleGoals,
    deleteMultipleGoals,
    selectAll,
    clearSelection,
    setBulkDeleteModalOpen,
    setGroupRegistryVersion,
    onOpenAmbiguityGate
  })

  const isMac = useMemo(
    () => typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/i.test(navigator.userAgent),
    []
  )
  const shortcutLabel = isMac ? '⌘N' : 'Ctrl+N'

  const openAddForm = useCallback((): void => {
    updateCollapsedCols((prev) => (prev.planned ? { ...prev, planned: false } : prev))
    setShowAddForm(true)
  }, [updateCollapsedCols])

  useGoalsPanelEffects({
    isActive,
    dailyGoals,
    customCreatedGroups,
    triggerAdd,
    openAddForm,
    onResetTriggerAdd,
    setContextMenu,
    setActiveGroupColorPicker,
    setActiveGroupMenu,
    toast
  })

  const startEdit = useCallback((goal: Task): void => setEditingId(goal.id), [])
  const cancelEdit = useCallback((): void => setEditingId(null), [])

  const interceptAmbiguity = useAmbiguityInterceptor(onOpenAmbiguityGate)

  const {
    drag,
    hoverColumn,
    hoverTarget,
    hoverGroupTarget,
    registerColumn,
    isValidTarget,
    isHovering,
    onPointerDownCard,
    onPointerDownGroup,
    longPressTriggeredRef,
    didDragOccurRef,
    announcement
  } = useGoalsDragDrop({
    dailyGoals,
    processedGoalsByColumn,
    groupByTag,
    selectedGoalIds,
    setSelectedGoalIds,
    toggleSelectGoal,
    updateMultipleGoals,
    moveWholeGroup,
    setSortOption,
    interceptAmbiguity
  })

  const shouldIgnoreCardClick = useCallback(
    () => Boolean(longPressTriggeredRef.current || didDragOccurRef.current),
    [longPressTriggeredRef, didDragOccurRef]
  )

  const onCloseOverlays = useCallback((): boolean => {
    const hadOpenOverlay = Boolean(
      contextMenu ||
      activeGroupColorPicker ||
      activeGroupMenu ||
      editGroupModal ||
      inlineEditingGroup ||
      bulkDeleteModalOpen
    )
    setContextMenu(null)
    setActiveGroupColorPicker(null)
    setActiveGroupMenu(null)
    setEditGroupModal(null)
    setInlineEditingGroup(null)
    setBulkDeleteModalOpen(false)
    return hadOpenOverlay
  }, [
    contextMenu,
    activeGroupColorPicker,
    activeGroupMenu,
    editGroupModal,
    inlineEditingGroup,
    bulkDeleteModalOpen,
    setActiveGroupColorPicker,
    setActiveGroupMenu,
    setEditGroupModal,
    setInlineEditingGroup
  ])

  const { activeGoalId, setActiveGoalId, showShortcutsHelp, setShowShortcutsHelp } =
    useGoalsKeyboardNavigation({
      isActive,
      isDragging: Boolean(drag?.active),
      hasOpenModal: Boolean(editGroupModal || bulkDeleteModalOpen || showTrashModal),
      onCloseOverlays,
      visibleGoals: visibleGoalsInOrder,
      dailyGoals,
      selectedGoalIds,
      setSelectedGoalIds,
      setLastSelectedGoalId,
      editingId,
      setEditingId,
      showAddForm,
      setShowAddForm,
      toggleFocusMode,
      toggleCollapse,
      toggleSelectGoal,
      startEdit,
      deleteGoal,
      moveGoal,
      onReorderGoal: (goals) => {
        setSortOption('manual')
        return updateMultipleGoals(goals)
      },
      handleBulkMoveStatus,
      setBulkDeleteModalOpen,
      onAnnounce: setKeyboardAnnouncement,
      onOpenShortcuts
    })

  const handleOpenShortcuts = useCallback(
    () => (onOpenShortcuts ? onOpenShortcuts() : setShowShortcutsHelp(true)),
    [onOpenShortcuts, setShowShortcutsHelp]
  )
  const toggleCollapseGroup = (key: string): void =>
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  const handleOpenEditGroupFromMenu = (
    tag: string,
    untagged: boolean,
    _c: number,
    color: GroupColorId
  ): void => {
    setEditGroupModal(buildEditGroupModalState(dailyGoals, tag, untagged, color))
    setActiveGroupMenu(null)
  }

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <GoalsToolbar
        selectedGroupFilter={selectedGroupFilter}
        setSelectedGroupFilter={setSelectedGroupFilter}
        existingGroups={existingGroups}
        groupCounts={groupCounts}
        groupByTag={groupByTag}
        setGroupByTag={setGroupByTag}
        sortOption={sortOption}
        setSortOption={setSortOption}
        dailyGoals={dailyGoals}
        onOpenGroupMenu={setActiveGroupMenu}
        onOpenEditGroupModal={(modal) => setEditGroupModal(modal)}
        onOpenShortcuts={handleOpenShortcuts}
        onOpenTrash={() => setShowTrashModal(true)}
      />
      <GoalsDragGhost
        drag={drag}
        hoverColumn={hoverColumn}
        hoverTarget={hoverTarget}
        hoverGroupTarget={hoverGroupTarget}
      />
      <GoalsContextProvider
        value={{
          dailyGoals,
          selectedGoalIds,
          activeGoalId,
          editingId,
          groupByTag,
          existingGroups,
          drag,
          hoverColumn,
          hoverTarget,
          hoverGroupTarget,
          onPointerDownCard,
          onPointerDownGroup,
          setActiveGoalId,
          toggleSelectGoal,
          selectSingle,
          startEdit,
          handleSaveEdit,
          cancelEdit,
          setContextMenu,
          moveGoal,
          onCarryToToday: handleCarryToToday,
          onRescheduleGoal: handleRescheduleGoal,
          shouldIgnoreCardClick
        }}
      >
        <GoalsKanbanView
          processedGoalsByColumn={processedGoalsByColumn}
          collapsedCols={collapsedCols}
          toggleCollapse={toggleCollapse}
          openAddForm={openAddForm}
          showAddForm={showAddForm}
          setShowAddForm={setShowAddForm}
          onAddDailyGoal={onAddDailyGoal}
          triggerAdd={triggerAdd}
          shortcutLabel={shortcutLabel}
          isMac={isMac}
          registerColumn={registerColumn}
          isValidTarget={isValidTarget}
          isHovering={isHovering}
          collapsedGroups={collapsedGroups}
          toggleCollapseGroup={toggleCollapseGroup}
          inlineEditingGroup={inlineEditingGroup}
          setInlineEditingGroup={setInlineEditingGroup}
          handleInlineRenameConfirm={handleInlineRenameConfirm}
          announcement={announcement || keyboardAnnouncement}
          setActiveGroupColorPicker={setActiveGroupColorPicker}
          setActiveGroupMenu={setActiveGroupMenu}
          setEditGroupModal={setEditGroupModal}
        />
      </GoalsContextProvider>
      <GoalsPanelOverlays
        isMac={isMac}
        dailyGoals={dailyGoals}
        existingGroups={existingGroups}
        visibleCount={visibleGoalsInOrder.length}
        selectedGoalIds={selectedGoalIds}
        selectedCount={selectedGoals.length}
        activeGroupColorPicker={activeGroupColorPicker}
        setActiveGroupColorPicker={setActiveGroupColorPicker}
        updateGroupColorTheme={updateGroupColorTheme}
        activeGroupMenu={activeGroupMenu}
        setActiveGroupMenu={setActiveGroupMenu}
        onEditGroupFromMenu={handleOpenEditGroupFromMenu}
        moveWholeGroup={moveWholeGroup}
        handleDissolveGroup={handleDissolveGroup}
        handleDeleteGroupWithTasks={handleDeleteGroupWithTasks}
        contextMenu={contextMenu}
        setContextMenu={setContextMenu}
        handleSelectAllVisible={handleSelectAllVisible}
        handleClearSelection={handleClearSelection}
        handleBulkMoveStatus={handleBulkMoveStatus}
        handleBulkReschedule={handleBulkReschedule}
        handleBulkAssignGroup={handleBulkAssignGroup}
        handleBulkDelete={handleBulkDelete}
        toggleSelectGoal={toggleSelectGoal}
        startEdit={startEdit}
        moveGoal={moveGoal}
        deleteGoal={deleteGoal}
        handleAssignTaskGroup={handleAssignTaskGroup}
        handleCarryToToday={handleCarryToToday}
        handleRescheduleGoal={handleRescheduleGoal}
        editGroupModal={editGroupModal}
        setEditGroupModal={setEditGroupModal}
        handleSaveEditGroup={handleSaveEditGroup}
        bulkDeleteModalOpen={bulkDeleteModalOpen}
        setBulkDeleteModalOpen={setBulkDeleteModalOpen}
        showShortcutsHelp={showShortcutsHelp}
        setShowShortcutsHelp={setShowShortcutsHelp}
        onOpenCustomizeShortcuts={onOpenCustomizeShortcuts}
        showTrashModal={showTrashModal}
        setShowTrashModal={setShowTrashModal}
        onGoalRestored={onGoalRestored}
      />
    </div>
  )
}

export const GoalsPanel = memo(GoalsPanelComponent)
