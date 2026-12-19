import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const MAX_FILE_BYTES = 1024 * 1024
const SKIP_FILES = new Set(['package-lock.json'])
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.icns',
  '.bmp',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp3',
  '.wav',
  '.ogg',
  '.mp4',
  '.webm',
  '.zip',
  '.gz',
  '.pdf',
  '.exe',
  '.dmg',
  '.deb',
  '.AppImage',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.node'
])

const SECRET_PATTERNS = [
  {
    name: 'Private key block',
    regex: new RegExp(
      '-----BEGIN ' + '(?:RSA |EC |DSA |OPENSSH |ED25519 |ENCRYPTED )?PRIVATE KEY-----'
    )
  },
  {
    name: 'Google OAuth client secret',
    regex: new RegExp('GOCSPX-' + '[A-Za-z0-9_-]{20,}')
  },
  {
    name: 'GitHub token',
    regex: new RegExp('\\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\\b')
  },
  {
    name: 'AWS access key ID',
    regex: new RegExp('\\bAKIA' + '[0-9A-Z]{16}\\b')
  },
  {
    name: 'Slack token',
    regex: new RegExp('\\bxox' + '[baprs]-[A-Za-z0-9-]{10,}\\b')
  }
]

const FORBIDDEN_TRACKED_FILES = [
  {
    name: 'Environment file with secrets',
    test: (relPath) => /(?:^|\/)\.env(?:\..+)?$/.test(relPath) && !relPath.endsWith('.env.example')
  },
  {
    name: 'PEM key/certificate file',
    test: (relPath) => /\.pem$/i.test(relPath)
  }
]

function listTrackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024
  })
  return output.split('\0').filter(Boolean)
}

const findings = []
const files = listTrackedFiles()
let scannedCount = 0

for (const relPath of files) {
  const normalized = relPath.replace(/\\/g, '/')

  for (const rule of FORBIDDEN_TRACKED_FILES) {
    if (rule.test(normalized)) {
      findings.push(`${normalized}: forbidden tracked file (${rule.name})`)
    }
  }

  if (SKIP_FILES.has(path.basename(normalized))) continue
  if (BINARY_EXTENSIONS.has(path.extname(normalized).toLowerCase())) continue

  const fullPath = path.join(rootDir, relPath)
  let fd
  try {
    fd = fs.openSync(fullPath, 'r')
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'EISDIR')) continue
    throw err
  }

  let buffer
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) continue
    buffer = fs.readFileSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  if (buffer.includes(0)) continue

  scannedCount += 1
  const lines = buffer.toString('utf8').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.includes('secret-scan:allow')) continue
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(line)) {
        findings.push(`${normalized}:${i + 1}: potential secret (${pattern.name})`)
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`Secret scan failed with ${findings.length} finding(s):`)
  for (const finding of findings) {
    console.error(`  - ${finding}`)
  }
  console.error(
    'Remove the secret or annotate an intentional synthetic fixture with "secret-scan:allow".'
  )
  process.exit(1)
}

console.log(`Secret scan passed across ${scannedCount} tracked text file(s).`)
