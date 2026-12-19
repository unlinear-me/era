// Bundles scripts/seed.ts and runs it in Electron's Node runtime, because better-sqlite3 is
// built for Electron's ABI. Usage: npm run seed -- [--clear] [--db <path>] [--allow-sync]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const require = createRequire(import.meta.url)
const outDir = mkdtempSync(join(tmpdir(), 'era-seed-'))
const outfile = join(outDir, 'seed.cjs')
let status = 1
try {
  await build({
    entryPoints: [join(dirname(fileURLToPath(import.meta.url)), 'seed.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    alias: {
      '@shared': join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'shared')
    },
    plugins: [
      {
        name: 'native-sqlite',
        setup(b) {
          b.onResolve({ filter: /^better-sqlite3$/ }, () => ({
            path: require.resolve('better-sqlite3'),
            external: true
          }))
        }
      }
    ],
    logLevel: 'error'
  })
  const result = spawnSync(require('electron'), [outfile, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' }
  })
  if (result.error) console.error(result.error)
  status = result.status ?? 1
} finally {
  rmSync(outDir, { recursive: true, force: true })
}
process.exit(status)
