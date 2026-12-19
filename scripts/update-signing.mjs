// Signs release files for era's updater (Ed25519). The message format must match signedMessage()
// in src/main/services/updateVerification.ts.
//
//   node scripts/update-signing.mjs keygen <private-key-path>
//   node scripts/update-signing.mjs sign <private-key-path> <version> <file...>
//
// keygen prints the public key: set it as UPDATE_PUBLIC_KEY when building. Keep the private key
// outside this repository and back it up: installed apps reject updates signed by any other key.
// Packaging signs release files by itself (sign-artifacts.mjs). sign does it by hand: it writes
// <file>.sig next to each file; upload those to the GitHub release too.
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

async function sha512(file) {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

/** Writes <file>.sig and returns its path. */
export async function signFile(key, version, file) {
  const message = `era-update-v1\n${version}\n${basename(file)}\n${await sha512(file)}\n`
  const signaturePath = `${file}.sig`
  writeFileSync(signaturePath, sign(null, Buffer.from(message), key).toString('base64') + '\n')
  return signaturePath
}

async function run([command, keyPath, ...rest]) {
  if (command === 'keygen' && keyPath) {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 })
    // 'wx' refuses to overwrite an existing key
    writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
      flag: 'wx',
      mode: 0o600
    })
    console.log(
      `UPDATE_PUBLIC_KEY=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`
    )
  } else if (command === 'sign' && keyPath && rest.length >= 2) {
    const [rawVersion, ...files] = rest
    const key = createPrivateKey(readFileSync(keyPath))
    for (const file of files) {
      console.log(`Wrote ${await signFile(key, rawVersion.replace(/^v/i, ''), file)}`)
    }
  } else {
    console.error(
      'Usage:\n  update-signing.mjs keygen <private-key-path>\n  update-signing.mjs sign <private-key-path> <version> <file...>'
    )
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(process.argv.slice(2))
}
