import { test, expect } from '@playwright/test';

test.describe('How It Works Page (/how-it-works)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/how-it-works');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('"Explorar serviços" CTA navigates to /explore', async ({ page }) => {
    const btn = page.getByText(/explorar serviços|explore services/i).first();
    await btn.click();
    await expect(page).toHaveURL(/\/explore/);
  });

  test('"Saiba mais sobre segurança" navigates to /safety', async ({ page }) => {
    const btn = page.getByText(/segurança|safety/i).first();
    await btn.click();
    await expect(page).toHaveURL(/\/safety/);
  });

  test('logged-in dashboard CTA navigates to /dashboard', async ({ page }) => {
    const btn = page.getByText(/meu painel|my dashboard/i).first();
    if (await btn.isVisible()) {
      await btn.click();
      await expect(page).toHaveURL(/\/dashboard|\/login/);
    }
  });

  test('"Seja um prestador" navigates to /become-provider', async ({ page }) => {
    const btn = page.getByText(/seja um prestador|become a provider/i).first();
    if (await btn.isVisible()) {
      await btn.click();
      await expect(page).toHaveURL(/\/become-provider/);
    }
  });
});
