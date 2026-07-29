import { test, expect } from '@playwright/test';

test.describe('Provider Landing Page (/home/provider)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/home/provider');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  // ── Search bar ───────────────────────────────────────────────────────────────

  test('search bar submit navigates to provider-results', async ({ page }) => {
    const input = page.getByPlaceholder(/buscar|search|serviço/i).first();
    await input.fill('encanador');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/results\/provider-results/);
  });

  // ── Popular categories ───────────────────────────────────────────────────────

  test('popular category tap navigates to provider-results', async ({ page }) => {
    const categoryBtns = page.locator('[role="button"]').filter({ hasText: /reparos|pintura|limpeza|elétrica|encanamento|construção/i });
    const count = await categoryBtns.count();
    if (count > 0) {
      await categoryBtns.first().click();
      await expect(page).toHaveURL(/\/results\/provider-results/);
    }
  });

  // ── CTA buttons ──────────────────────────────────────────────────────────────

  test('"Comece a ganhar" / "Cadastre-se" CTA navigates to /create-account', async ({ page }) => {
    const cta = page.getByText(/comece a ganhar|cadastre-se|sign up|get started/i).first();
    await cta.click();
    await expect(page).toHaveURL(/\/create-account/);
  });

  test('"Seja um prestador" CTA navigates to /become-provider', async ({ page }) => {
    const cta = page.getByText(/seja um prestador|become a provider/i).first();
    if (await cta.isVisible()) {
      await cta.click();
      await expect(page).toHaveURL(/\/become-provider/);
    }
  });
});
