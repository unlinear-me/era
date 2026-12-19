import { isDeviceSettingKey } from './settingsSanitizer'
import { canonicalStringify } from '../sync/syncUtils'

/**
 * Settings that hold one value per name. Each entry is a setting of its own, so devices can add,
 * change and remove entries independently; the newest change to each entry wins.
 */
export const ENTRY_SETTINGS = ['groupColors', 'createdGroups', 'customShortcuts'] as const
type EntrySetting = (typeof ENTRY_SETTINGS)[number]

export const GROUP_COLOR_PREFIX = 'groupColors.'

/** Group color tags are stored in lower case; other entry names are kept as they are. */
const entryName = (setting: EntrySetting, name: string): string =>
  setting === 'groupColors' ? name.trim().toLowerCase() : name

const isEntrySetting = (key: string): key is EntrySetting =>
  (ENTRY_SETTINGS as readonly string[]).includes(key)

/** Whether a flattened key is one entry of an entry setting, which may be removed. */
export function isEntryKey(key: string): boolean {
  return ENTRY_SETTINGS.some((setting) => key.startsWith(`${setting}.`))
}

/** The settings that are synced, with one entry per value that can win or lose on its own. */
export function flattenSettings(settings: object): Record<string, unknown> {
  const flat: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined || key === 'lastUpdated' || isDeviceSettingKey(key)) continue
    if (!isEntrySetting(key)) {
      flat[key] = value
    } else if (value && typeof value === 'object') {
      for (const [name, entry] of Object.entries(value)) {
        flat[`${key}.${entryName(key, name)}`] = entry
      }
    }
  }
  return flat
}

/** Reverses `flattenSettings`. Every entry setting is present, empty when it has no entries. */
export function unflattenSettings(flat: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = {}
  const entries = Object.fromEntries(
    ENTRY_SETTINGS.map((setting) => [setting, {} as Record<string, unknown>])
  )
  for (const [key, value] of Object.entries(flat)) {
    const setting = ENTRY_SETTINGS.find((s) => key.startsWith(`${s}.`))
    if (!setting) settings[key] = value
    else if (value !== undefined) entries[setting][key.slice(setting.length + 1)] = value
  }
  return { ...settings, ...entries }
}

/**
 * The flattened keys a change from `before` to `after` touches, entries removed from an entry
 * setting included (when `after` sets that setting).
 */
export function changedSettingKeys(before: object, after: object): string[] {
  const beforeFlat = flattenSettings(before)
  const afterFlat = flattenSettings(after)
  const same = (a: unknown, b: unknown): boolean => canonicalStringify(a) === canonicalStringify(b)
  const changed = Object.keys(afterFlat).filter((k) => !same(afterFlat[k], beforeFlat[k]))
  const replaced = ENTRY_SETTINGS.filter((s) => (after as Record<string, unknown>)[s] !== undefined)
  for (const key of Object.keys(beforeFlat)) {
    if (key in afterFlat) continue
    if (replaced.some((s) => key.startsWith(`${s}.`))) changed.push(key)
  }
  return changed
}
