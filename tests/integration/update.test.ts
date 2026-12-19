import { createHash, generateKeyPairSync, sign } from 'crypto'
import { EventEmitter } from 'events'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  UpdateService,
  type UpdateServiceDependencies
} from '../../src/main/services/UpdateService'
import { compareSemver, findMatchingAsset } from '../../src/main/services/updateReleaseUtils'
import type { GitHubAsset } from '../../src/main/services/updateTypes'
import { signedMessage } from '../../src/main/services/updateVerification'
import { openData, tempDir } from '../support/device'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const KEY = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const VERSION = '1.1.0'
const NAME = 'era-Setup-1.1.0.exe'
const BASE = `https://github.com/unlinear-me/era/releases/download/v${VERSION}`
// Larger than a write stream's buffer, so the download waits for the disk to catch up
const installer = Buffer.from('installer '.repeat(20_000))

const asset = (name: string, content: Buffer | string): GitHubAsset => ({
  name,
  browser_download_url: `${BASE}/${name}`,
  size: content.length
})

/** A published release; tests change it to what an attacker or a mistake would. */
function makeRelease(name = NAME): {
  tag_name: string
  published_at: string
  html_url: string
  assets: GitHubAsset[]
  content: Record<string, Buffer | string>
} {
  const sha512 = createHash('sha512').update(installer).digest('hex')
  const signature = sign(null, signedMessage(VERSION, name, sha512), privateKey).toString('base64')
  const digest = `sha256:${createHash('sha256').update(installer).digest('hex')}`
  return {
    tag_name: `v${VERSION}`,
    published_at: '2026-03-10T00:00:00Z',
    html_url: 'https://github.com/unlinear-me/era/releases',
    assets: [{ ...asset(name, installer), digest }, asset(`${name}.sig`, signature)],
    content: { [name]: installer, [`${name}.sig`]: signature }
  }
}

let release: ReturnType<typeof makeRelease>
let dir: string
let spawned: string[][]
let spawnedEnv: Array<NodeJS.ProcessEnv | undefined>
let downloads: string[]

beforeEach(() => {
  release = makeRelease()
  dir = tempDir()
  spawned = []
  spawnedEnv = []
  downloads = []
})

function makeService(overrides: Partial<UpdateServiceDependencies> = {}): {
  service: UpdateService
  quitApp: ReturnType<typeof vi.fn>
  prepareForExit: ReturnType<typeof vi.fn>
} {
  const quitApp = vi.fn()
  const prepareForExit = vi.fn()
  const service = new UpdateService({
    settingsRepo: openData().settingsRepo,
    currentVersion: '1.0.0',
    userDataPath: dir,
    platform: 'win32',
    isPortable: false,
    publicKey: KEY,
    quitApp,
    prepareForExit,
    fetchFn: (async (input: string) => {
      if (new URL(input).origin === 'https://api.github.com') return Response.json(release)
      downloads.push(input)
      const content = release.content[input.split('/').pop()!]
      return new Response(typeof content === 'string' ? content : new Uint8Array(content))
    }) as typeof fetch,
    spawnProcess: ((command: string, args: string[], options?: { env?: NodeJS.ProcessEnv }) => {
      spawned.push([command, ...args])
      spawnedEnv.push(options?.env)
      const child = Object.assign(new EventEmitter(), { unref: () => undefined })
      setImmediate(() => child.emit('spawn'))
      return child
    }) as unknown as UpdateServiceDependencies['spawnProcess'],
    ...overrides
  })
  return { service, quitApp, prepareForExit }
}

const updatesDir = (): string[] =>
  existsSync(join(dir, 'updates')) ? readdirSync(join(dir, 'updates')) : []

