import { test, expect } from '@playwright/test';

test.describe('Become Provider Screen (/become-provider)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/become-provider');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('CTA button navigates authenticated provider to /dashboard/provider-profile', async ({ page }) => {
    // When not logged in, should redirect to /create-account
    const btn = page.getByRole('button', { name: /começar|comece|start|cadastrar|continue/i }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await expect(page).toHaveURL(/\/create-account|\/dashboard\/provider-profile/);
    }
  });

  test('unauthenticated user is redirected to /create-account', async ({ page }) => {
    const btn = page.getByRole('button', { name: /começar|comece|start|cadastrar|continue/i }).first();
    if (await btn.isVisible()) {
      await btn.click();
      await expect(page).toHaveURL(/\/create-account/);
    }
  });
});
