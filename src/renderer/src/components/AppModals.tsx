import { lazy } from 'react'
import { type AppTab } from '@shared/types/navigation'
import { type BreakNudgePayload } from '@shared/types/session'
import { type Task } from '@shared/types/task'
import { CommandPalette } from './CommandPalette'
import { LazyModal } from './LazyModal'
import { AmbiguityModal } from './goals/AmbiguityModal'
import { QuickCaptureModal } from './task/QuickCaptureModal'
import type { OnboardingConfig } from './OnboardingModal'
import type { HorizonNavigationTarget } from '@/features/horizon-goals/types'

const ShortcutGuideModal = lazy(() =>
  import('./ShortcutGuideModal').then((m) => ({ default: m.ShortcutGuideModal }))
)
const KeyboardShortcutsModal = lazy(() =>
  import('./KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal }))
)
const BreakRecoveryModal = lazy(() =>
  import('./BreakRecoveryModal').then((m) => ({ default: m.BreakRecoveryModal }))
)
const OnboardingModal = lazy(() =>
  import('./OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
)
const ConditioningCheckModal = lazy(() =>
  import('@/features/mindset/ConditioningCheckModal').then((m) => ({
    default: m.ConditioningCheckModal
  }))
)

export interface AppModalsProps {
  isMac: boolean
  tab: AppTab
  setTab: (tab: AppTab) => void
  todayGoals: Task[]
  nextGoal: Task | undefined
  interval: number
  dailyFocusTargetMinutes: number
  isSearchOpen: boolean
  onCloseSearch: () => void
  onOpenTask: (task: Task) => void
  onCreateTask: (title: string) => Promise<void>
  onNewTask: () => void
  onOpenHorizonGoal?: (target: HorizonNavigationTarget) => void
  isShortcutGuideOpen: boolean
  setIsShortcutGuideOpen: (open: boolean) => void
  isCustomizeShortcutsOpen: boolean
  setIsCustomizeShortcutsOpen: (open: boolean) => void
  activeBreakNudge: BreakNudgePayload | null
  onCloseNudge: () => void
  isOnboardingOpen: boolean
  onSkipOnboarding: () => void
  onCompleteOnboarding: (config: OnboardingConfig) => Promise<void>
  ambiguityGate: {
    isOpen: boolean
    initialTitle: string
    feedback?: string
    onRefineAndStart: (refinedTitle: string) => Promise<void> | void
    onKeepInPlanned: () => void
    keepLabel?: string
  } | null
  isQuickCaptureOpen: boolean
  setIsQuickCaptureOpen: (open: boolean) => void
  onQuickCapture: (title: string) => Promise<void>
  isConditioningOpen: boolean
  setIsConditioningOpen: (open: boolean) => void
}

export function AppModals(props: AppModalsProps): React.JSX.Element {
  return (
    <>
      <CommandPalette
        isOpen={props.isSearchOpen}
        isMac={props.isMac}
        onClose={props.onCloseSearch}
        tasks={props.todayGoals}
        onNavigate={props.setTab}
        onOpenTask={props.onOpenTask}
        onCreateTask={props.onCreateTask}
        onNewTask={props.onNewTask}
        onOpenHorizonGoal={props.onOpenHorizonGoal}
        onOpenConditioning={() => props.setIsConditioningOpen(true)}
        onOpenShortcuts={() => props.setIsShortcutGuideOpen(true)}
      />
      <LazyModal isOpen={props.isShortcutGuideOpen}>
        <ShortcutGuideModal
          isOpen={props.isShortcutGuideOpen}
          onClose={() => props.setIsShortcutGuideOpen(false)}
          isMac={props.isMac}
          defaultCategory={props.tab === 'goals' ? 'planner' : 'all'}
          onOpenCustomize={() => {
            props.setIsShortcutGuideOpen(false)
            props.setTab('settings')
            props.setIsCustomizeShortcutsOpen(true)
          }}
        />
      </LazyModal>
      <LazyModal isOpen={props.isCustomizeShortcutsOpen}>
        <KeyboardShortcutsModal
          isOpen={props.isCustomizeShortcutsOpen}
          onClose={() => props.setIsCustomizeShortcutsOpen(false)}
          isMac={props.isMac}
        />
      </LazyModal>
      <LazyModal isOpen={Boolean(props.activeBreakNudge)}>
        <BreakRecoveryModal
          nudge={props.activeBreakNudge}
          nextGoal={props.nextGoal}
          onClose={props.onCloseNudge}
          onOpenPlanner={() => props.setTab('goals')}
        />
      </LazyModal>
      <LazyModal isOpen={props.isOnboardingOpen}>
        <OnboardingModal
          isOpen={props.isOnboardingOpen}
          onClose={props.onSkipOnboarding}
          defaultIntervalMinutes={props.interval}
          defaultDailyTargetMinutes={props.dailyFocusTargetMinutes}
          onComplete={props.onCompleteOnboarding}
        />
      </LazyModal>
      {props.ambiguityGate && (
        <AmbiguityModal
          isOpen={props.ambiguityGate.isOpen}
          initialTitle={props.ambiguityGate.initialTitle}
          feedback={props.ambiguityGate.feedback}
          onRefineAndStart={props.ambiguityGate.onRefineAndStart}
          onKeepInPlanned={props.ambiguityGate.onKeepInPlanned}
          keepLabel={props.ambiguityGate.keepLabel}
        />
      )}
      <QuickCaptureModal
        isOpen={props.isQuickCaptureOpen}
        onClose={() => props.setIsQuickCaptureOpen(false)}
        onCapture={props.onQuickCapture}
      />
      <LazyModal isOpen={props.isConditioningOpen}>
        <ConditioningCheckModal
          isOpen={props.isConditioningOpen}
          onClose={() => props.setIsConditioningOpen(false)}
        />
      </LazyModal>
    </>
  )
}
