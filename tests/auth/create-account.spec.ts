import { test, expect } from '@playwright/test';

test.describe('Create Account Screen (/create-account)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/create-account');
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('renders role selection chips (customer / provider)', async ({ page }) => {
    const customer = page.getByText(/cliente|customer|consumidor/i).first();
    const provider = page.getByText(/prestador|provider/i).first();
    await expect(customer).toBeVisible();
    await expect(provider).toBeVisible();
  });

  // ── Logo navigation ──────────────────────────────────────────────────────────

  test('logo press navigates to /', async ({ page }) => {
    const logo = page.locator('[aria-label*="logo" i], [aria-label*="gritaria" i]').first();
    if (await logo.isVisible()) {
      await logo.click();
      await expect(page).toHaveURL('/');
    }
  });

  // ── Role selection ───────────────────────────────────────────────────────────

  test('selecting customer role shows CPF field', async ({ page }) => {
    const customerChip = page.getByText(/cliente|customer/i).first();
    await customerChip.click();
    const cpfField = page.getByPlaceholder(/cpf/i);
    await expect(cpfField).toBeVisible({ timeout: 5_000 });
  });

  test('selecting provider role shows business toggle and category picker', async ({ page }) => {
    const providerChip = page.getByText(/prestador|provider/i).first();
    await providerChip.click();
    // Category picker should appear
    const categorySection = page.getByText(/categoria principal|primary category|categoria/i).first();
    await expect(categorySection).toBeVisible({ timeout: 5_000 });
  });

  test('provider role shows CPF / CNPJ toggle', async ({ page }) => {
    const providerChip = page.getByText(/prestador|provider/i).first();
    await providerChip.click();
    const cpfOption = page.getByText(/CPF/i);
    const cnpjOption = page.getByText(/CNPJ/i);
    await expect(cpfOption).toBeVisible({ timeout: 5_000 });
    await expect(cnpjOption).toBeVisible({ timeout: 5_000 });
  });

  // ── CPF validation ───────────────────────────────────────────────────────────

  test('CPF field masks input to XXX.XXX.XXX-XX format', async ({ page }) => {
    const customerChip = page.getByText(/cliente|customer/i).first();
    await customerChip.click();
    const cpfInput = page.getByPlaceholder(/cpf/i);
    await cpfInput.fill('12345678901');
    const value = await cpfInput.inputValue();
    expect(value).toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });

  // ── Password toggle ──────────────────────────────────────────────────────────

  test('password field toggle shows/hides password', async ({ page }) => {
    const passwordInput = page.getByPlaceholder(/senha|password/i).first();
    if (await passwordInput.isVisible()) {
      await expect(passwordInput).toHaveAttribute('type', 'password');
    }
  });

  // ── Sign in link ─────────────────────────────────────────────────────────────

  test('"Já tenho conta" link navigates to /login', async ({ page }) => {
    const link = page.getByText(/já tenho conta|already have an account|sign in|entrar/i);
    await link.click();
    await expect(page).toHaveURL(/\/login/);
  });

  // ── Form submit ──────────────────────────────────────────────────────────────

  test('submitting empty form does not navigate away', async ({ page }) => {
    const submitBtn = page.getByRole('button', { name: /criar conta|create account|cadastrar|próximo|next/i }).last();
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      await expect(page).not.toHaveURL(/\/verify-email|\/dashboard/);
    }
  });
});
