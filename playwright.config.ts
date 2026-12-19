import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  fullyParallel: true,
  forbidOnly: true,
  workers: 3,
  timeout: 20000,
  expect: { timeout: 6000 },
  reporter: 'list',
  use: {
    browserName: 'chromium',
    headless: true,
    viewport: { width: 1120, height: 760 },
    locale: 'zh-CN',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
});
