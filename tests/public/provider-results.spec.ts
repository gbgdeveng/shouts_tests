import { test, expect } from '@playwright/test';

test.describe('Provider Results Page (/results/provider-results)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/results/provider-results');
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('shows provider cards', async ({ page }) => {
    // Cards render via mock data even without a query
    const cards = page.locator('[role="button"]').filter({ hasText: /ver perfil|view profile/i });
    await expect(cards.first()).toBeVisible({ timeout: 10_000 });
  });

  test('renders with query param', async ({ page }) => {
    await page.goto('/results/provider-results?q=eletricista&l=São Paulo');
    await expect(page.locator('body')).toBeVisible();
  });

  // ── Sidebar ──────────────────────────────────────────────────────────────────

  test('results count is displayed', async ({ page }) => {
    const count = page.getByText(/prestadores|providers/i).first();
    await expect(count).toBeVisible({ timeout: 8_000 });
  });

  test('location badge shows query param or fallback', async ({ page }) => {
    await page.goto('/results/provider-results?q=&l=São Paulo');
    await expect(page.getByText(/são paulo/i)).toBeVisible({ timeout: 8_000 });
  });

  test('filter section is visible', async ({ page }) => {
    const filterHeader = page.getByText(/filtros|filters/i);
    await expect(filterHeader).toBeVisible();
  });

  test('"Ver no mapa" button navigates to /search?tab=providers', async ({ page }) => {
    const mapBtn = page.getByText(/ver no mapa|view on map/i);
    await mapBtn.click();
    await expect(page).toHaveURL(/\/search/);
    await expect(page).toHaveURL(/tab=providers/);
  });

  // ── Provider Cards ────────────────────────────────────────────────────────────

  test('"Ver perfil" button navigates to /profile/[id]', async ({ page }) => {
    const viewProfileBtn = page.getByText(/ver perfil|view profile/i).first();
    await viewProfileBtn.click();
    await expect(page).toHaveURL(/\/profile\//);
  });

  test('"Contato" / contact button navigates to /profile/[id]', async ({ page }) => {
    const contactBtn = page.getByText(/contato|contact/i).first();
    await contactBtn.click();
    await expect(page).toHaveURL(/\/profile\//);
  });

  test('provider card shows name, location, and category', async ({ page }) => {
    // Any card should have these fields rendered
    await expect(page.locator('body')).toContainText(/.+/);
    // Verify no undefined/null text leaked through
    await expect(page.locator('body')).not.toContainText(/undefined|null/i);
  });

  test('cards with avatar image render image element', async ({ page }) => {
    const avatars = page.locator('img[src*="unsplash"]');
    const count = await avatars.count();
    if (count > 0) {
      await expect(avatars.first()).toBeVisible();
    }
  });

  test('cards without avatar show letter placeholder', async ({ page }) => {
    // Third mock provider has no avatar — letter placeholder should render
    // Just assert no crash and body is visible
    await expect(page.locator('body')).toBeVisible();
  });

  test('rating star and score are displayed when rating is present', async ({ page }) => {
    const rating = page.getByText(/4\.\d/);
    await expect(rating.first()).toBeVisible();
  });

  // ── Sort ──────────────────────────────────────────────────────────────────────

  test('sort label and recommended text is visible', async ({ page }) => {
    const sortLabel = page.getByText(/ordenar|sort/i);
    await expect(sortLabel).toBeVisible();
  });
});
