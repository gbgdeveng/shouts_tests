import { test, expect } from '@playwright/test';

test.describe('Verify Phone Screen (/verify-phone)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/verify-phone');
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

  test('6-digit code input accepts only digits', async ({ page }) => {
    const codeInput = page.getByPlaceholder(/código|code|000000/i);
    if (await codeInput.isVisible()) {
      await codeInput.fill('abc123def');
      const value = await codeInput.inputValue();
      expect(value).toMatch(/^\d{1,6}$/);
    }
  });

  test('"Verificar" button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /verificar|verify|confirmar/i });
    await expect(btn).toBeVisible();
  });

  test('"Enviar código" / send code button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /enviar código|send code|reenviar/i });
    await expect(btn).toBeVisible();
  });

  test('verifying correct code for customer navigates to /explore', async ({ page }) => {
    // This test only runs with real test accounts
    test.skip(true, 'Requires live SMS code — integration test only');
  });

  test('verifying correct code for provider navigates to /dashboard/shouts', async ({ page }) => {
    test.skip(true, 'Requires live SMS code — integration test only');
  });
});
