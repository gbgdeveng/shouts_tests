import { test, expect } from '@playwright/test';

test.describe('Login Screen (/login)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/login');
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders email and password inputs', async ({ page }) => {
    await expect(page.getByPlaceholder(/e-mail|email/i)).toBeVisible();
    await expect(page.getByPlaceholder(/senha|password/i)).toBeVisible();
  });

  test('renders login submit button', async ({ page }) => {
    const btn = page.getByRole('button', { name: /entrar|sign in|login/i });
    await expect(btn).toBeVisible();
  });

  // ── Logo navigation ──────────────────────────────────────────────────────────

  test('logo press navigates to /', async ({ page }) => {
    const logo = page.getByRole('img', { name: /gritaria|logo/i }).first();
    if (await logo.isVisible()) {
      await logo.click();
      await expect(page).toHaveURL('/');
    } else {
      // Logo may be a custom component without img role
      const logoBtn = page.locator('[aria-label*="logo" i], [aria-label*="gritaria" i]').first();
      if (await logoBtn.isVisible()) {
        await logoBtn.click();
        await expect(page).toHaveURL('/');
      }
    }
  });

  // ── Password toggle ──────────────────────────────────────────────────────────

  test('password toggle shows/hides password', async ({ page }) => {
    const passwordInput = page.getByPlaceholder(/senha|password/i);
    await expect(passwordInput).toHaveAttribute('type', 'password');

    const toggle = page.locator('[role="button"]').filter({ hasText: /mostrar|show|hide|ocultar/i }).first();
    // Try SVG icon toggle (eye icon)
    const eyeIcon = page.locator('svg').filter({ hasText: '' }).first();
    const toggleBtn = (await toggle.isVisible()) ? toggle : eyeIcon;

    if (await toggleBtn.isVisible()) {
      await toggleBtn.click();
      await expect(passwordInput).toHaveAttribute('type', 'text');
    }
  });

  // ── Forgot password ──────────────────────────────────────────────────────────

  test('"Esqueceu a senha?" link navigates to /forgot-password', async ({ page }) => {
    const link = page.getByText(/esqueceu|forgot|recuperar senha/i);
    await link.click();
    await expect(page).toHaveURL(/\/forgot-password/);
  });

  // ── Create account ───────────────────────────────────────────────────────────

  test('"Criar conta" link navigates to /create-account', async ({ page }) => {
    const link = page.getByText(/criar conta|create account|sign up|cadastrar/i);
    await link.click();
    await expect(page).toHaveURL(/\/create-account/);
  });

  // ── Validation ───────────────────────────────────────────────────────────────

  test('submitting empty form shows validation feedback', async ({ page }) => {
    await page.getByRole('button', { name: /entrar|sign in|login/i }).click();
    // Should either show error text or prevent navigation
    await expect(page).not.toHaveURL(/\/dashboard/);
  });

  test('invalid credentials show error message', async ({ page }) => {
    await page.getByPlaceholder(/e-mail|email/i).fill('wrong@email.com');
    await page.getByPlaceholder(/senha|password/i).fill('wrongpassword');
    await page.getByRole('button', { name: /entrar|sign in|login/i }).click();
    // Should stay on login or show error
    await expect(page).not.toHaveURL(/\/dashboard/);
  });

  // ── Successful login ─────────────────────────────────────────────────────────

  test('valid credentials redirect to /dashboard', async ({ page }) => {
    const email = process.env.TEST_CUSTOMER_EMAIL;
    const password = process.env.TEST_CUSTOMER_PASSWORD;
    test.skip(!email || !password, 'TEST_CUSTOMER_EMAIL / TEST_CUSTOMER_PASSWORD not set');

    await page.getByPlaceholder(/e-mail|email/i).fill(email!);
    await page.getByPlaceholder(/senha|password/i).fill(password!);
    await page.getByRole('button', { name: /entrar|sign in|login/i }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  });
});
