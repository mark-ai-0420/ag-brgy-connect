import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.SMOKE_PORT || 3100);

// Give client-side rendering and data fetches a moment to settle before auditing.
// Smoke checks run against the production build served by the Nitro output.
export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    // Test-only: lets Playwright inject axe-core under the production nonce CSP.
    // The served CSP headers are not changed.
    bypassCSP: true,
  },
  webServer: {
    command: 'node .output/server/index.mjs',
    port: PORT,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
