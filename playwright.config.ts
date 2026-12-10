import { defineConfig, devices } from '@playwright/test';

const PORT = process.env.TEST_PORT || 3006;
const exercise = process.env.VITE_ONEINDANG_EXERCISE === '1';
const hostname = exercise ? '127.0.0.1' : 'localhost';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: 'list',
  ...(process.env.ONEINDANG_BROWSER_OUTPUT ? { outputDir: process.env.ONEINDANG_BROWSER_OUTPUT } : {}),
  use: {
    baseURL: `http://${hostname}:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer: {
    command: exercise ? `node node_modules/vite/bin/vite.js --host 127.0.0.1 --strictPort --port ${PORT}` : `npx vite dev --port ${PORT}`,
    ...(exercise ? { url: `http://${hostname}:${PORT}/oneindang/` } : { port: Number(PORT) }),
    reuseExistingServer: !exercise,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(exercise ? { viewport: { width: 1365, height: 900 } } : {}) },
    },
  ],
});
