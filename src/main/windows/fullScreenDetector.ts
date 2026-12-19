import { logger } from '../platform/logger'

/** Windows' QUERY_USER_NOTIFICATION_STATE values that mean something fills the screen. */
const QUNS_BUSY = 2 // a full-screen app is running, or presentation settings are on
const QUNS_RUNNING_D3D_FULL_SCREEN = 3 // a full-screen (exclusive mode) game
const QUNS_PRESENTATION_MODE = 4
const QUNS_APP = 7 // a Store app in full screen
const FULL_SCREEN_STATES = new Set([
  QUNS_BUSY,
  QUNS_RUNNING_D3D_FULL_SCREEN,
  QUNS_PRESENTATION_MODE,
  QUNS_APP
])

type QueryState = () => number | null

let query: QueryState | null = null
let loading: Promise<void> | null = null

/**
 * Loads the Windows check once. koffi is imported only here and only on Windows, so other
 * platforms never load its native code. Without it, nothing counts as full screen.
 */
export function loadFullScreenDetector(): Promise<void> {
  if (process.platform !== 'win32') return Promise.resolve()
  loading ??= import('koffi')
    .then(({ default: koffi }) => {
      const shell32 = koffi.load('shell32.dll')
      const fn = shell32.func('long __stdcall SHQueryUserNotificationState(_Out_ int *pquns)') as (
        out: number[]
      ) => number
      query = () => {
        const out = [0]
        return fn(out) === 0 ? out[0] : null
      }
    })
    .catch((err) => {
      logger.warn('main:widget', 'Full-screen detection is unavailable:', err)
    })
  return loading
}

/** True while another app fills the screen: a video, a game or a presentation. */
export function isOtherAppFullScreen(): boolean {
  if (!query) return false
  try {
    const state = query()
    return state !== null && FULL_SCREEN_STATES.has(state)
  } catch (err) {
    logger.debug('main:widget', 'SHQueryUserNotificationState failed:', err)
    return false
  }
}
