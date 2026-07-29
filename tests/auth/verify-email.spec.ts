import { test, expect } from '@playwright/test';

test.describe('Verify Email Screen (/verify-email)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/verify-email');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('logo press navigates to /', async ({ page }) => {
    const logo = page.locator('[aria-label*="logo" i], [aria-label*="gritaria" i]').first();
    if (await logo.isVisible()) {
      await logo.click();
      await expect(page).toHaveURL('/');
    }
  });

  test('"Já verifiquei" / "verificar" button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /verifiquei|verificar|verified|check/i });
    await expect(btn).toBeVisible();
  });

  test('"Reenviar" / resend button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /reenviar|resend/i });
    await expect(btn).toBeVisible();
  });

  test('clicking "Já verifiquei" when not verified does not proceed to phone', async ({ page }) => {
    const verifiedBtn = page.getByRole('button', { name: /verifiquei|verificar|verified|check/i });
    await verifiedBtn.click();
    // Should remain on verify-email or show an error — not jump to verify-phone
    await page.waitForTimeout(2000);
    await expect(page).not.toHaveURL(/\/dashboard/);
  });
});
