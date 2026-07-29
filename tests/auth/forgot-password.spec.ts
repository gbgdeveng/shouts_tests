import { test, expect } from '@playwright/test';

test.describe('Forgot Password Screen (/forgot-password)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/forgot-password');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('email input is visible', async ({ page }) => {
    await expect(page.getByPlaceholder(/e-mail|email/i)).toBeVisible();
  });

  test('submit button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /enviar|send|recuperar|reset/i });
    await expect(btn).toBeVisible();
  });

  test('"Voltar para login" link navigates to /login', async ({ page }) => {
    const link = page.getByText(/voltar para login|back to login|entrar/i);
    await link.click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('submitting empty email does not navigate', async ({ page }) => {
    const btn = page.getByRole('button', { name: /enviar|send|recuperar|reset/i });
    await btn.click();
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page).toHaveURL(/\/forgot-password/);
  });
});
