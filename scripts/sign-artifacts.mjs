// electron-builder hook: signs every release file and returns the signatures, so that they are
// published along with it. Fails the build when the keys are missing or do not belong together.
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { config } from 'dotenv'
import { signFile } from './update-signing.mjs'

const RELEASE_FILE = /\.(exe|dmg|zip|AppImage|deb)$/

export default async function signArtifacts({ artifactPaths }) {
  config({ quiet: true })
  const { UPDATE_PUBLIC_KEY, UPDATE_SIGNING_KEY } = process.env
  if (!UPDATE_PUBLIC_KEY || !UPDATE_SIGNING_KEY) {
    throw new Error('Set UPDATE_PUBLIC_KEY and UPDATE_SIGNING_KEY to sign this release.')
  }
  const key = createPrivateKey(readFileSync(UPDATE_SIGNING_KEY))
  const publicKey = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')
  if (publicKey !== UPDATE_PUBLIC_KEY) {
    throw new Error('UPDATE_SIGNING_KEY does not belong to UPDATE_PUBLIC_KEY.')
  }
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  return Promise.all(
    artifactPaths.filter((f) => RELEASE_FILE.test(f)).map((f) => signFile(key, version, f))
  )
}
