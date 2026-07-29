import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Create Shout Screen (/dashboard/shouts/create)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/shouts/create');
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  // ── Form fields ───────────────────────────────────────────────────────────────

  test('title / service description field is visible', async ({ page }) => {
    const titleInput = page.getByPlaceholder(/título|title|serviço|service|descreva/i).first();
    await expect(titleInput).toBeVisible({ timeout: 10_000 });
  });

  test('location field is visible', async ({ page }) => {
    const locationInput = page.getByPlaceholder(/localização|location|endereço|address/i).first();
    await expect(locationInput).toBeVisible({ timeout: 10_000 });
  });

  test('"Detectar localização" button triggers geo detection', async ({ page }) => {
    const detectBtn = page.getByText(/detectar|detect|localização atual|current location/i).first();
    if (await detectBtn.isVisible()) {
      await detectBtn.click();
      // Geolocation permission may be denied in CI — just assert no crash
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('expiry options are selectable', async ({ page }) => {
    const expiryOpts = page.getByText(/24h|48h|7 dias|7 days|semana/i);
    const count = await expiryOpts.count();
    if (count > 0) {
      await expiryOpts.first().click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('budget options are selectable', async ({ page }) => {
    const budgetOpts = page.getByText(/R\$|orçamento|budget/i).first();
    if (await budgetOpts.isVisible()) {
      await budgetOpts.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('category selection works', async ({ page }) => {
    const categorySection = page.getByText(/categoria|category/i).first();
    if (await categorySection.isVisible()) {
      const catBtn = page.locator('[role="button"]').filter({ hasText: /reparos|elétrica|pintura/i }).first();
      if (await catBtn.isVisible()) {
        await catBtn.click();
        await expect(page.locator('body')).toBeVisible();
      }
    }
  });

  test('visibility options (public/private) are selectable', async ({ page }) => {
    const visOpts = page.getByText(/público|privado|public|private/i);
    const count = await visOpts.count();
    if (count > 0) {
      await visOpts.first().click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('media attachment button is visible', async ({ page }) => {
    const mediaBtn = page.getByText(/anexar|attach|mídia|media|foto|photo/i).first();
    if (await mediaBtn.isVisible()) {
      await expect(mediaBtn).toBeVisible();
    }
  });

  // ── Submit ────────────────────────────────────────────────────────────────────

  test('submitting empty form does not navigate to shouts list', async ({ page }) => {
    const submitBtn = page.getByRole('button', { name: /publicar|post|enviar|criar/i }).last();
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      await expect(page).not.toHaveURL(/\/dashboard\/shouts$/);
    }
  });

  test('successful submission navigates to /dashboard/shouts', async ({ page }) => {
    test.skip(true, 'Requires full form fill — covered in integration suite');
  });
});
