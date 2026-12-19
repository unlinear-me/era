import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gitDir = path.join(rootDir, '.git')
const hooksDir = path.join(rootDir, '.githooks')

if (!fs.existsSync(gitDir)) {
  console.log('Skipping git hook setup: .git directory not found.')
  process.exit(0)
}

if (!fs.existsSync(hooksDir)) {
  console.error('Missing .githooks directory.')
  process.exit(1)
}

for (const entry of fs.readdirSync(hooksDir, { withFileTypes: true })) {
  if (!entry.isFile()) continue
  const hookPath = path.join(hooksDir, entry.name)
  try {
    fs.chmodSync(hookPath, 0o755)
  } catch {
    // Windows filesystems ignore POSIX executable bits.
  }
}

const result = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {
  cwd: rootDir,
  stdio: 'inherit'
})

if (result.status !== 0) {
  console.error('Failed to configure git core.hooksPath.')
  process.exit(result.status ?? 1)
}

console.log('Configured git hooks path to .githooks.')
