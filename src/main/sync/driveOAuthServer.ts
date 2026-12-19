import http from 'http'
import type { AddressInfo } from 'net'
import { randomBytes, createHash, timingSafeEqual } from 'crypto'
import { shell } from 'electron'
import { auth, DRIVE_SCOPES, SCOPE_APPDATA } from './driveClient'
import { GOOGLE_OAUTH, isGoogleOAuthConfigured } from '@shared/config'
import { logger } from '../platform/logger'

interface OAuthTokenSuccess {
  success: true
  refreshToken: string
}

interface OAuthTokenFailure {
  success: false
  error: string
}

type OAuthTokenResult = OAuthTokenSuccess | OAuthTokenFailure

const MISSING_SCOPE_ERROR =
  'era needs permission to store its own app data in Google Drive. Please connect again and leave that box checked.'

/** Google lets users uncheck scopes; sync cannot work without the app data scope. */
function lacksSyncScope(scope?: string): boolean {
  return scope !== undefined && !scope.split(' ').includes(SCOPE_APPDATA)
}

const LOOPBACK_HOST = '127.0.0.1'
const CALLBACK_PATH = '/oauth2callback'

/** Long enough for two-factor sign-in or a password manager. */
const SIGN_IN_TIMEOUT_MS = 15 * 60 * 1000
const SIGN_IN_TIMEOUT_ERROR = 'Google sign-in took too long. Please connect again.'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function statesMatch(expected: string, actual: string | null): boolean {
  if (!actual) return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(actual, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

function renderResultPage(title: string, message: string): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>',
    'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#111;color:#f5f5f5}',
    'main{max-width:420px;padding:32px;text-align:center}',
    'h1{font-size:20px;font-weight:600;margin:0 0 10px}',
    'p{font-size:14px;line-height:1.5;color:#a3a3a3;margin:0}',
    '</style>',
    '</head>',
    '<body><main>',
    `<h1>${escapeHtml(title)}</h1>`,
    `<p>${escapeHtml(message)}</p>`,
    '</main></body>',
    '</html>'
  ].join('')
}

function sendHtml(res: http.ServerResponse, status: number, title: string, message: string): void {
  const body = renderResultPage(title, message)
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'Referrer-Policy': 'no-referrer',
    Connection: 'close'
  })
  res.end(body)
}

export class DriveOAuthServer {
  private pendingCleanup: (() => void) | null = null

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

