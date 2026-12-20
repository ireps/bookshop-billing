import { defineConfig, devices } from '@playwright/test'

// End-to-end flows run against the built app (npm run build && vite preview), as on the iPad.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173/bookshop-billing/',
    ...devices['iPad (gen 7) landscape'],
    // Chromium stands in for Safari here; the iPad viewport and touch settings still apply.
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: 'off',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/bookshop-billing/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
