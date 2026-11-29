import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4173', channel: 'chrome', headless: true },
  webServer: { command: 'npm run preview', url: 'http://127.0.0.1:4173/lanapp-auth-pages/', reuseExistingServer: !process.env.CI },
});
