import type React from 'react'
import { useState } from 'react'
import { MAX_SESSION_MINUTES } from '@shared/types/session'
import { type ThemeMode } from '@shared/types/settings'
import { Switch } from '../ui/switch'
import { Button } from '../ui/button'
import { SettingsGroup } from './SettingsGroup'
import { cn } from '../../lib/utils'

export interface GeneralSettingsSectionProps {
  theme: ThemeMode
  setTheme: (t: ThemeMode) => void
  interval: number
  setInterval: (mins: number) => void
  dailyFocusTarget: number
  setDailyFocusTarget: (mins: number) => void
  openAtLogin: boolean
  setOpenAtLogin: (open: boolean) => void
  showWidget: boolean
  setShowWidget: (show: boolean) => void
  onOpenShortcuts?: () => void
}

const presets = [15, 30, 45, 60]
const dailyTargetPresets = [2, 4, 6, 8]

export function GeneralSettingsSection({
  theme,
  setTheme,
  interval,
  setInterval,
  dailyFocusTarget,
  setDailyFocusTarget,
  openAtLogin,
  setOpenAtLogin,
  showWidget,
  setShowWidget,
  onOpenShortcuts
}: GeneralSettingsSectionProps): React.JSX.Element {
  // Applied on blur or Enter: a half-typed length must not change a running session
  const [intervalDraft, setIntervalDraft] = useState<string | null>(null)
  const commitInterval = (): void => {
    const mins = parseInt(intervalDraft ?? '', 10)
    if (!isNaN(mins)) setInterval(Math.max(1, Math.min(MAX_SESSION_MINUTES, mins)))
    setIntervalDraft(null)
  }
  const [hoursInput, setHoursInput] = useState<string>(() =>
    dailyFocusTarget > 0 ? String(+(dailyFocusTarget / 60).toFixed(2)) : '0'
  )
  const [prevDailyFocusTarget, setPrevDailyFocusTarget] = useState(dailyFocusTarget)
  if (dailyFocusTarget !== prevDailyFocusTarget) {
    setPrevDailyFocusTarget(dailyFocusTarget)
    const currentMins = Math.round((parseFloat(hoursInput) || 0) * 60)
    if (currentMins !== dailyFocusTarget) {
      setHoursInput(dailyFocusTarget > 0 ? String(+(dailyFocusTarget / 60).toFixed(2)) : '0')
    }
  }
  return (
    <>
      <SettingsGroup id="settings-general" title="General">
        {/* 1. Theme Selection */}
        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">Theme</div>
              <div className="text-[13px] text-muted-foreground">
                Match your system, or choose light or dark.
              </div>
            </div>
          </div>

          <div className="flex items-center rounded-lg bg-secondary p-0.5 shrink-0 self-start sm:self-auto">
            {[
              { id: 'system', label: 'System' },
              { id: 'light', label: 'Light' },
              { id: 'dark', label: 'Dark' }
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setTheme(item.id as ThemeMode)}
                className={cn(
                  'px-3 py-1 rounded-md text-[12px] font-medium transition-all duration-150 cursor-pointer tracking-[-0.01em]',
                  theme === item.id
                    ? 'bg-card text-foreground font-semibold shadow-xs ring-1 ring-border/30'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </SettingsGroup>
      <SettingsGroup id="settings-focus" title="Focus">
        {/* 2. Session length */}
        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">Session length</div>
              <div className="text-[13px] text-muted-foreground">
                How long each focus session lasts.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start md:self-auto">
            <div className="flex items-center gap-1 rounded-lg bg-secondary p-0.5">
              {presets.map((mins) => (
                <button
                  key={mins}
                  onClick={() => setInterval(mins)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[13px] font-medium transition-colors cursor-pointer',
                    interval === mins
                      ? 'bg-card text-foreground shadow-xs ring-1 ring-border/30'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {mins}m
                </button>
              ))}
            </div>
            <div className="flex items-center pl-1">
              <div className="flex items-center rounded-lg border border-input bg-card transition-colors px-2.5 h-8 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/50">
                <input
                  type="number"
                  min={1}
                  max={MAX_SESSION_MINUTES}
                  value={intervalDraft ?? interval}
                  onChange={(e) => setIntervalDraft(e.target.value)}
                  onBlur={commitInterval}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitInterval()
                  }}
                  className="w-10 bg-transparent font-sans text-[13px] font-medium text-foreground text-center tabular-nums focus:outline-none tracking-tight [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  aria-label="Session duration in minutes"
                />
                <span className="text-[12px] font-semibold text-muted-foreground select-none pl-1">
                  min
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Daily focus target */}
        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">Daily focus target</div>
              <div className="text-[13px] text-muted-foreground">Set to 0 to turn off.</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start md:self-auto">
            <div className="flex items-center gap-1 rounded-lg bg-secondary p-0.5">
              {dailyTargetPresets.map((hrs) => (
                <button
                  key={hrs}
                  onClick={() => setDailyFocusTarget(hrs * 60)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[13px] font-medium transition-colors cursor-pointer',
                    dailyFocusTarget === hrs * 60
                      ? 'bg-card text-foreground shadow-xs ring-1 ring-border/30'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {hrs}h
                </button>
              ))}
            </div>
            <div className="flex items-center pl-1">
              <div className="flex items-center rounded-lg border border-input bg-card transition-colors px-2.5 h-8 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/50">
                <input
                  type="number"
                  min={0}
                  max={24}
                  step={0.5}
                  value={hoursInput}
                  onChange={(e) => {
                    const val = e.target.value
                    setHoursInput(val)
                    const parsed = parseFloat(val)
                    const clamped = Math.max(0, Math.min(24, isNaN(parsed) ? 0 : parsed))
                    setDailyFocusTarget(Math.round(clamped * 60))
                  }}
                  onBlur={() => {
                    if (hoursInput === '' || isNaN(parseFloat(hoursInput))) {
                      setHoursInput('0')
                      setDailyFocusTarget(0)
                    }
                  }}
                  className="w-10 bg-transparent font-sans text-[13px] font-medium text-foreground text-center tabular-nums focus:outline-none tracking-tight [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  aria-label="Daily focus target in hours"
                />
                <span className="text-[12px] font-semibold text-muted-foreground select-none pl-1">
                  h
                </span>
              </div>
            </div>
          </div>
        </div>
      </SettingsGroup>
      <SettingsGroup id="settings-desktop" title="Desktop">
        {/* 4. Launch on startup */}
        <div className="p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">Launch on startup</div>
              <div className="text-[13px] text-muted-foreground">
                Open era in the background when your computer starts.
              </div>
            </div>
          </div>
          <Switch
            checked={openAtLogin}
            onCheckedChange={setOpenAtLogin}
            aria-label="Launch on startup"
          />
        </div>

        {/* 4. Floating desktop widget */}
        <div className="p-4 flex items-center justify-between ">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-foreground">Floating desktop widget</div>
              <div className="text-[13px] text-muted-foreground">
                Keep a small timer in sight on your screen or taskbar.
              </div>
            </div>
          </div>
          <Switch
            checked={showWidget}
            aria-label="Floating desktop widget"
            onCheckedChange={setShowWidget}
          />
        </div>

        {/* 5. Keyboard shortcuts */}
        {onOpenShortcuts && (
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <div className="text-[14px] font-medium text-foreground">Keyboard shortcuts</div>
                <div className="text-[13px] text-muted-foreground">
                  Change shortcuts that clash with other apps.
                </div>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenShortcuts}
              className="text-[12px] font-semibold cursor-pointer shrink-0"
            >
              Customize
            </Button>
          </div>
        )}
      </SettingsGroup>
    </>
  )
}
