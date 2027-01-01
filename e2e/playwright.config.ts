import { defineConfig } from '@playwright/test';

/**
 * Two ways to run:
 * - on its own: starts api/ and web/ from their builds as a place in Uzbekistan. Needs DATABASE_URL
 *   (migrated and seeded with SEED_DEMO=true), JWT_SECRET, ENCRYPTION_KEY, ADMIN_PHONE and ADMIN_PASSWORD.
 * - with BASE_URL: looks at an installation that already runs somewhere, for a place in Germany.
 */
const running = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests',
  // In this order: the last one fills the demo with long names, which the pictures of the others should not show
  testMatch: running ? 'germany.spec.ts' : ['player.spec.ts', 'owner.spec.ts', 'screens.spec.ts'],
  // Both sizes share one database, so the order must be predictable.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: running ?? 'http://localhost:3001',
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // A visitor abroad must still see the venue's clock.
    timezoneId: 'America/New_York',
    locale: 'en-GB',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 860 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ],
  webServer: running ? undefined : [
    { command: 'node sms-inbox.mjs', url: 'http://127.0.0.1:3999/health' },
    {
      command: 'npm start',
      cwd: '../api',
      url: 'http://127.0.0.1:3000/health',
      env: {
        NODE_ENV: 'development',
        PUBLIC_URL: 'http://localhost:3001',
        TIMEZONE: 'Asia/Tashkent',
        CURRENCY: 'UZS',
        CURRENCY_DECIMALS: '0',
        COUNTRY: 'UZ',
        LANGUAGES: 'uz,ru,en',
        MAP_CENTER: '39.6547,66.9758',
        // Everything switched on, so that every screen is there to look at
        PAYMENTS: 'test,payme,click,uzum',
        UZUM_API_URL: 'https://uzum.example',
        SERVICE_FEE_MONTHLY: '200000',
        SERVICE_FEE_PERCENT: '2.5',
        SERVICE_FEE_DETAILS: 'Maydon Service, account 1234',
        PAYMENT_ACCOUNTS: 'owners',
        API_URL: 'http://localhost:3000/api/v1',
        DEPOSIT_PERCENT: '30',
        SMS_PROVIDER: 'webhook',
        SMS_WEBHOOK_URL: 'http://127.0.0.1:3999',
        AUTH_RATE_LIMIT_PER_MINUTE: '1000',
      },
    },
    { command: 'npm start', cwd: '../web', url: 'http://localhost:3001' },
  ],
});
