import { createHash, randomUUID } from 'crypto'
import { onTestFinished, vi } from 'vitest'

interface StoredFile {
  id: string
  name: string
  parents: string[]
  mimeType?: string
  appProperties?: Record<string, string>
  createdTime: string
  modifiedTime: string
  content: Buffer
}

export interface GoogleRequest {
  method: string
  url: URL
  headers: Record<string, string>
  body: Buffer
}

const ALL_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file'
].join(' ')

const json = (data: unknown, status = 200, headers?: Record<string, string>): Response =>
  new Response(JSON.stringify(data), { status, headers })

export const apiError = (status: number, reason: string): Response =>
  json({ error: { code: status, message: reason, errors: [{ reason }] } }, status)

/** Google's sign-in and Drive servers, as far as era uses them. */
export class FakeGoogle {
  public readonly files = new Map<string, StoredFile>()
  public readonly requests: GoogleRequest[] = []
  public refreshTokens = new Set(['refresh-1'])
  public accessTokens = new Set<string>()
  public scope = ALL_SCOPES
  /** What the sign-in page hands out; null leaves the refresh token out. */
  public issuedRefreshToken: string | null = 'refresh-1'
  /** Drive returns at most this many files per page, whatever was asked for. */
  public pageLimit = 1000
  /** The signed-in user's Drive id. */
  public permissionId = 'user-1'
  /** Answers a request instead of the server when it returns a response. */
  public intercept?: (request: GoogleRequest) => Response | undefined
  private uploads = new Map<string, Partial<StoredFile>>()
  private clock = Date.UTC(2026, 2, 10)

  /** Takes over fetch for the rest of the test; requests to this computer still go through. */
  public install(): this {
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input)
      if (url.hostname === '127.0.0.1') return realFetch(url, init)
      const request: GoogleRequest = {
        method: init.method ?? 'GET',
        url,
        headers: (init.headers ?? {}) as Record<string, string>,
        body: Buffer.from((init.body ?? '') as string | Uint8Array)
      }
      this.requests.push(request)
      return this.intercept?.(request) ?? this.answer(request)
    })
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    return this
  }

  public byName(name: string): StoredFile | undefined {
    return [...this.files.values()].find((f) => f.name === name)
  }

  public get backups(): StoredFile[] {
    return [...this.files.values()].filter((f) => f.appProperties?.eraBackup)
  }

  public add(file: Partial<StoredFile> & { name: string }): StoredFile {
    const time = new Date((this.clock += 1000)).toISOString()
    const stored: StoredFile = {
      id: randomUUID(),
      parents: ['appDataFolder'],
      createdTime: time,
      modifiedTime: time,
      content: Buffer.alloc(0),
      ...file
    }
    this.files.set(stored.id, stored)
    return stored
  }

  private answer(request: GoogleRequest): Response {
    const { url } = request
    if (url.hostname === 'oauth2.googleapis.com') return this.answerToken(request)

    const token = (request.headers.Authorization ?? '').replace('Bearer ', '')
    if (!this.accessTokens.has(token)) return apiError(401, 'authError')

    if (url.pathname === '/drive/v3/about')
      return json({ user: { permissionId: this.permissionId } })
    const match = url.pathname.match(/^(\/upload)?\/drive\/v3\/files(?:\/(.+))?$/)
    if (!match) throw new Error(`Unexpected request to ${url}`)
    const [, isUpload, fileId] = match
    if (isUpload) return this.answerUpload(request, fileId)
    if (request.method === 'POST') {
      return json(this.describe(this.add(JSON.parse(request.body.toString()))))
    }
    if (!fileId) return this.list(url)
    const file = this.files.get(decodeURIComponent(fileId))
    if (!file) return apiError(404, 'notFound')
    if (request.method === 'DELETE') {
      this.files.delete(file.id)
      return new Response(null, { status: 204 })
    }
    return new Response(new Uint8Array(file.content))
  }

  private answerToken({ url, body }: GoogleRequest): Response {
    const params = new URLSearchParams(body.toString())
    if (url.pathname === '/revoke') {
      this.refreshTokens.delete(params.get('token') ?? '')
      return json({})
    }
    const isRefresh = params.get('grant_type') === 'refresh_token'
    if (isRefresh && !this.refreshTokens.has(params.get('refresh_token') ?? '')) {
      return json({ error: 'invalid_grant' }, 400)
    }
    const access_token = randomUUID()
    this.accessTokens.add(access_token)
    if (!isRefresh && this.issuedRefreshToken) this.refreshTokens.add(this.issuedRefreshToken)
    return json({
      access_token,
      expires_in: 3600,
      scope: this.scope,
      refresh_token: isRefresh ? undefined : (this.issuedRefreshToken ?? undefined)
    })
  }

  private answerUpload({ method, url, headers, body }: GoogleRequest, fileId?: string): Response {
    const session = url.searchParams.get('session')
    if (session) {
      const metadata = this.uploads.get(session) as StoredFile
      return json(this.describe(this.add({ ...metadata, content: body })))
    }
    if (url.searchParams.get('uploadType') === 'resumable') {
      const id = randomUUID()
      this.uploads.set(id, JSON.parse(body.toString()))
      url.searchParams.set('session', id)
      return json({}, 200, { location: url.toString() })
    }
    if (method === 'PATCH') {
      const file = this.files.get(decodeURIComponent(fileId ?? ''))
      if (!file) return apiError(404, 'notFound')
      file.content = body
      file.modifiedTime = new Date((this.clock += 1000)).toISOString()
      return json(this.describe(file))
    }
    // multipart: the metadata part, then the content part
    const boundary = headers['Content-Type'].split('boundary=')[1]
    const [, first, second] = body.toString('latin1').split(`--${boundary}`)
    const payload = (part: string): Buffer =>
      Buffer.from(part.slice(part.indexOf('\r\n\r\n') + 4, -2), 'latin1')
    const metadata = JSON.parse(payload(first).toString()) as StoredFile
    return json(this.describe(this.add({ ...metadata, content: payload(second) })))
  }

  private list(url: URL): Response {
    const query = url.searchParams.get('q') ?? ''
    const key = query.match(/key='(\w+)'/)?.[1]
    const found = [...this.files.values()]
      .filter((f) => (key ? Boolean(f.appProperties?.[key]) : f.parents.includes('appDataFolder')))
      .sort((a, b) => (a.createdTime < b.createdTime ? 1 : -1))
    const start = Number(url.searchParams.get('pageToken') ?? 0)
    const end = start + Math.min(this.pageLimit, Number(url.searchParams.get('pageSize') ?? 100))
    return json({
      files: found.slice(start, end).map((f) => this.describe(f)),
      nextPageToken: end < found.length ? String(end) : undefined
    })
  }

  private describe({ content, ...file }: StoredFile): object {
    const md5Checksum = createHash('md5').update(content).digest('hex')
    return { ...file, md5Checksum, size: String(content.length) }
  }
}
