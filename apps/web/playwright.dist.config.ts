import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.WEB_DIST_BASE_URL?.trim() || 'http://127.0.0.1:4175'
const manageLocalServer = !process.env.WEB_DIST_BASE_URL?.trim()

/**
 * Playwright configuration targeting the built static `apps/web/dist` output across Chromium and WebKit
 * (desktop + mobile). Owns `apps/web/test/e2e/*.spec.ts` exclusively so it never collides with the
 * Astro dev-server visual baselines in `config/playwright.config.ts`.
 */
export default defineConfig({
  testDir: './test/e2e',
  testMatch: '*.spec.ts',
  outputDir: '../../test-results/web-dist',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  expect: {
    timeout: process.env.CI ? 15_000 : 8_000,
  },
  use: {
    baseURL,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'Asia/Shanghai',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'dist-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: 'dist-webkit',
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 1440, height: 1000 },
      },
    },
    {
      name: 'dist-webkit-mobile',
      use: {
        ...devices['iPhone 14'],
      },
    },
  ],
  webServer: manageLocalServer
    ? {
        command: 'node --import tsx scripts/serveDist.ts --host 127.0.0.1 --port 4175',
        cwd: import.meta.dirname,
        url: baseURL,
        timeout: 30_000,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
})
