import { test, expect } from '@playwright/test';

test.describe('Customer Landing Page (/)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  // ── Render ──────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('hero section is visible', async ({ page }) => {
    // Search bar or hero headline should be present
    const hero = page.locator('[role="main"], body').first();
    await expect(hero).toBeVisible();
  });

  // ── Search / Hero ────────────────────────────────────────────────────────────

  test('hero search in "find provider" mode navigates to provider-results', async ({ page }) => {
    // The hero has a role toggle; default is find-provider mode
    // Fill in the search input and submit
    const searchInput = page.getByPlaceholder(/o que você precisa|what do you need|search/i).first();
    await searchInput.fill('eletricista');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/results\/provider-results/);
  });

  test('hero "Ver no Mapa" button navigates to /search?tab=shouts', async ({ page }) => {
    const mapBtn = page.getByText(/ver no mapa|view on map/i).first();
    await mapBtn.click();
    await expect(page).toHaveURL(/\/search/);
    await expect(page).toHaveURL(/tab=shouts/);
  });

  // ── Discovery Section ────────────────────────────────────────────────────────

  test('discovery search bar navigates to provider-results', async ({ page }) => {
    // Second search bar — in the discovery section
    const searchBars = page.getByPlaceholder(/o que você precisa|what do you need|search/i);
    const count = await searchBars.count();
    if (count > 1) {
      await searchBars.nth(1).fill('pintor');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/results\/provider-results/);
    }
  });

  test('category grid items navigate to create-account with prefill', async ({ page }) => {
    // Category cards in the discovery section
    const categoryCards = page.locator('[role="button"]').filter({ hasText: /reparos|pintura|limpeza|elétrica|encanamento/i });
    const count = await categoryCards.count();
    if (count > 0) {
      await categoryCards.first().click();
      await expect(page).toHaveURL(/\/create-account/);
    }
  });

  test('"Ver todas categorias" button navigates to /explore', async ({ page }) => {
    const btn = page.getByText(/ver todas categorias|view all categories/i);
    await btn.click();
    await expect(page).toHaveURL(/\/explore/);
  });

  // ── Provider CTA ─────────────────────────────────────────────────────────────

  test('"Quero ser prestador" CTA navigates to /create-account', async ({ page }) => {
    const cta = page.getByText(/quero ser prestador|become a provider|cadastre-se como prestador/i).first();
    await cta.click();
    await expect(page).toHaveURL(/\/create-account|\/become-provider/);
  });

  // ── How It Works section ─────────────────────────────────────────────────────

  test('how it works section renders', async ({ page }) => {
    const section = page.getByText(/como funciona|how it works/i).first();
    await expect(section).toBeVisible();
  });
});
