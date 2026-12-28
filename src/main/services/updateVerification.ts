import { createHash, createPublicKey, verify } from 'crypto'
import fs from 'fs'
import { GITHUB_REPO } from '@shared/config'
import type { GitHubAsset } from './updateTypes'

/**
 * Ed25519 public key (base64 SPKI) compiled in at build time. Every update must carry a valid
 * signature, so a build without the key installs none. See scripts/update-signing.mjs.
 */
export const UPDATE_PUBLIC_KEY = process.env.UPDATE_PUBLIC_KEY || ''

const MAX_METADATA_BYTES = 64 * 1024

export interface ExpectedUpdate {
  size: number
  sha256?: string
  sha512?: string
  /** Base64 Ed25519 signature over signedMessage(). */
  signature?: string
}

export interface FileHashes {
  size: number
  sha256: string
  sha512: string
}

/** Rejects names that could escape the updates folder or be misread by the portable script. */
export function isSafeAssetName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(name) && !name.includes('..')
}

export function isTrustedDownloadUrl(
  rawUrl: string,
  owner: string = GITHUB_REPO.owner,
  repo: string = GITHUB_REPO.repo
): boolean {
  try {
    const url = new URL(rawUrl)
    return (
      url.origin === 'https://github.com' &&
      url.pathname.toLowerCase().startsWith(`/${owner}/${repo}/releases/download/`.toLowerCase())
    )
  } catch {
    return false
  }
}

/** Binds the hash to the version and file name so an old signed build cannot pose as a new one. */
export function signedMessage(version: string, assetName: string, sha512: string): Buffer {
  return Buffer.from(`era-update-v1\n${version}\n${assetName}\n${sha512}\n`)
}

/** Reads the hash of one file from electron-builder's latest*.yml (base64 sha512). */
export function parseLatestYmlSha512(yml: string, assetName: string): string | undefined {
  const lines = yml.split(/\r?\n/)
  const start = lines.findIndex((line) => {
    const match = line.match(/^\s*-\s*url:\s*(.+?)\s*$/)
    return match?.[1].replace(/^['"]|['"]$/g, '') === assetName
  })
  if (start < 0) return undefined
  for (const line of lines.slice(start + 1)) {
    if (/^\s*-\s/.test(line) || /^\S/.test(line)) return undefined
    const match = line.match(/^\s+sha512:\s*['"]?([A-Za-z0-9+/=]+)['"]?\s*$/)
    if (match) return Buffer.from(match[1], 'base64').toString('hex')
  }
  return undefined
}

function metadataFileName(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return 'latest-mac.yml'
  return platform === 'win32' ? 'latest.yml' : 'latest-linux.yml'
}

/** Collects every published checksum and signature for an asset. Throws when one is unusable. */
export async function loadExpectedUpdate(
  asset: GitHubAsset,
  assets: GitHubAsset[],
  platform: NodeJS.Platform,
  fetchText: (asset: GitHubAsset) => Promise<string>
): Promise<ExpectedUpdate> {
  const expected: ExpectedUpdate = { size: asset.size }

  if (asset.digest) {
    const match = asset.digest.match(/^sha256:([0-9a-f]{64})$/i)
    if (!match) throw new Error('The release has an unsupported checksum format.')
    expected.sha256 = match[1].toLowerCase()
  }

  const find = (name: string): GitHubAsset | undefined => {
    const found = assets.find((a) => a.name === name)
    if (found && found.size > MAX_METADATA_BYTES) throw new Error(`${name} is unexpectedly large.`)
    return found
  }
  const yml = find(metadataFileName(platform))
  if (yml) expected.sha512 = parseLatestYmlSha512(await fetchText(yml), asset.name)

  const sig = find(`${asset.name}.sig`)
  if (sig) expected.signature = (await fetchText(sig)).trim()

  if (!expected.sha256 && !expected.sha512) {
    throw new Error('The release has no checksum for this file, so it cannot be verified.')
  }
  return expected
}

export async function hashFile(filePath: string): Promise<FileHashes> {
  const sha256 = createHash('sha256')
  const sha512 = createHash('sha512')
  let size = 0
  for await (const chunk of fs.createReadStream(filePath)) {
    sha256.update(chunk)
    sha512.update(chunk)
    size += chunk.length
  }
  return { size, sha256: sha256.digest('hex'), sha512: sha512.digest('hex') }
}

/** Throws unless the file matches every published checksum and, if required, its signature. */
export function assertUpdateMatches(
  actual: FileHashes,
  expected: ExpectedUpdate,
  version: string,
  assetName: string,
  publicKey: string
): void {
  if (!expected.sha256 && !expected.sha512) throw new Error('No checksum available.')
  if (actual.size !== expected.size) {
    throw new Error(`Size mismatch: expected ${expected.size} bytes but got ${actual.size}.`)
  }
  if (
    (expected.sha256 && expected.sha256 !== actual.sha256) ||
    (expected.sha512 && expected.sha512 !== actual.sha512)
  ) {
    throw new Error('Checksum mismatch. The file is damaged or was modified.')
  }
  if (!publicKey) throw new Error('This build has no key to verify updates with.')
  if (!expected.signature) throw new Error('The update is not signed.')
  const key = createPublicKey({
    key: Buffer.from(publicKey, 'base64'),
    format: 'der',
    type: 'spki'
  })
  const message = signedMessage(version, assetName, actual.sha512)
  if (!verify(null, message, key, Buffer.from(expected.signature, 'base64'))) {
    throw new Error('The update signature is not valid.')
  }
}
