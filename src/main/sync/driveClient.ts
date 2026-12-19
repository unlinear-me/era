import { logger } from '../platform/logger'

export const SCOPE_APPDATA = 'https://www.googleapis.com/auth/drive.appdata'
export const SCOPE_FILE = 'https://www.googleapis.com/auth/drive.file'
/** appdata holds the hidden sync files, drive.file the visible backups this app creates. */
export const DRIVE_SCOPES = [SCOPE_APPDATA, SCOPE_FILE]

const REQUEST_TIMEOUT_MS = 60_000
const TRANSFER_TIMEOUT_MS = 10 * 60_000
const FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const ABOUT_URL = 'https://www.googleapis.com/drive/v3/about'

interface DriveFile {
  id?: string | null
  name?: string | null
  modifiedTime?: string | null
  createdTime?: string | null
  parents?: string[] | null
  mimeType?: string | null
  md5Checksum?: string | null
  size?: string | number | null
  appProperties?: Record<string, string> | null
}

interface DriveFileListResult {
  data: {
    files: DriveFile[]
    nextPageToken?: string | null
  }
}

interface DriveFileResult {
  data: DriveFile
}

interface DriveTextResult {
  data: string
}

/** A failed Google API call. `reason` is Google's machine readable error, when there is one. */
class DriveApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason?: string
  ) {
    super(message)
    this.name = 'DriveApiError'
  }
}

/** The stored sign-in no longer works; only reconnecting helps. */
export function isReauthError(err: unknown): boolean {
  return err instanceof DriveApiError && err.reason === 'invalid_grant'
}

/** The user has not granted a scope this call needs. */
export function isMissingScopeError(err: unknown): boolean {
  return (
    err instanceof DriveApiError &&
    err.status === 403 &&
    (err.reason === 'insufficientPermissions' ||
      err.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' ||
      /insufficient.*scope/i.test(err.message))
  )
}

async function toApiError(label: string, res: Response): Promise<DriveApiError> {
  const text = await res.text().catch(() => '')
  let reason: string | undefined
  try {
    const { error } = JSON.parse(text) as {
      error?: string | { errors?: { reason?: string }[]; details?: { reason?: string }[] }
    }
    reason =
      typeof error === 'string'
        ? error
        : (error?.errors?.[0]?.reason ?? error?.details?.[0]?.reason)
  } catch {
    // Not JSON: the status is all there is
  }
  return new DriveApiError(`${label}: ${res.status} ${text}`, res.status, reason)
}

export class GoogleOAuth2Client {
  public clientId: string
  public clientSecret: string
  public redirectUri: string
  /** Scopes of the current access token; null until Google has reported them. */
  public grantedScopes: Set<string> | null = null
  /** Google rejected the refresh token. */
  public reauthRequired = false
  private refreshToken?: string
  private accessToken?: string
  private tokenExpiresAt = 0
  private refreshing: Promise<string> | null = null

  constructor(clientId?: string, clientSecret?: string, redirectUri?: string) {
    this.clientId = clientId || ''
    this.clientSecret = clientSecret || ''
    this.redirectUri = redirectUri || ''
  }

  public setCredentials(credentials: {
    refresh_token?: string
    access_token?: string
    expiry_date?: number
  }): void {
    if (credentials.refresh_token) this.refreshToken = credentials.refresh_token
    if (credentials.access_token) this.accessToken = credentials.access_token
    if (credentials.expiry_date) this.tokenExpiresAt = credentials.expiry_date
  }

  public generateAuthUrl(opts: {
    access_type?: string
    scope?: string | string[]
    prompt?: string
    state?: string
    redirect_uri?: string
    code_challenge?: string
    code_challenge_method?: string
  }): string {
    const params = new URLSearchParams()
    params.set('client_id', this.clientId)
    params.set('redirect_uri', opts.redirect_uri || this.redirectUri)
    params.set('response_type', 'code')
    if (opts.scope) {
      params.set('scope', Array.isArray(opts.scope) ? opts.scope.join(' ') : opts.scope)
    }
    if (opts.access_type) params.set('access_type', opts.access_type)
    if (opts.prompt) params.set('prompt', opts.prompt)
    if (opts.state) params.set('state', opts.state)
    if (opts.code_challenge) params.set('code_challenge', opts.code_challenge)
    if (opts.code_challenge_method) params.set('code_challenge_method', opts.code_challenge_method)
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  }

