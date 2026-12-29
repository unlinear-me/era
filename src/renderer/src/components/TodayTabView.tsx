import { type GoalType, type Task } from '@shared/types/task'
import { type LogEntry } from '@shared/types/log'
import { PageShell } from './DashboardLayout'
import { FocusHero } from './FocusHero'
import { DayRibbon } from './DayRibbon'
import { DailyGoalsPanel } from './DailyGoalsPanel'
import { TodayMetricsRow } from './TodayMetricsRow'
import { TodayActivityBreakdown } from './TodayActivityBreakdown'
import { TimelineList } from './TimelineList'

export interface TodayTabViewProps {
  todayLabel: string
  activeTodayGoals: Task[]
  plannedTodayGoals: Task[]
  todayDoneGoals: Task[]
  dueGoals: Task[]
  todayGoals: Task[]
  logs: LogEntry[]
  interval: number
  goalLoggedMinutesMap: Record<string, number>
  productiveToday: number
  todaySessionCount: number
  currentStreak: number
  streakHint: string
  dailyFocusTargetMinutes: number
  editRequest: { id: string } | null
  triggerAdd: number
  onResetTriggerAdd: () => void
  onPromoteGoal: (goal: Task) => Promise<void>
  onFocusOnly?: (keepGoal: Task) => Promise<void>
  onOpenPlanner: () => void
  onUpdateGoal: (goal: Task) => Promise<void>
  onDeleteGoal: (goal: Task) => Promise<void>
  onAddGoal: (
    title: string,
    deadline?: string,
    note?: string,
    groupTag?: string,
    groupColor?: string,
    status?: Task['status'],
    goalType?: GoalType,
    fallbacks?: { badVersion?: string; worstVersion?: string }
  ) => Promise<void>
}

export function TodayTabView(p: TodayTabViewProps): React.JSX.Element {
  return (
    <PageShell className="custom-scrollbar flex flex-col overflow-y-auto lg:overflow-hidden lg:pb-0">
      <h1 className="sr-only">Today</h1>
      <FocusHero
        dateLabel={p.todayLabel}
        activeGoals={p.activeTodayGoals}
        nextGoal={p.activeTodayGoals[0] ?? p.plannedTodayGoals[0]}
        sessionMinutes={p.interval}
        onStartGoal={p.onPromoteGoal}
        onUpdateGoal={p.onUpdateGoal}
        onFocusOnly={p.onFocusOnly}
        onOpenPlanner={p.onOpenPlanner}
      />
      <DayRibbon logs={p.logs} goals={p.dueGoals} />
      <div className="mt-5 grid gap-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-0 xl:grid-cols-[minmax(0,1fr)_340px]">
        <DailyGoalsPanel
          goals={p.activeTodayGoals}
          plannedGoals={p.plannedTodayGoals}
          completedGoals={p.todayDoneGoals}
          onUpdateGoal={p.onUpdateGoal}
          onDeleteGoal={p.onDeleteGoal}
          onAddGoal={p.onAddGoal}
          goalLoggedMinutesMap={p.goalLoggedMinutesMap}
          onOpenPlanner={p.onOpenPlanner}
          editRequest={p.editRequest}
          triggerAdd={p.triggerAdd}
          onResetTriggerAdd={p.onResetTriggerAdd}
        />
        <aside
          aria-label="Today so far"
          className="custom-scrollbar min-h-0 border-t border-border pt-5 lg:overflow-y-auto lg:border-l lg:border-t-0 lg:pb-5 lg:pl-6 lg:pr-3 lg:pt-0 lg:-mr-3"
        >
          <TodayMetricsRow
            productiveToday={p.productiveToday}
            todayDoneGoalsCount={p.todayDoneGoals.length}
            todayGoalsCount={p.dueGoals.length}
            sessionCount={p.todaySessionCount}
            currentStreak={p.currentStreak}
            streakHint={p.streakHint}
            dailyFocusTargetMinutes={p.dailyFocusTargetMinutes}
          />
          <section aria-label="Activity" className="mt-6">
            <h2 className="text-[14px] font-semibold text-foreground">Activity</h2>
            <TodayActivityBreakdown logs={p.logs} goals={p.todayGoals} />
            <div className={p.logs.length > 25 ? 'mt-3 h-120' : 'mt-3'}>
              <TimelineList
                logs={p.logs}
                goals={p.todayGoals}
                emptyMessage="No sessions yet today"
                emptySubtitle="Focus sessions and breaks show up here as you work."
                showTimelineBar={false}
              />
            </div>
          </section>
        </aside>
      </div>
    </PageShell>
  )
}
