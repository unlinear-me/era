import type React from 'react'
import { type ComponentProps } from 'react'
import { formatMinutes } from '../lib/utils'
import { PageHeader, PageShell } from './DashboardLayout'
import { DayReviewPanel } from './DayReviewPanel'
import { Heatmap } from './Heatmap'
import { ReviewDateNavigator } from './ReviewDateNavigator'
import { WeeklyInsightsPanel } from './WeeklyInsightsPanel'
import { HorizonAlignmentCard } from '@/features/horizon-goals/components/HorizonAlignmentCard'

type DayReviewProps = ComponentProps<typeof DayReviewPanel>

interface ReviewTabProps extends Pick<
  DayReviewProps,
  'review' | 'onCarryGoal' | 'onCarryAllGoals' | 'onReopenGoal'
> {
  selectedDayDate: string
  todayStr: string
  productiveMinutes: number
  sessionCount: number
  focusHint: string
  sessionsHint: string
  currentStreak: number
  streakHint: string
  heatmapData: ComponentProps<typeof Heatmap>['data']
  dailyTargetMinutes: number
  insights: ComponentProps<typeof WeeklyInsightsPanel>['insights']
  onDateChange: (date: string) => Promise<void>
  onDayClick: (date: string) => Promise<void>
}

function DayStat({
  label,
  value,
  hint
}: {
  label: string
  value: string
  hint: string
}): React.JSX.Element {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 truncate text-[30px] font-medium leading-none tracking-[-0.035em] tabular-nums text-foreground">
        {value}
      </dd>
      <dd className="mt-2 truncate text-[13px] text-muted-foreground">{hint}</dd>
    </div>
  )
}

export function ReviewTab({
  selectedDayDate,
  todayStr,
  review,
  productiveMinutes,
  sessionCount,
  focusHint,
  sessionsHint,
  currentStreak,
  streakHint,
  heatmapData,
  dailyTargetMinutes,
  insights,
  onDateChange,
  onDayClick,
  onCarryGoal,
  onCarryAllGoals,
  onReopenGoal
}: ReviewTabProps): React.JSX.Element {
  return (
    <PageShell className="custom-scrollbar overflow-y-auto">
      <PageHeader
        title="Review"
        action={
          <ReviewDateNavigator
            selectedDayDate={selectedDayDate}
            todayStr={todayStr}
            onDateChange={onDateChange}
            onJumpToToday={() => onDateChange(todayStr)}
          />
        }
      />

      <section aria-label="Activity in the past year">
        <Heatmap
          data={heatmapData}
          selectedDate={selectedDayDate}
          onDayClick={onDayClick}
          dailyTargetMinutes={dailyTargetMinutes}
        />
      </section>

      <section aria-label="Selected day" className="mt-7 border-t border-border pt-6">
        <DayReviewPanel
          review={review}
          today={todayStr}
          dailyTargetMinutes={dailyTargetMinutes}
          onCarryGoal={onCarryGoal}
          onCarryAllGoals={onCarryAllGoals}
          onReopenGoal={onReopenGoal}
          summary={
            <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-3">
              <DayStat
                label="Focus time"
                value={formatMinutes(productiveMinutes)}
                hint={focusHint}
              />
              <DayStat label="Sessions" value={String(sessionCount)} hint={sessionsHint} />
              <DayStat
                label="Current streak"
                value={`${currentStreak} ${currentStreak === 1 ? 'day' : 'days'}`}
                hint={streakHint}
              />
            </dl>
          }
        />
      </section>

      <div className="mt-7 border-t border-border pt-6">
        <HorizonAlignmentCard />
      </div>

      <div className="mt-7 border-t border-border pb-4 pt-6">
        <WeeklyInsightsPanel insights={insights} />
      </div>
    </PageShell>
  )
}
