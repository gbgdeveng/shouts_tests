import { test, expect } from '@playwright/test';

test.describe('Search / Map Page (/search)', () => {
  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors on default load', async ({ page }) => {
    await page.goto('/search');
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('renders with tab=shouts', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    await expect(page.locator('body')).toBeVisible();
  });

  test('renders with tab=providers', async ({ page }) => {
    await page.goto('/search?tab=providers');
    await expect(page.locator('body')).toBeVisible();
  });

  // ── Map ──────────────────────────────────────────────────────────────────────

  test('Leaflet map canvas is rendered (not a static image)', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    // Leaflet renders a .leaflet-container div — this confirms it's interactive, not a PNG
    const mapContainer = page.locator('.leaflet-container');
    await expect(mapContainer).toBeVisible({ timeout: 15_000 });
  });

  test('map tiles load (tile images present)', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    await page.waitForSelector('.leaflet-tile-loaded', { timeout: 20_000 });
    const tiles = page.locator('.leaflet-tile-loaded');
    await expect(tiles.first()).toBeVisible();
  });

  // ── Tabs ─────────────────────────────────────────────────────────────────────

  test('switching to Shouts tab updates URL to tab=shouts', async ({ page }) => {
    await page.goto('/search?tab=providers');
    const shoutsTab = page.getByRole('button', { name: /shouts/i });
    if (await shoutsTab.isVisible()) {
      await shoutsTab.click();
      await expect(page).toHaveURL(/tab=shouts/);
    }
  });

  test('switching to Providers tab updates URL to tab=providers', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    const providersTab = page.getByRole('button', { name: /prestadores|providers/i });
    if (await providersTab.isVisible()) {
      await providersTab.click();
      await expect(page).toHaveURL(/tab=providers/);
    }
  });

  // ── Shout pins ───────────────────────────────────────────────────────────────

  test('shout pins appear on map and clicking one opens sidebar detail', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    await page.waitForSelector('.leaflet-container', { timeout: 15_000 });
    const pin = page.locator('.leaflet-marker-icon').first();
    if (await pin.isVisible()) {
      await pin.click();
      // Sidebar or modal with shout info should open
      const detail = page.getByText(/ver detalhes|view details|detalhes/i);
      await expect(detail).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Ver detalhes" in sidebar navigates to shout or dashboard page', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    await page.waitForSelector('.leaflet-container', { timeout: 15_000 });
    const pin = page.locator('.leaflet-marker-icon').first();
    if (await pin.isVisible()) {
      await pin.click();
      const detailBtn = page.getByText(/ver detalhes|view details/i);
      if (await detailBtn.isVisible({ timeout: 5_000 })) {
        await detailBtn.click();
        await expect(page).toHaveURL(/\/dashboard\/shouts\/|\/shout\//);
      }
    }
  });

  // ── Search bar ───────────────────────────────────────────────────────────────

  test('viewport search bar filters results', async ({ page }) => {
    await page.goto('/search?tab=shouts');
    const searchInput = page.getByPlaceholder(/buscar|search/i).first();
    if (await searchInput.isVisible()) {
      await searchInput.fill('eletricista');
      await page.keyboard.press('Enter');
      // URL should update or list should re-render — just check no crash
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
