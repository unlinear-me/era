import {
  type AppSettings,
  DEFAULT_RECALL_MINUTES_PER_DAY,
  DEFAULT_SESSION_MINUTES,
  MAX_DAILY_TARGET_MINUTES,
  MAX_RECALL_MINUTES_PER_DAY,
  MIN_RECALL_MINUTES_PER_DAY,
  THEME_MODES
} from '@shared/types/settings'
import { MAX_SESSION_MINUTES } from '@shared/types/session'
import { SORT_OPTIONS, isGroupColorId } from '@shared/types/task'

const KNOWN_SETTING_KEYS = new Set<string>([
  'sessionDurationMinutes',
  'openAtLogin',
  'syncProvider',
  'driveRefreshToken',
  'cloudBackupEnabled',
  'lastUpdated',
  'theme',
  'collapsedColumns',
  'sortOption',
  'groupByTag',
  'groupColors',
  'createdGroups',
  'showWidget',
  'customShortcuts',
  'dailyFocusTargetMinutes',
  'recallMinutesPerDay',
  'hasCompletedOnboarding',
  'autoCheckUpdates',
  'autoDownloadUpdates',
  'lastUpdateCheck',
  'lastRunVersion'
])

/** Belong to this device: never synced, and changing them does not count as a settings change. */
export const DEVICE_SETTING_KEYS = [
  'driveRefreshToken',
  'syncProvider',
  'openAtLogin',
  'showWidget',
  // How this screen's board is laid out
  'collapsedColumns',
  'lastUpdateCheck',
  'lastRunVersion'
] as const satisfies readonly (keyof AppSettings)[]

export function isDeviceSettingKey(key: string): boolean {
  return (DEVICE_SETTING_KEYS as readonly string[]).includes(key)
}

const BOOLEAN_KEYS = new Set<string>([
  'openAtLogin',
  'showWidget',
  'cloudBackupEnabled',
  'groupByTag',
  'hasCompletedOnboarding',
  'autoCheckUpdates',
  'autoDownloadUpdates'
])
const TIME_KEYS = new Set<string>(['lastUpdated', 'lastUpdateCheck'])
const STRING_KEYS = new Set<string>(['driveRefreshToken', 'lastRunVersion'])
export const MAX_GROUP_TAG_LENGTH = 100

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** Group names with a known color; anything else is left out. */
function sanitizeGroupColors(v: unknown): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined
  const colors: Record<string, string> = {}
  for (const [tag, color] of Object.entries(v)) {
    if (tag.trim() && tag.length <= MAX_GROUP_TAG_LENGTH && isGroupColorId(color)) {
      colors[tag] = color
    }
  }
  return colors
}

export function isValidGroupTag(tag: unknown): tag is string {
  return typeof tag === 'string' && Boolean(tag.trim()) && tag.length <= MAX_GROUP_TAG_LENGTH
}

/**
 * Keeps known keys with values of the right kind. A value that cannot be used is left out, so the
 * setting keeps its current value; a few numbers fall back to their default instead.
 */
export function sanitizeSettings(settings: Partial<AppSettings>): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(settings)) {
    if (!KNOWN_SETTING_KEYS.has(k)) {
      continue
    }
    if (v === undefined) {
      sanitized[k] = undefined
      continue
    }
    if (k === 'sessionDurationMinutes') {
      const num = typeof v === 'number' ? Math.round(v) : NaN
      sanitized['sessionDurationMinutes'] =
        !isNaN(num) && num >= 1 ? Math.min(MAX_SESSION_MINUTES, num) : DEFAULT_SESSION_MINUTES
    } else if (k === 'customShortcuts') {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const shortcuts: Record<string, string> = {}
        for (const [sKey, sVal] of Object.entries(v as Record<string, unknown>)) {
          if (typeof sKey === 'string' && typeof sVal === 'string') {
            shortcuts[sKey] = sVal.trim()
          }
        }
        sanitized[k] = shortcuts
      }
    } else if (k === 'dailyFocusTargetMinutes') {
      const num = typeof v === 'number' ? Math.round(v) : NaN
      if (!isNaN(num) && num >= 0) sanitized[k] = Math.min(MAX_DAILY_TARGET_MINUTES, num)
    } else if (k === 'recallMinutesPerDay') {
      const num = typeof v === 'number' ? Math.round(v) : NaN
      sanitized[k] = !isNaN(num)
        ? Math.min(MAX_RECALL_MINUTES_PER_DAY, Math.max(MIN_RECALL_MINUTES_PER_DAY, num))
        : DEFAULT_RECALL_MINUTES_PER_DAY
    } else if (k === 'theme') {
      if ((THEME_MODES as readonly unknown[]).includes(v)) sanitized[k] = v
    } else if (k === 'sortOption') {
      if ((SORT_OPTIONS as readonly unknown[]).includes(v)) sanitized[k] = v
    } else if (k === 'syncProvider') {
      if (v === 'none' || v === 'google-drive') sanitized[k] = v
    } else if (k === 'collapsedColumns') {
      if (isRecord(v)) {
        const columns: Record<string, boolean> = {}
        for (const [col, collapsed] of Object.entries(v)) {
          if (typeof collapsed === 'boolean') columns[col] = collapsed
        }
        sanitized[k] = columns
      }
    } else if (k === 'groupColors' || k === 'createdGroups') {
      const colors = sanitizeGroupColors(v)
      if (colors) sanitized[k] = colors
    } else if (BOOLEAN_KEYS.has(k)) {
      if (typeof v === 'boolean') sanitized[k] = v
    } else if (TIME_KEYS.has(k)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) sanitized[k] = v
    } else if (STRING_KEYS.has(k)) {
      if (typeof v === 'string') sanitized[k] = v
    }
  }
  return sanitized
}
