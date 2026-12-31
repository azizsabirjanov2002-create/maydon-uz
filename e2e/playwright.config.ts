import { defineConfig } from '@playwright/test';

/**
 * Needs DATABASE_URL (migrated and seeded with SEED_DEMO=true), JWT_SECRET,
 * ADMIN_PHONE and ADMIN_PASSWORD, and production builds of api/ and web/.
 */
export default defineConfig({
  testDir: 'tests',
  // Both sizes share one database, so the order must be predictable.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // A visitor abroad must still see the venue's clock.
    timezoneId: 'Europe/Berlin',
    locale: 'en-GB',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: 'node sms-inbox.mjs', url: 'http://127.0.0.1:3999/health' },
    {
      command: 'npm start',
      cwd: '../api',
      url: 'http://127.0.0.1:3000/health',
      env: {
        NODE_ENV: 'production',
        CORS_ORIGINS: 'http://localhost:3001',
        SMS_PROVIDER: 'webhook',
        SMS_WEBHOOK_URL: 'http://127.0.0.1:3999',
        AUTH_RATE_LIMIT_PER_MINUTE: '1000',
      },
    },
    { command: 'npm start', cwd: '../web', url: 'http://localhost:3001' },
  ],
});
