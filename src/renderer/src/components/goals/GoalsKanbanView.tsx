import { useCallback, useMemo } from 'react'
import type React from 'react'
import { type Task, type GoalType } from '@shared/types/task'
import { type GroupColorId } from '../../lib/groupTheme'
import { GoalCard } from './GoalCard'
import { GoalGroupSection } from './GoalGroupSection'
import { GoalsContextProvider, type GoalsContextType, useGoalsContext } from './GoalsContext'
import {
  COLUMNS,
  type ColumnId,
  type DragState,
  type HoverTarget,
  type GroupHoverTarget,
  type ColumnGroup
} from './types'
import { partitionColumnGroups } from './groupPartitioning'
import { KanbanCollapsedColumn } from './KanbanCollapsedColumn'
import { KanbanColumn } from './KanbanColumn'
import type { ExistingGroup } from './hooks/useGoalsOrganize'

export interface GoalsKanbanViewProps {
  processedGoalsByColumn: Record<ColumnId, Task[]>
  collapsedCols: Record<ColumnId, boolean>
  toggleCollapse: (colId: ColumnId) => void
  openAddForm: () => void
  showAddForm: boolean
  setShowAddForm: React.Dispatch<React.SetStateAction<boolean>>
  onAddDailyGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
  triggerAdd?: number
  shortcutLabel: string
  isMac: boolean
  registerColumn: (column: ColumnId) => (el: HTMLElement | null) => void
  isValidTarget: (col: ColumnId) => boolean
  isHovering: (col: ColumnId) => boolean
  collapsedGroups: Record<string, boolean>
  toggleCollapseGroup: (groupKey: string) => void
  inlineEditingGroup: { originalTag: string; currentTag: string; isUntagged?: boolean } | null
  setInlineEditingGroup: React.Dispatch<
    React.SetStateAction<{ originalTag: string; currentTag: string; isUntagged?: boolean } | null>
  >
  handleInlineRenameConfirm: () => Promise<void>
  announcement?: string | null
  setActiveGroupColorPicker?: (picker: { groupTag: string; x: number; y: number } | null) => void
  setActiveGroupMenu?: (
    menu: {
      groupTag: string
      sourceCol: ColumnId
      goals: Task[]
      isUntagged?: boolean
      x: number
      y: number
    } | null
  ) => void
  setEditGroupModal?: (
    modal: {
      groupTag: string
      newTag: string
      color: GroupColorId
      taskCount: number
      isUntagged?: boolean
      isNewGroup?: boolean
    } | null
  ) => void

  // Optional overrides (consumed from GoalsContext when wrapped)
  dailyGoals?: Task[]
  groupByTag?: boolean
  existingGroups?: ExistingGroup[]
  drag?: DragState | null
  hoverColumn?: ColumnId | null
  hoverTarget?: HoverTarget | null
  hoverGroupTarget?: GroupHoverTarget | null
  selectedGoalIds?: Set<string>
  activeGoalId?: string | null
  setActiveGoalId?: (id: string | null) => void
  editingId?: string | null
  onPointerDownCard?: (e: React.PointerEvent, goal: Task, sourceCol: ColumnId) => void
  onPointerDownGroup?: (
    e: React.PointerEvent,
    groupTag: string,
    groupGoals: Task[],
    sourceCol: ColumnId,
    color?: string,
    isUntagged?: boolean
  ) => void
  toggleSelectGoal?: (goalId: string, isShift: boolean, isSpace: boolean) => void
  selectSingle?: (goalId: string) => void
  startEdit?: (goal: Task) => void
  handleSaveEdit?: (
    goal: Task,
    data: {
      title: string
      note?: string
      deadline?: string
      groupTag?: string
      groupColor?: string
    }
  ) => Promise<void>
  cancelEdit?: () => void
  setContextMenu?: (menu: { goal: Task; x: number; y: number } | null) => void
  moveGoal?: (goal: Task, newStatus: Task['status']) => Promise<void>
  onUpdateGoal?: (goal: Task) => Promise<void>
  onCarryToToday?: (goal: Task) => Promise<void>
  onRescheduleGoal?: (goal: Task, deadline?: string) => Promise<void>
  shouldIgnoreCardClick?: () => boolean
}

