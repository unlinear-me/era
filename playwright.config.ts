import { defineConfig } from '@playwright/test'

// Every test runs around noon of its own time zone, because sessions of up to an hour before or
// after now must fall on the same day. The workers inherit the zone.
if (!process.env.ERA_E2E_TZ) {
  const offset = 12 - new Date().getUTCHours()
  // The signs of these zones are reversed: UTC+3 is Etc/GMT-3
  process.env.ERA_E2E_TZ = `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
}
process.env.TZ = process.env.ERA_E2E_TZ

export default defineConfig({
  testDir: 'tests/e2e',
  // Windows of several apps at once would take the focus from each other
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // A failure that disappears on a retry is reported as flaky
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  outputDir: 'test-results',
  use: { trace: 'retain-on-failure' }
})
