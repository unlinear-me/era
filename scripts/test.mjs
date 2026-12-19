// Runs Vitest in Electron's Node runtime, because better-sqlite3 is built for Electron's ABI.
// Usage: npm test -- [vitest arguments]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
// Vitest loads itself twice when Windows reports the drive letter in lower case
const realPath = realpathSync.native
const vitest = realPath(join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs'))
// Everything the tests write, removed once the workers have let go of it
const temp = mkdtempSync(join(tmpdir(), 'era-tests-'))
const result = spawnSync(require('electron'), [vitest, 'run', ...process.argv.slice(2)], {
  stdio: 'inherit',
  cwd: realPath(process.cwd()),
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    // The backup worker runs from its TypeScript source, which Node takes for an ES module
    NODE_OPTIONS: '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    // A zone with daylight saving time, so day boundaries are the same on every machine
    TZ: 'America/New_York'
  }
})
rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
if (result.error) console.error(result.error)
process.exit(result.status ?? 1)