const EMPTY_GOALS: Task[] = []
const EMPTY_GROUPS: ExistingGroup[] = []
const EMPTY_SET = new Set<string>()
const NOOP = (): void => {}
const ASYNC_NOOP = async (): Promise<void> => {}

function getColumnShortcut(colId: ColumnId, isMac: boolean): string {
  if (colId === 'planned') return isMac ? '⇧A' : 'Shift+A'
  if (colId === 'in_progress') return isMac ? '⇧S' : 'Shift+S'
  return isMac ? '⇧D' : 'Shift+D'
}

export function GoalsKanbanView(props: GoalsKanbanViewProps): React.JSX.Element {
  const parentCtx = useGoalsContext()

  const dailyGoals = props.dailyGoals ?? parentCtx?.dailyGoals ?? EMPTY_GOALS
  const groupByTag = props.groupByTag ?? parentCtx?.groupByTag ?? false
  const existingGroups = props.existingGroups ?? parentCtx?.existingGroups ?? EMPTY_GROUPS
  const drag = props.drag !== undefined ? props.drag : (parentCtx?.drag ?? null)
  const hoverColumn =
    props.hoverColumn !== undefined ? props.hoverColumn : (parentCtx?.hoverColumn ?? null)
  const hoverTarget =
    props.hoverTarget !== undefined ? props.hoverTarget : (parentCtx?.hoverTarget ?? null)
  const hoverGroupTarget =
    props.hoverGroupTarget !== undefined
      ? props.hoverGroupTarget
      : (parentCtx?.hoverGroupTarget ?? null)
  const selectedGoalIds = props.selectedGoalIds ?? parentCtx?.selectedGoalIds ?? EMPTY_SET
  const activeGoalId =
    props.activeGoalId !== undefined ? props.activeGoalId : (parentCtx?.activeGoalId ?? null)
  const setActiveGoalId = props.setActiveGoalId ?? parentCtx?.setActiveGoalId ?? NOOP
  const editingId = props.editingId !== undefined ? props.editingId : (parentCtx?.editingId ?? null)
  const onPointerDownCard = props.onPointerDownCard ?? parentCtx?.onPointerDownCard ?? NOOP
  const onPointerDownGroup = props.onPointerDownGroup ?? parentCtx?.onPointerDownGroup ?? NOOP
  const toggleSelectGoal = props.toggleSelectGoal ?? parentCtx?.toggleSelectGoal ?? NOOP
  const selectSingle = props.selectSingle ?? parentCtx?.selectSingle
  const startEdit = props.startEdit ?? parentCtx?.startEdit ?? NOOP
  const handleSaveEdit = props.handleSaveEdit ?? parentCtx?.handleSaveEdit ?? ASYNC_NOOP
  const cancelEdit = props.cancelEdit ?? parentCtx?.cancelEdit ?? NOOP
  const setContextMenu = props.setContextMenu ?? parentCtx?.setContextMenu ?? NOOP
  const moveGoal = props.moveGoal ?? parentCtx?.moveGoal ?? ASYNC_NOOP
  const onUpdateGoal = props.onUpdateGoal ?? parentCtx?.onUpdateGoal ?? ASYNC_NOOP
  const onCarryToToday = props.onCarryToToday ?? parentCtx?.onCarryToToday
  const onRescheduleGoal = props.onRescheduleGoal ?? parentCtx?.onRescheduleGoal
  const shouldIgnoreCardClick = props.shouldIgnoreCardClick ?? parentCtx?.shouldIgnoreCardClick

  const {
    processedGoalsByColumn,
    collapsedCols,
    toggleCollapse,
    openAddForm,
    showAddForm,
    setShowAddForm,
    onAddDailyGoal,
    triggerAdd,
    shortcutLabel,
    isMac,
    registerColumn,
    isValidTarget,
    isHovering,
    collapsedGroups,
    toggleCollapseGroup,
    inlineEditingGroup,
    setInlineEditingGroup,
    handleInlineRenameConfirm,
    announcement,
    setActiveGroupColorPicker = NOOP,
    setActiveGroupMenu = NOOP,
    setEditGroupModal = NOOP
  } = props

  const handleOpenColorPicker = useCallback(
    (groupTag: string, x: number, y: number) => {
      setActiveGroupColorPicker({ groupTag, x, y })
    },
    [setActiveGroupColorPicker]
  )

  const handleOpenEditGroupModal = useCallback(
    (modal: Parameters<typeof setEditGroupModal>[0]) => {
      setEditGroupModal(modal)
    },
    [setEditGroupModal]
  )

  const contextValue = useMemo<GoalsContextType>(
    () => ({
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
      onUpdateGoal,
      onCarryToToday,
      onRescheduleGoal,
      shouldIgnoreCardClick
    }),
    [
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
      onUpdateGoal,
      onCarryToToday,
      onRescheduleGoal,
      shouldIgnoreCardClick
    ]
  )

  const renderCard = useCallback(
    (goal: Task, col: ColumnId): React.JSX.Element => (
      <GoalCard key={goal.id} goal={goal} col={col} />
    ),
    []
  )

  const renderGroupSection = useCallback(
    (group: ColumnGroup, col: ColumnId): React.JSX.Element => (
      <GoalGroupSection
        key={group.tag}
        group={group}
        col={col}
        isCollapsed={Boolean(
          collapsedGroups[group.tag] ?? collapsedGroups[group.tag.toLowerCase()]
        )}
        onToggleCollapse={toggleCollapseGroup}
        dragActive={!!drag?.active}
        dragType={drag?.type ?? null}
        dragPayloadGroupTag={drag?.payload.groupTag}
        hoverTarget={hoverTarget}
        hoverGroupTarget={hoverGroupTarget}
        inlineEditingGroup={inlineEditingGroup}
        setInlineEditingGroup={setInlineEditingGroup}
        onInlineRenameConfirm={handleInlineRenameConfirm}
        onPointerDownGroup={onPointerDownGroup}
        onOpenColorPicker={handleOpenColorPicker}
        onOpenGroupMenu={setActiveGroupMenu}
        onOpenEditGroupModal={handleOpenEditGroupModal}
        dailyGoals={dailyGoals}
      >
        {group.goals.map((g) => renderCard(g, col))}
      </GoalGroupSection>
    ),
    [
      collapsedGroups,
      toggleCollapseGroup,
      drag,
      hoverTarget,
      hoverGroupTarget,
      inlineEditingGroup,
      setInlineEditingGroup,
      handleInlineRenameConfirm,
      onPointerDownGroup,
      handleOpenColorPicker,
      setActiveGroupMenu,
      handleOpenEditGroupModal,
      dailyGoals,
      renderCard
    ]
  )

  return (
    <GoalsContextProvider value={contextValue}>
      <div
        role="region"
        aria-label="Task board"
        className="flex gap-3 flex-1 min-h-0 w-full overflow-hidden"
      >
        {announcement && (
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {announcement}
          </div>
        )}
        {COLUMNS.map((col) => {
          const goals = processedGoalsByColumn[col.id] || []
          const colShortcut = getColumnShortcut(col.id, isMac)

          if (collapsedCols[col.id]) {
            return (
              <KanbanCollapsedColumn
                key={col.id}
                col={col}
                colShortcut={colShortcut}
                isHovering={isHovering(col.id)}
                isValidTarget={isValidTarget(col.id)}
                registerRef={registerColumn(col.id)}
                onExpand={toggleCollapse}
              />
            )
          }

          const columnGroups = groupByTag ? partitionColumnGroups(goals) : []
          return (
            <KanbanColumn
              key={col.id}
              col={col}
              colShortcut={colShortcut}
              goalsCount={goals.length}
              isHovering={isHovering(col.id)}
              isValidTarget={isValidTarget(col.id)}
              registerRef={registerColumn(col.id)}
              onCollapse={toggleCollapse}
              drag={drag}
              hoverColumn={hoverColumn}
              hasSelection={selectedGoalIds.size > 0}
              showAddForm={showAddForm}
              setShowAddForm={setShowAddForm}
              openAddForm={openAddForm}
              shortcutLabel={shortcutLabel}
              existingGroups={existingGroups}
              triggerAdd={triggerAdd}
              onAddDailyGoal={onAddDailyGoal}
            >
              {groupByTag
                ? columnGroups.map((group) => renderGroupSection(group, col.id))
                : goals.map((g) => renderCard(g, col.id))}
            </KanbanColumn>
          )
        })}
      </div>
    </GoalsContextProvider>
  )
}