describe('checking', () => {
  it.each([
    ['v1.1.0', 'available'],
    ['v1.0.0', 'not-available'],
    ['v0.9.9', 'not-available'],
    ['v1.0.0-beta.1', 'not-available'],
    ['nonsense', 'not-available']
  ])('a release %s is %s', async (tag, status) => {
    release.tag_name = tag
    expect((await makeService().service.checkForUpdates()).status).toBe(status)
  })

  it('refuses a download from another place', async () => {
    release.assets[0].browser_download_url = 'https://evil.test/era-Setup.exe'
    const { service } = makeService()
    expect((await service.checkForUpdates()).status).toBe('error')
    expect(await service.downloadUpdate()).toBe(false)
    expect(downloads).toEqual([])
  })

  it('compares versions by number', () => {
    expect(compareSemver('1.10.0', '1.9.0')).toBe(1)
    expect(compareSemver('1.0.0', '1.0.0-beta')).toBe(1)
    expect(compareSemver('1.0.0-beta.10', '1.0.0-beta.9')).toBe(1)
    expect(compareSemver('1.0.0-beta.2', '1.0.0-beta.11')).toBe(-1)
    expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
    expect(compareSemver('1.0.0-1', '1.0.0-alpha')).toBe(-1)
    expect(compareSemver('v2.0.0', '2.0.0')).toBe(0)
  })

  it('picks the file for this system', () => {
    const names = ['era-Setup.exe.sig', 'era-Portable.exe', 'era-Setup.exe', 'era.dmg']
    const assets = names.map((n) => asset(n, ''))
    const pick = (platform: NodeJS.Platform, portable = false): string | undefined =>
      findMatchingAsset(assets, platform, portable)?.name
    expect(pick('win32')).toBe('era-Setup.exe')
    expect(pick('win32', true)).toBe('era-Portable.exe')
    expect(pick('darwin')).toBe('era.dmg')
    expect(pick('linux')).toBeUndefined()
    // The installer is no replacement for the portable file
    expect(findMatchingAsset(assets.slice(2), 'win32', true)).toBeNull()
  })

  it('picks the build for this CPU', () => {
    const names = ['era-Setup-arm64.exe', 'era-Setup.exe', 'era-arm64.dmg', 'era-x64.dmg']
    const assets = names.map((n) => asset(n, ''))
    const pick = (platform: NodeJS.Platform, arch: string): string | undefined =>
      findMatchingAsset(assets, platform, false, arch)?.name
    expect(pick('win32', 'x64')).toBe('era-Setup.exe')
    expect(pick('win32', 'arm64')).toBe('era-Setup-arm64.exe')
    expect(pick('darwin', 'x64')).toBe('era-x64.dmg')
    expect(pick('darwin', 'arm64')).toBe('era-arm64.dmg')
    expect(findMatchingAsset([asset('era-arm64.AppImage', '')], 'linux', false, 'x64')).toBeNull()
    expect(
      findMatchingAsset([asset('era-x86_64.AppImage', '')], 'linux', false, 'x64')
    ).toBeTruthy()
  })
})

describe('downloading', () => {
  it('keeps a file that is complete and signed', async () => {
    const { service } = makeService()
    await service.checkForUpdates()
    expect(await service.downloadUpdate()).toBe(true)
    expect(service.getState()).toMatchObject({ status: 'downloaded', progress: { percent: 100 } })
    expect(updatesDir()).toEqual([NAME])
  })

  it.each<[string, () => void, string]>([
    [
      'changed content',
      () => (release.content[NAME] = Buffer.from('x'.repeat(installer.length))),
      'Checksum mismatch'
    ],
    [
      'a truncated file',
      () => (release.content[NAME] = installer.subarray(0, 50)),
      'Size mismatch'
    ],
    [
      'endless content',
      () => (release.content[NAME] = Buffer.concat([installer, installer])),
      'larger than'
    ],
    ['no signature', () => void release.assets.pop(), 'not signed'],
    [
      'a wrong signature',
      () => (release.content[`${NAME}.sig`] = Buffer.alloc(64).toString('base64')),
      'signature is not valid'
    ]
  ])('rejects %s and leaves nothing behind', async (_, tamper, message) => {
    tamper()
    const { service } = makeService()
    await service.checkForUpdates()
    expect(await service.downloadUpdate()).toBe(false)
    expect(service.getState().error).toContain(message)
    expect(updatesDir()).toEqual([])
    expect(await service.installUpdate()).toBe(false)
    expect(spawned).toEqual([])
  })

  /** A server that sends the first bytes and then waits. */
  function stall(): { fetchFn: typeof fetch; isStalled: () => boolean } {
    let calls = 0
    const normal = makeService().service['deps'].fetchFn!
    const fetchFn = (async (input: string, init?: RequestInit) => {
      if (!input.endsWith(NAME) || calls++ > 0) return normal(input, init)
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(installer.subarray(0, 100)))
          init?.signal?.addEventListener('abort', () => controller.error(new Error('aborted')))
        }
      })
      return new Response(body)
    }) as typeof fetch
    return { fetchFn, isStalled: () => calls > 0 }
  }

  it('can be cancelled', async () => {
    const { fetchFn, isStalled } = stall()
    const { service } = makeService({ fetchFn })
    await service.checkForUpdates()
    const download = service.downloadUpdate()
    await expect.poll(isStalled).toBe(true)
    expect(await service.cancelDownload()).toBe(true)
    expect(await download).toBe(false)
    expect(service.getState()).toMatchObject({ status: 'available', error: null })
    expect(updatesDir()).toEqual([])
  })

  it('can be started again right after it was cancelled', async () => {
    const { fetchFn, isStalled } = stall()
    const { service } = makeService({ fetchFn })
    await service.checkForUpdates()
    const first = service.downloadUpdate()
    await expect.poll(isStalled).toBe(true)
    await service.cancelDownload()
    const second = service.downloadUpdate()
    expect(await first).toBe(false)
    expect(service.getState().status).toBe('downloading')
    expect(await second).toBe(true)
    expect(service.getState().status).toBe('downloaded')
    expect(updatesDir()).toEqual([NAME])
  })

  it('is left alone when the cache is cleaned meanwhile', async () => {
    const { fetchFn, isStalled } = stall()
    const { service } = makeService({ fetchFn })
    await service.checkForUpdates()
    const download = service.downloadUpdate()
    await expect.poll(isStalled).toBe(true)
    await expect.poll(() => updatesDir().length).toBe(1)
    service.cleanOldVersions()
    expect(updatesDir()).toHaveLength(1)
    await service.cancelDownload()
    await download
  })

  it('a later failed check does not take the finished download away', async () => {
    let online = true
    const normal = makeService().service['deps'].fetchFn!
    const { service } = makeService({
      fetchFn: ((input: string) =>
        online ? normal(input) : Promise.reject(new Error('offline'))) as typeof fetch
    })
    await service.checkForUpdates()
    await service.downloadUpdate()
    online = false
    expect((await service.checkForUpdates()).status).toBe('downloaded')
  })
})