  public async getToken(opts: {
    code: string
    codeVerifier?: string
    redirect_uri?: string
  }): Promise<{
    tokens: {
      refresh_token?: string
      access_token?: string
      expiry_date?: number
      scope?: string
    }
    res: unknown
  }> {
    const body = this.tokenRequestBody()
    body.set('code', opts.code)
    body.set('grant_type', 'authorization_code')
    body.set('redirect_uri', opts.redirect_uri || this.redirectUri)
    if (opts.codeVerifier) {
      body.set('code_verifier', opts.codeVerifier)
    }

    const res = await this.postToken(body)
    if (!res.ok) throw await toApiError('Failed to exchange auth code', res)

    const data = (await res.json()) as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
      scope?: string
    }

    const tokens = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expiry_date: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined,
      scope: data.scope
    }

    this.setCredentials(tokens)
    this.recordScopes(data.scope)
    return { tokens, res: null }
  }

  public async getValidAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt - 60000) {
      return this.accessToken
    }
    this.refreshing ??= this.refreshAccessToken().finally(() => {
      this.refreshing = null
    })
    return this.refreshing
  }

  /** Forces a refresh before the next call, after the API rejected `token`. */
  public invalidateAccessToken(token: string): void {
    if (this.accessToken === token) this.accessToken = undefined
  }

  public async revokeToken(token?: string): Promise<void> {
    const targetToken = token || this.refreshToken || this.accessToken
    if (!targetToken) return
    const body = new URLSearchParams()
    body.set('token', targetToken)
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    }).catch((err) => {
      logger.warn('drive:client', 'Failed to revoke token on OAuth endpoint:', err)
    })
  }

  private async refreshAccessToken(): Promise<string> {
    if (!this.refreshToken) {
      throw new Error('No refresh token available to refresh access token')
    }
    if (this.reauthRequired) {
      throw new DriveApiError('Google Drive access has expired', 400, 'invalid_grant')
    }

    const body = this.tokenRequestBody()
    body.set('refresh_token', this.refreshToken)
    body.set('grant_type', 'refresh_token')

    const res = await this.postToken(body)
    if (!res.ok) {
      const err = await toApiError('Failed to refresh access token', res)
      if (isReauthError(err)) this.reauthRequired = true
      throw err
    }

    const data = (await res.json()) as {
      access_token: string
      expires_in: number
      scope?: string
    }
    this.accessToken = data.access_token
    this.tokenExpiresAt = Date.now() + data.expires_in * 1000
    this.recordScopes(data.scope)
    return this.accessToken
  }

  private recordScopes(scope?: string): void {
    if (scope) this.grantedScopes = new Set(scope.split(' '))
  }

  private tokenRequestBody(): URLSearchParams {
    const body = new URLSearchParams()
    body.set('client_id', this.clientId)
    if (this.clientSecret) body.set('client_secret', this.clientSecret)
    return body
  }

  private postToken(body: URLSearchParams): Promise<Response> {
    return fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  }
}

function toBody(body: unknown): string | Buffer {
  if (Buffer.isBuffer(body) || typeof body === 'string') return body
  return JSON.stringify(body ?? {})
}

function withParams(base: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, String(v))
  return url.toString()
}

const fileUrl = (base: string, fileId: string): string => `${base}/${encodeURIComponent(fileId)}`

export class GoogleDriveClient {
  private authClient: GoogleOAuth2Client

  constructor(authClient: GoogleOAuth2Client) {
    this.authClient = authClient
  }

