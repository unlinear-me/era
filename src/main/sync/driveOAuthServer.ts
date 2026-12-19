import path from 'path'
import { randomBytes, createHash } from 'crypto'
import { EventEmitter } from 'events'
import { app, shell } from 'electron'
import { auth, DRIVE_SCOPES, SCOPE_APPDATA } from './driveClient'
import { GOOGLE_OAUTH, isGoogleOAuthConfigured } from '@shared/config'
import { logger } from '../platform/logger'
import { showNativeNotification } from '../platform/notifications'

interface OAuthTokenSuccess {
  success: true
  refreshToken: string
}

const MISSING_SCOPE_ERROR =
  'era needs permission to store its own app data in Google Drive. Please connect again and leave that box checked.'

/** Google lets users uncheck scopes; sync cannot work without the app data scope. */
function lacksSyncScope(scope?: string): boolean {
  return scope !== undefined && !scope.split(' ').includes(SCOPE_APPDATA)
}

interface OAuthTokenFailure {
  success: false
  error: string
}

type OAuthTokenResult = OAuthTokenSuccess | OAuthTokenFailure

const oauthCustomSchemeEvents = new EventEmitter()

/** Long enough for two-factor sign-in or a password manager. */
const SIGN_IN_TIMEOUT_MS = 15 * 60 * 1000
const SIGN_IN_TIMEOUT_ERROR = 'Google sign-in took too long. Please connect again.'
/** How long an answer to a timed-out sign-in is still recognized, to say why it did nothing. */
const LATE_ANSWER_MS = 30 * 60 * 1000

/** Tells the user when the browser answers a sign-in that has already timed out. */
function listenForLateAnswer(csrfState: string): void {
  const onLateCallback = (rawUrl: string): void => {
    try {
      if (new URL(rawUrl).searchParams.get('state') !== csrfState) return
    } catch {
      return
    }
    stop()
    showNativeNotification({
      kind: 'drive',
      title: 'Google Drive not connected',
      body: 'That sign-in took too long and was stopped. Open Settings and connect Google Drive again.'
    })
  }
  const timer = setTimeout(() => stop(), LATE_ANSWER_MS)
  const stop = (): void => {
    clearTimeout(timer)
    oauthCustomSchemeEvents.removeListener('callback', onLateCallback)
  }
  oauthCustomSchemeEvents.on('callback', onLateCallback)
}

export class DriveOAuthServer {
  private pendingCleanup: (() => void) | null = null

  public static registerProtocolClient(): void {
    if (!app || typeof app.setAsDefaultProtocolClient !== 'function') return
    const schemes = ['era']
    for (const scheme of schemes) {
      try {
        if (process.defaultApp || !app.isPackaged) {
          if (process.argv.length >= 2) {
            app.setAsDefaultProtocolClient(scheme, process.execPath, [
              path.resolve(process.argv[1])
            ])
          } else {
            app.setAsDefaultProtocolClient(scheme)
          }
        } else {
          app.setAsDefaultProtocolClient(scheme)
        }
      } catch (err) {
        logger.warn('drive', `Failed to register protocol client for "${scheme}":`, err)
      }
    }
  }

  public static handleCustomProtocolUrl(rawUrl: string): boolean {
    if (!rawUrl || typeof rawUrl !== 'string') return false
    try {
      const cleaned = rawUrl.trim().replace(/^["']|["']$/g, '')
      const parsed = new URL(cleaned)
      if (
        parsed.protocol === 'era:' &&
        (parsed.pathname.includes('oauth2callback') || parsed.host.includes('oauth2callback'))
      ) {
        oauthCustomSchemeEvents.emit('callback', cleaned)
        return true
      }
    } catch (err) {
      logger.warn('drive', 'Failed to parse custom protocol URL:', err)
    }
    return false
  }

  public close(): void {
    if (this.pendingCleanup) {
      this.pendingCleanup()
      this.pendingCleanup = null
    }
  }

  public async acquireToken(): Promise<OAuthTokenResult> {
    if (!isGoogleOAuthConfigured()) {
      return {
        success: false,
        error:
          'Google Drive cloud backup is not configured in this build. Cloud sync is optional; all your focus logs and tasks remain safely stored locally.'
      }
    }

    // Clean up any previously pending OAuth request if user re-triggers connect
    this.close()

    DriveOAuthServer.registerProtocolClient()

    return new Promise((resolve) => {
      let isCleanedUp = false
      let timeoutTimer: NodeJS.Timeout | null = null
      const csrfState = randomBytes(32).toString('hex')
      const codeVerifier = randomBytes(32).toString('base64url')
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
      const redirectUri = GOOGLE_OAUTH.redirectUri

      const oauth2Client = new auth.OAuth2(
        GOOGLE_OAUTH.clientId,
        GOOGLE_OAUTH.clientSecret,
        redirectUri
      )

      const cleanup = (): void => {
        if (isCleanedUp) return
        isCleanedUp = true
        if (timeoutTimer) {
          clearTimeout(timeoutTimer)
          timeoutTimer = null
        }
        oauthCustomSchemeEvents.removeListener('callback', onCallback)
        if (this.pendingCleanup === cancel) {
          this.pendingCleanup = null
        }
      }

      // Whoever waits for this sign-in must hear that it was given up
      const cancel = (): void => {
        if (isCleanedUp) return
        cleanup()
        resolve({ success: false, error: 'Sign-in was cancelled' })
      }

      this.pendingCleanup = cancel

      const onCallback = async (rawUrl: string): Promise<void> => {
        try {
          const url = new URL(rawUrl)
          const code = url.searchParams.get('code')
          const returnedState = url.searchParams.get('state')
          const errorParam = url.searchParams.get('error')
          const errorDesc = url.searchParams.get('error_description')

          // Any page can open an era:// link, so one that is not this request's answer is ignored
          if (returnedState !== csrfState) {
            logger.warn('drive', 'Ignored a sign-in answer that does not belong to this request')
            return
          }

          if (errorParam) {
            cleanup()
            resolve({ success: false, error: errorDesc || errorParam })
            return
          }

          if (code) {
            const { tokens } = await oauth2Client.getToken({
              code,
              codeVerifier,
              redirect_uri: redirectUri
            })
            if (lacksSyncScope(tokens.scope)) {
              cleanup()
              resolve({ success: false, error: MISSING_SCOPE_ERROR })
            } else if (tokens.refresh_token) {
              cleanup()
              resolve({ success: true, refreshToken: tokens.refresh_token })
            } else {
              cleanup()
              resolve({ success: false, error: 'No refresh token received' })
            }
          } else {
            cleanup()
            resolve({ success: false, error: 'No code received' })
          }
        } catch (err: unknown) {
          cleanup()
          const message = err instanceof Error ? err.message : String(err)
          resolve({ success: false, error: message })
        }
      }

      oauthCustomSchemeEvents.on('callback', onCallback)

      const authUrl = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        scope: DRIVE_SCOPES,
        prompt: 'consent',
        state: csrfState,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256'
      })

      shell.openExternal(authUrl).catch((err: Error) => {
        cleanup()
        resolve({ success: false, error: 'Failed to open browser: ' + err.message })
      })

      timeoutTimer = setTimeout(() => {
        cleanup()
        listenForLateAnswer(csrfState)
        resolve({ success: false, error: SIGN_IN_TIMEOUT_ERROR })
      }, SIGN_IN_TIMEOUT_MS)
    })
  }
}
