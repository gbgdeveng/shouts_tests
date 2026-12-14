import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suite (core loop + SH-E2EPLUS specs) against the LOCAL stack (shouts_manager `make local-up`: PostGIS + backend in
 * profile `local` with no AWS + shouts_web dev server). Run: `npm run test:e2e-local`.
 *   SHOUTS_WEB_PORT (8081) / BASE_URL: the web app.  SHOUTS_API_PORT (8080) / API_URL: the backend.
 */
const WEB_PORT = process.env.SHOUTS_WEB_PORT || '8081';
const API_PORT = process.env.SHOUTS_API_PORT || '8080';
process.env.API_URL = process.env.API_URL || `http://localhost:${API_PORT}`;

export default defineConfig({
  testDir: './tests/e2e-local',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['html', { outputFolder: 'playwright-report-local', open: 'never' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.BASE_URL || `http://localhost:${WEB_PORT}`,
    locale: 'pt-BR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The first page load compiles the Expo web bundle; the core loop is one long serial test.
  timeout: 240_000,
  expect: { timeout: 20_000 },
});
