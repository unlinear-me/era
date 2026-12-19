import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

const alias = {
  '@': resolve('src/renderer/src'),
  '@shared': resolve('src/shared'),
  electron: resolve('tests/support/electron.ts')
}

export default defineConfig({
  test: {
    pool: 'forks',
    forks: {
      maxForks: 4
    },
    testTimeout: 10000,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['src/main/**/*.ts', 'src/shared/**/*.ts', 'src/renderer/src/lib/**/*.ts'],
      // Ratchet slightly below current baseline (~66/60/70/67) to prevent regressions.
      thresholds: {
        statements: 62,
        branches: 57,
        functions: 66,
        lines: 63
      }
    },
    silent: 'passed-only',
    env: {
      GOOGLE_OAUTH_CLIENT_ID: 'test-client',
      GOOGLE_OAUTH_REDIRECT_URI: 'era://oauth2callback'
    },
    projects: [
      {
        extends: true,
        resolve: { alias },
        test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] }
      },
      {
        extends: true,
        resolve: { alias },
        test: { name: 'integration', include: ['tests/integration/**/*.test.ts'] }
      }
    ]
  }
})