  /** Sends an authorized request, refreshing the token once when the API rejects it. */
  private async request(
    label: string,
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {},
    opts: { timeoutMs?: number; allowStatus?: number; signal?: AbortSignal } = {}
  ): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      const token = await this.authClient.getValidAccessToken()
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS)
      const res = await fetch(url, {
        method: init.method,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
        body: init.body as unknown as BodyInit | undefined,
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout
      })
      if (res.status === 401 && attempt === 1) {
        this.authClient.invalidateAccessToken(token)
        continue
      }
      if (!res.ok && res.status !== opts.allowStatus) throw await toApiError(label, res)
      return res
    }
  }

  public about = {
    /** The signed-in user's id, the same on every device and for every sign-in to the account. */
    getPermissionId: async (): Promise<string> => {
      const res = await this.request(
        'Drive about error',
        withParams(ABOUT_URL, { fields: 'user(permissionId)' })
      )
      const data = (await res.json()) as { user?: { permissionId?: string } }
      const id = data.user?.permissionId
      if (!id) throw new Error('Google Drive did not report the account id')
      return id
    }
  }

  public files = {
    list: async (params: {
      spaces?: string
      fields?: string
      pageSize?: number
      q?: string
      orderBy?: string
      pageToken?: string
    }): Promise<DriveFileListResult> => {
      const res = await this.request('Drive list error', withParams(FILES_URL, params))
      const data = (await res.json()) as { files?: DriveFile[]; nextPageToken?: string }
      return { data: { files: data.files || [], nextPageToken: data.nextPageToken || null } }
    },

    /** Reads a file as text. `signal` stops the download too, not only the request. */
    get: async (
      params: { fileId: string; alt?: string },
      opts: { signal?: AbortSignal } = {}
    ): Promise<DriveTextResult> => {
      const url = withParams(fileUrl(FILES_URL, params.fileId), { alt: params.alt })
      const res = await this.request('Drive get error', url, {}, { signal: opts.signal })
      return { data: await res.text() }
    },

    /** Downloads a file's content without decoding it as text. */
    download: async (params: { fileId: string }): Promise<Buffer> => {
      const url = withParams(fileUrl(FILES_URL, params.fileId), { alt: 'media' })
      const opts = { timeoutMs: TRANSFER_TIMEOUT_MS }
      const res = await this.request('Drive download error', url, {}, opts)
      return Buffer.from(await res.arrayBuffer())
    },

    create: async (params: {
      requestBody?: { name?: string; parents?: string[] }
      media?: { mimeType?: string; body?: string | unknown }
      fields?: string
    }): Promise<DriveFileResult> => {
      const metadata = params.requestBody || {}
      const content = toBody(params.media?.body)
      const mime =
        params.media?.mimeType ||
        (Buffer.isBuffer(content) ? 'application/octet-stream' : 'application/json')

      const boundary = '-------314159265358979323846'
      const body = Buffer.concat([
        Buffer.from(
          `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`
        ),
        Buffer.isBuffer(content) ? content : Buffer.from(content),
        Buffer.from(`\r\n--${boundary}--\r\n`)
      ])

      const url = withParams(UPLOAD_URL, { uploadType: 'multipart', fields: params.fields })
      const res = await this.request('Drive create error', url, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body
      })
      return { data: (await res.json()) as DriveFile }
    },

    /** Creates a file without content, such as a folder. */
    createMetadata: async (params: {
      requestBody: DriveFile
      fields?: string
    }): Promise<DriveFileResult> => {
      const url = withParams(FILES_URL, { fields: params.fields })
      const res = await this.request('Drive create error', url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(params.requestBody)
      })
      return { data: (await res.json()) as DriveFile }
    },

    /** Creates a file of any size; multipart uploads are limited to 5 MB. */
    createResumable: async (params: {
      requestBody: DriveFile
      media: { mimeType: string; body: Buffer }
      fields?: string
    }): Promise<DriveFileResult> => {
      const url = withParams(UPLOAD_URL, { uploadType: 'resumable', fields: params.fields })
      const start = await this.request('Drive upload error', url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': params.media.mimeType,
          'X-Upload-Content-Length': String(params.media.body.length)
        },
        body: JSON.stringify(params.requestBody)
      })
      const session = start.headers.get('location')
      if (!session) throw new Error('Drive upload error: no upload session returned')
      const res = await this.request(
        'Drive upload error',
        session,
        {
          method: 'PUT',
          headers: { 'Content-Type': params.media.mimeType },
          body: params.media.body
        },
        { timeoutMs: TRANSFER_TIMEOUT_MS }
      )
      return { data: (await res.json()) as DriveFile }
    },

    update: async (params: {
      fileId: string
      media?: { mimeType?: string; body?: string | unknown }
      fields?: string
    }): Promise<DriveFileResult> => {
      const content = toBody(params.media?.body)
      const mime =
        params.media?.mimeType ||
        (Buffer.isBuffer(content) ? 'application/octet-stream' : 'application/json')
      const url = withParams(fileUrl(UPLOAD_URL, params.fileId), {
        uploadType: 'media',
        fields: params.fields
      })
      const res = await this.request('Drive update error', url, {
        method: 'PATCH',
        headers: { 'Content-Type': mime },
        body: content
      })
      return { data: (await res.json()) as DriveFile }
    },

    delete: async (params: { fileId: string }): Promise<{ data: Record<string, never> }> => {
      const url = fileUrl(FILES_URL, params.fileId)
      await this.request('Drive delete error', url, { method: 'DELETE' }, { allowStatus: 404 })
      return { data: {} }
    }
  }
}

export const auth = {
  OAuth2: GoogleOAuth2Client
}

export function drive(options: { version: 'v3'; auth: GoogleOAuth2Client }): GoogleDriveClient {
  return new GoogleDriveClient(options.auth)
}

// eslint-disable-next-line @typescript-eslint/no-namespace
export namespace drive_v3 {
  export type Drive = GoogleDriveClient
  export type Schema$File = DriveFile
}
