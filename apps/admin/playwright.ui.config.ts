import process from 'node:process'
import { defineConfig } from '@playwright/test'

// 仅启动前端；测试必须拦截全部 Admin API，避免访问 D1/R2。
export default defineConfig({
  testDir: './test/visual',
  // admin-*.spec.ts are screenshot specs owned by config/playwright.config.ts (fixture-backed via mockAdminApi, baselines under test/visual).
  testMatch: '*.spec.ts',
  testIgnore: 'admin-*.spec.ts',
  outputDir: '../../test-results/admin-ui',
  fullyParallel: true,
  workers: process.env.CI
    ? 2
    : undefined,
  expect: {
    timeout: process.env.CI
      ? 15_000
      : 5_000,
  },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4174',
    viewport: { width: 1280, height: 1000 },
    reducedMotion: 'reduce',
    colorScheme: 'light',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: process.env.CI
      ? 'node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4174 --strictPort'
      : 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4174 --strictPort',
    cwd: import.meta.dirname,
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: !process.env.CI,
  },
})
