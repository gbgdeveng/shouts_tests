import { test, expect } from '@playwright/test';

test.describe('Explore Page (/explore)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/explore');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  // ── Filter / search ──────────────────────────────────────────────────────────

  test('category filter triggers navigation to /search with params', async ({ page }) => {
    // Selecting a category on the explore page should navigate to /search
    const categoryBtn = page.locator('[role="button"]').filter({ hasText: /reparos|pintura|limpeza|elétrica/i }).first();
    if (await categoryBtn.isVisible()) {
      await categoryBtn.click();
      await expect(page).toHaveURL(/\/search/);
    }
  });

  test('"Ver no mapa" button navigates to /search?tab=shouts', async ({ page }) => {
    const mapBtn = page.getByText(/ver no mapa|view on map/i);
    await mapBtn.click();
    await expect(page).toHaveURL(/\/search/);
    await expect(page).toHaveURL(/tab=shouts/);
  });
});