    return new Promise((resolve) => {
      let isCleanedUp = false
      let exchanging = false
      let timeoutTimer: NodeJS.Timeout | null = null
      let server: http.Server | null = null
      let redirectUri = ''
      const csrfState = randomBytes(32).toString('hex')
      const codeVerifier = randomBytes(32).toString('base64url')
      const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
      const oauth2Client = new auth.OAuth2(GOOGLE_OAUTH.clientId, GOOGLE_OAUTH.clientSecret)

      const finish = (result: OAuthTokenResult, forceClose = false): void => {
        if (isCleanedUp) return
        cleanup(forceClose)
        resolve(result)
      }

      const cleanup = (forceClose: boolean): void => {
        if (isCleanedUp) return
        isCleanedUp = true
        if (timeoutTimer) {
          clearTimeout(timeoutTimer)
          timeoutTimer = null
        }
        if (server) {
          const activeServer = server
          server = null
          activeServer.removeAllListeners('request')
          activeServer.close()
          if (forceClose) {
            activeServer.closeAllConnections?.()
          } else {
            activeServer.closeIdleConnections?.()
          }
        }
        if (this.pendingCleanup === cancel) {
          this.pendingCleanup = null
        }
      }

      // Whoever waits for this sign-in must hear that it was given up
      const cancel = (): void => {
        finish({ success: false, error: 'Sign-in was cancelled' }, true)
      }

      this.pendingCleanup = cancel

      const handleRequest = async (
        req: http.IncomingMessage,
        res: http.ServerResponse
      ): Promise<void> => {
        try {
          if (req.method !== 'GET' || !req.url) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' })
            res.end('Not found')
            return
          }

          const url = new URL(req.url, redirectUri)
          if (url.pathname !== CALLBACK_PATH) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' })
            res.end('Not found')
            return
          }

          const code = url.searchParams.get('code')
          const returnedState = url.searchParams.get('state')
          const errorParam = url.searchParams.get('error')
          const errorDesc = url.searchParams.get('error_description')

          // Ignore stray or forged loopback hits that do not carry this request's CSRF state
          if (!statesMatch(csrfState, returnedState)) {
            logger.warn('drive', 'Ignored a sign-in answer that does not belong to this request')
            sendHtml(
              res,
              400,
              'Sign-in ignored',
              'That response does not match the active sign-in request. You can close this tab.'
            )
            return
          }

          if (isCleanedUp) {
            sendHtml(
              res,
              400,
              'Sign-in stopped',
              'That sign-in request is no longer active. You can close this tab and try again in era.'
            )
            return
          }

          if (errorParam) {
            const errorMessage = errorDesc || errorParam
            sendHtml(
              res,
              400,
              'Google Drive not connected',
              'Sign-in was cancelled or declined. You can close this tab and return to era.'
            )
            finish({ success: false, error: errorMessage })
            return
          }

          if (!code) {
            sendHtml(
              res,
              400,
              'Google Drive not connected',
              'Google did not return a sign-in code. You can close this tab and try again in era.'
            )
            finish({ success: false, error: 'No code received' })
            return
          }

          if (exchanging) {
            sendHtml(
              res,
              409,
              'Sign-in in progress',
              'era is already completing this sign-in. You can close this tab.'
            )
            return
          }
          exchanging = true

          const { tokens } = await oauth2Client.getToken({
            code,
            codeVerifier,
            redirect_uri: redirectUri
          })
          if (isCleanedUp) {
            sendHtml(
              res,
              400,
              'Sign-in stopped',
              'That sign-in request is no longer active. You can close this tab and try again in era.'
            )
            return
          }

          if (lacksSyncScope(tokens.scope)) {
            sendHtml(
              res,
              400,
              'Permission required',
              'era needs permission to store its app data in Google Drive. Close this tab, connect again, and leave that box checked.'
            )
            finish({ success: false, error: MISSING_SCOPE_ERROR })
          } else if (tokens.refresh_token) {
            sendHtml(
              res,
              200,
              'Google Drive connected',
              'You can close this browser tab and return to era.'
            )
            finish({ success: true, refreshToken: tokens.refresh_token })
          } else {
            sendHtml(
              res,
              400,
              'Google Drive not connected',
              'Google did not return a lasting sign-in. Close this tab and connect again in era.'
            )
            finish({ success: false, error: 'No refresh token received' })
          }
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : String(err)
          if (!res.headersSent) {
            sendHtml(
              res,
              500,
              'Google Drive not connected',
              'Something went wrong while completing sign-in. Close this tab and try again in era.'
            )
          }
          finish({ success: false, error: message })
        }
      }

      const localServer = http.createServer((req, res) => {
        void handleRequest(req, res)
      })
      server = localServer

      localServer.once('error', (err) => {
        finish(
          { success: false, error: 'Failed to start local sign-in server: ' + err.message },
          true
        )
      })

      localServer.listen(0, LOOPBACK_HOST, () => {
        if (isCleanedUp) return
        const address = localServer.address() as AddressInfo | null
        if (!address || typeof address === 'string') {
          finish({ success: false, error: 'Failed to determine local sign-in server port' }, true)
          return
        }

        redirectUri = `http://${LOOPBACK_HOST}:${address.port}${CALLBACK_PATH}`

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
          finish({ success: false, error: 'Failed to open browser: ' + err.message }, true)
        })

        timeoutTimer = setTimeout(() => {
          finish({ success: false, error: SIGN_IN_TIMEOUT_ERROR }, true)
        }, SIGN_IN_TIMEOUT_MS)
      })
    })
  }
}
