import { createHash, generateKeyPairSync, sign } from 'crypto'
import { describe, expect, it } from 'vitest'
import {
  assertUpdateMatches,
  isSafeAssetName,
  isTrustedDownloadUrl,
  loadExpectedUpdate,
  parseLatestYmlSha512,
  signedMessage,
  type ExpectedUpdate,
  type FileHashes
} from '../../src/main/services/updateVerification'

const VERSION = '1.2.0'
const NAME = 'era-Setup-1.2.0.exe'
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')

const file = Buffer.from('installer')
const hash = (algorithm: string): string => createHash(algorithm).update(file).digest('hex')
const actual: FileHashes = { size: file.length, sha256: hash('sha256'), sha512: hash('sha512') }
const signature = sign(null, signedMessage(VERSION, NAME, actual.sha512), privateKey)
const expected: ExpectedUpdate = { ...actual, signature: signature.toString('base64') }

describe('installing an update', () => {
  it('accepts a signed file with the published checksums', () => {
    expect(() => assertUpdateMatches(actual, expected, VERSION, NAME, key)).not.toThrow()
  })

  const other = generateKeyPairSync('ed25519')
  const forged = sign(null, signedMessage(VERSION, NAME, actual.sha512), other.privateKey)
  const noSums = { sha256: undefined, sha512: undefined }
  const badSignature = { signature: forged.toString('base64') }

  it.each<
    [string, string, Partial<FileHashes>, Partial<ExpectedUpdate>, string?, string?, string?]
  >([
    ['a different size', 'Size mismatch', { size: 1 }, {}],
    ['a different sha256', 'Checksum mismatch', { sha256: '0'.repeat(64) }, {}],
    ['a different sha512', 'Checksum mismatch', { sha512: '0'.repeat(128) }, {}],
    ['no checksum', 'No checksum', {}, noSums],
    ['no signature', 'not signed', {}, { signature: undefined }],
    ["someone else's key", 'signature is not valid', {}, badSignature],
    ['an old build offered as newer', 'signature is not valid', {}, {}, '1.3.0'],
    ['another file name', 'signature is not valid', {}, {}, VERSION, 'Other.exe'],
    ['a build without a public key', 'no key', {}, {}, VERSION, NAME, '']
  ])('rejects %s', (_, error, a, e, version = VERSION, name = NAME, publicKeyText = key) => {
    expect(() =>
      assertUpdateMatches({ ...actual, ...a }, { ...expected, ...e }, version, name, publicKeyText)
    ).toThrow(error)
  })
})

describe('reading a release', () => {
  const asset = { name: NAME, size: 9 } as Parameters<typeof loadExpectedUpdate>[0]
  const yml = `version: ${VERSION}
files:
  - url: Other.exe
    sha512: ${Buffer.from('other').toString('base64')}
  - url: ${NAME}
    sha512: ${Buffer.from(actual.sha512, 'hex').toString('base64')}
    size: 9
path: ${NAME}
`

  it('finds the checksum of the right file', () => {
    expect(parseLatestYmlSha512(yml, NAME)).toBe(actual.sha512)
    expect(parseLatestYmlSha512(yml, 'Missing.exe')).toBeUndefined()
  })

  it('refuses a release without any checksum', async () => {
    await expect(loadExpectedUpdate(asset, [], 'win32', async () => '')).rejects.toThrow(
      'no checksum'
    )
  })

  it('refuses oversized metadata without downloading it', async () => {
    const huge = { ...asset, name: 'latest.yml', size: 10_000_000 }
    await expect(
      loadExpectedUpdate(asset, [huge], 'win32', async () => {
        throw new Error('downloaded')
      })
    ).rejects.toThrow('unexpectedly large')
  })
})

it.each([
  ['https://github.com/unlinear-me/era/releases/download/v1/a.exe', true],
  ['http://github.com/unlinear-me/era/releases/download/v1/a.exe', false],
  ['https://github.com.evil.test/unlinear-me/era/releases/download/v1/a.exe', false],
  ['https://github.com/unlinear-me/era/releases/download/../../../../evil/x/a.exe', false],
  ['https://github.com/evil/era/releases/download/v1/a.exe', false],
  ['not a url', false]
])('download from %s is trusted: %s', (url, trusted) => {
  expect(isTrustedDownloadUrl(url)).toBe(trusted)
})

it.each(['..\\evil.exe', '../evil.exe', 'a/b.exe', 'a&calc.exe', '.hidden', 'a..exe', ''])(
  'file name "%s" is rejected',
  (name) => {
    expect(isSafeAssetName(name)).toBe(false)
  }
)