describe('installing', () => {
  async function downloaded(
    overrides?: Partial<UpdateServiceDependencies>
  ): Promise<ReturnType<typeof makeService>> {
    const made = makeService(overrides)
    await made.service.checkForUpdates()
    await made.service.downloadUpdate()
    return made
  }

  it('starts the installer, then closes the app', async () => {
    const { service, quitApp, prepareForExit } = await downloaded()
    expect(await service.installUpdate({ silent: true })).toBe(true)
    expect(spawned).toEqual([[join(dir, 'updates', NAME), '/S']])
    expect(prepareForExit).toHaveBeenCalledOnce()
    await expect.poll(() => quitApp.mock.calls.length).toBe(1)
  })

  describe('on a Mac, from a .zip', () => {
    const ZIP = 'era-1.1.0-mac.zip'
    const unpacking = (
      command: string,
      args: string[],
      options?: { env?: NodeJS.ProcessEnv }
    ): EventEmitter => {
      spawned.push([command, ...args])
      spawnedEnv.push(options?.env)
      // ditto unpacks into its last argument
      if (command === 'ditto') mkdirSync(join(args[3], 'era.app'), { recursive: true })
      const child = Object.assign(new EventEmitter(), { unref: () => undefined })
      setImmediate(() => {
        child.emit('spawn')
        child.emit('close', 0)
      })
      return child
    }

    it('swaps the app in place once era has exited, then opens it', async () => {
      release = makeRelease(ZIP)
      const bundle = join(dir, 'Applications', 'era.app')
      mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
      const { service, quitApp } = await downloaded({
        platform: 'darwin',
        execPath: `${bundle}/Contents/MacOS/era`,
        spawnProcess: unpacking as unknown as UpdateServiceDependencies['spawnProcess']
      })
      expect(await service.installUpdate()).toBe(true)
      const staged = join(dir, 'updates', 'staged')
      expect(spawned[0]).toEqual(['ditto', '-x', '-k', join(dir, 'updates', ZIP), staged])
      expect(spawned[1].slice(0, 2)).toEqual(['sh', '-c'])
      expect(spawned[1]).toHaveLength(3)
      expect(spawnedEnv[1]).toMatchObject({
        ERA_UPDATE_PID: String(process.pid),
        ERA_UPDATE_FILE: join(staged, 'era.app'),
        ERA_UPDATE_TARGET: bundle,
        ERA_UPDATE_STAGED: staged
      })
      await expect.poll(() => quitApp.mock.calls.length).toBe(1)
    })

    it('keeps era running when its app cannot be replaced', async () => {
      release = makeRelease(ZIP)
      const { service, quitApp, prepareForExit } = await downloaded({
        platform: 'darwin',
        execPath: '/private/var/folders/x/AppTranslocation/1/d/era.app/Contents/MacOS/era',
        spawnProcess: unpacking as unknown as UpdateServiceDependencies['spawnProcess']
      })
      // Shown in Finder for the user to move into place
      expect(await service.installUpdate()).toBe(true)
      expect(service.getState().status).toBe('downloaded')
      expect(spawned).toEqual([])
      expect(prepareForExit).not.toHaveBeenCalled()
      expect(quitApp).not.toHaveBeenCalled()
    })
  })

  it('refuses a file that was replaced after the download', async () => {
    const { service, prepareForExit } = await downloaded()
    writeFileSync(join(dir, 'updates', NAME), 'malware')
    expect(await service.installUpdate()).toBe(false)
    expect(spawned).toEqual([])
    expect(prepareForExit).not.toHaveBeenCalled()
    expect(updatesDir()).toEqual([])
  })

  it('the app keeps running when the installer cannot be started', async () => {
    const { service, quitApp, prepareForExit } = await downloaded({
      spawnProcess: (() => {
        const child = new EventEmitter()
        setImmediate(() => child.emit('error', new Error('blocked by antivirus')))
        return child
      }) as unknown as UpdateServiceDependencies['spawnProcess']
    })
    expect(await service.installUpdate()).toBe(false)
    expect(service.getState().error).toContain('blocked by antivirus')
    expect(prepareForExit).not.toHaveBeenCalled()
    expect(quitApp).not.toHaveBeenCalled()
  })

  it('after the upgrade the old installer is removed', async () => {
    await downloaded()
    const { service } = makeService({ currentVersion: VERSION })
    service['deps'].settingsRepo.patchSettings({ lastRunVersion: '1.0.0' })
    service.handlePostUpdateCleanup()
    expect(updatesDir()).toEqual([])
    expect(service['deps'].settingsRepo.getSettings().lastRunVersion).toBe(VERSION)
  })
})
