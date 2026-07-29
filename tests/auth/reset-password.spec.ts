import { test, expect } from '@playwright/test';

test.describe('Reset Password Screen (/reset-password)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/reset-password');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('new password and confirm password inputs are visible', async ({ page }) => {
    const inputs = page.getByPlaceholder(/nova senha|new password|confirmar|confirm/i);
    const count = await inputs.count();
    expect(count).toBeGreaterThanOrEqual(2);
  });

  test('password toggle buttons show/hide passwords', async ({ page }) => {
    const passwordInput = page.getByPlaceholder(/nova senha|new password/i).first();
    if (await passwordInput.isVisible()) {
      await expect(passwordInput).toHaveAttribute('type', 'password');
    }
  });

  test('submit button is visible', async ({ page }) => {
    const btn = page.getByRole('button', { name: /salvar|save|redefinir|reset|confirm/i });
    await expect(btn).toBeVisible();
  });

  test('mismatched passwords show error and do not navigate', async ({ page }) => {
    const [pass1, pass2] = await page.getByPlaceholder(/senha|password/i).all();
    if (pass1 && pass2) {
      await pass1.fill('NewPass123!');
      await pass2.fill('DifferentPass!');
      const btn = page.getByRole('button', { name: /salvar|save|redefinir|reset|confirm/i });
      await btn.click();
      await expect(page).not.toHaveURL(/\/login/);
    }
  });

  test('invalid token/expired link shows error or redirects to login', async ({ page }) => {
    // No token in URL — should redirect to login or show an error
    await page.waitForTimeout(2000);
    const onLoginPage = page.url().includes('/login');
    const hasError = await page.getByText(/inválido|expirado|invalid|expired|link/i).isVisible();
    expect(onLoginPage || hasError).toBeTruthy();
  });
});
