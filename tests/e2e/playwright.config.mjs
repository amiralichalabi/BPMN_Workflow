import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.mjs/,
  timeout: 60_000,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'report' }]],
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1440, height: 860 }, locale: 'fa-IR', trace: 'retain-on-failure' },
  webServer: { command: 'node server.mjs', url: 'http://localhost:4173/health', reuseExistingServer: true, timeout: 20_000 },
});
