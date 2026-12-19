import { describe, expect, it } from 'vitest'
import {
  GoogleDriveClient,
  GoogleOAuth2Client,
  isMissingScopeError,
  isReauthError
} from '../../src/main/sync/driveClient'
import { GoogleDriveProvider } from '../../src/main/sync/providers/GoogleDriveProvider'
import { FakeGoogle, apiError } from '../support/google'

function connect(): {
  google: FakeGoogle
  auth: GoogleOAuth2Client
  drive: GoogleDriveClient
  provider: GoogleDriveProvider
} {
  const google = new FakeGoogle().install()
  const auth = new GoogleOAuth2Client('client', 'secret', 'era://oauth2callback')
  auth.setCredentials({ refresh_token: 'refresh-1' })
  const drive = new GoogleDriveClient(auth)
  const provider = new GoogleDriveProvider({
    getDriveClient: () => drive,
    isConnected: () => true
  })
  return { google, auth, drive, provider }
}

const tokenRequests = (google: FakeGoogle): number =>
  google.requests.filter((r) => r.url.pathname === '/token').length

describe('signing requests', () => {
  it('requests made at the same time share one token refresh', async () => {
    const { google, drive } = connect()
    await Promise.all([1, 2, 3].map(() => drive.files.list({ pageSize: 10 })))
    expect(tokenRequests(google)).toBe(1)
  })

  it('a rejected access token is replaced once and the request repeated', async () => {
    const { google, drive } = connect()
    await drive.files.list({})
    google.accessTokens.clear()
    await expect(drive.files.list({})).resolves.toBeDefined()
    expect(tokenRequests(google)).toBe(2)
  })

  it('a request that stays rejected fails instead of looping', async () => {
    const { google, drive } = connect()
    google.intercept = (r) =>
      r.url.hostname === 'www.googleapis.com' ? apiError(401, 'authError') : undefined
    await expect(drive.files.list({})).rejects.toMatchObject({ status: 401 })
    expect(google.requests.filter((r) => r.url.hostname === 'www.googleapis.com')).toHaveLength(2)
  })

  it('a revoked sign-in is noticed and not tried again', async () => {
    const { google, auth, drive } = connect()
    google.refreshTokens.clear()
    const error = await drive.files.list({}).catch((e: unknown) => e)
    expect(isReauthError(error)).toBe(true)
    expect(auth.reauthRequired).toBe(true)
    await expect(drive.files.list({})).rejects.toThrow('expired')
    expect(tokenRequests(google)).toBe(1)
  })

  it('a network failure does not look like a revoked sign-in', async () => {
    const { google, auth, drive } = connect()
    google.intercept = () => {
      throw new TypeError('fetch failed')
    }
    await expect(drive.files.list({})).rejects.toThrow('fetch failed')
    expect(auth.reauthRequired).toBe(false)
  })

  it('recognises a missing permission', async () => {
    const { google, drive } = connect()
    google.intercept = (r) =>
      r.url.pathname.startsWith('/drive') ? apiError(403, 'insufficientPermissions') : undefined
    expect(isMissingScopeError(await drive.files.list({}).catch((e: unknown) => e))).toBe(true)
  })
})

describe('files', () => {
  it('content survives upload and download byte by byte', async () => {
    const { drive } = connect()
    const bytes = Buffer.from(Array.from({ length: 2048 }, (_, i) => i % 256))
    const { data } = await drive.files.create({
      requestBody: { name: 'x' },
      media: { mimeType: 'application/gzip', body: bytes }
    })
    expect(await drive.files.download({ fileId: data.id! })).toEqual(bytes)
  })

  it('sync files keep their text and id when they are written again', async () => {
    const { google, provider } = connect()
    const text = JSON.stringify({ title: 'Prüfung 📚 \r\n--end' })
    const { fileId } = await provider.writeRemoteFile('goals.json', 'old')
    const again = await provider.writeRemoteFile('goals.json', text, fileId)
    expect(again.fileId).toBe(fileId)
    expect(google.files.size).toBe(1)
    expect(await provider.readRemoteFile('goals.json', fileId)).toBe(text)
  })

  it('deleting a file that is already gone succeeds', async () => {
    const { drive } = connect()
    await expect(drive.files.delete({ fileId: 'gone' })).resolves.toBeDefined()
  })

  it('lists every page', async () => {
    const { google, provider } = connect()
    google.pageLimit = 2
    for (let i = 0; i < 5; i++) google.add({ name: `f${i}.json` })
    const names = (await provider.listRemoteFiles()).map((f) => f.name)
    expect(names.sort()).toEqual(['f0.json', 'f1.json', 'f2.json', 'f3.json', 'f4.json'])
  })

  it('of two files with one name the newer is used, and the other removed once it is written', async () => {
    const { google, provider } = connect()
    const older = google.add({ name: 'goals.json' })
    const newer = google.add({ name: 'goals.json' })
    expect((await provider.listRemoteFiles()).map((f) => f.id)).toEqual([newer.id])
    // Listing reads only: the older copy may hold another device's entries
    expect(google.files.has(older.id)).toBe(true)
    await provider.writeRemoteFile('goals.json', '{}', newer.id)
    expect([...google.files.keys()]).toEqual([newer.id])
  })

  it('a missing connection is an error, never an empty folder', async () => {
    const provider = new GoogleDriveProvider({
      getDriveClient: () => null,
      isConnected: () => false
    })
    await expect(provider.listRemoteFiles()).rejects.toThrow('not initialized')
  })
})
