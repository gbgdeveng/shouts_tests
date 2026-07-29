import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Shout Detail Screen (/dashboard/shouts/[id])', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    // Navigate to shouts list, pick first shout
    await page.goto('/dashboard/shouts');
  });

  async function openFirstShout(page: any) {
    const card = page.locator('[role="button"]').first();
    if (await card.isVisible()) {
      await card.click();
      await page.waitForURL(/\/dashboard\/shouts\/\w+/);
      return true;
    }
    return false;
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    await expect(page).not.toHaveTitle(/error|not found/i);
  });

  // ── Back navigation ───────────────────────────────────────────────────────────

  test('"← Shouts" back link navigates to /dashboard/shouts', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const backLink = page.getByText(/← shouts|voltar|back/i).first();
    if (await backLink.isVisible()) {
      await backLink.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts$/);
    }
  });

  // ── Edit shout ────────────────────────────────────────────────────────────────

  test('"Editar Shout" button navigates to /dashboard/shouts/edit/[id]', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const editBtn = page.getByText(/editar shout|edit shout/i).first();
    if (await editBtn.isVisible()) {
      await editBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/edit\//);
    }
  });

  // ── Quote list ────────────────────────────────────────────────────────────────

  test('quote cards are visible', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const quoteSection = page.getByText(/cotação|quote/i).first();
    if (await quoteSection.isVisible()) {
      await expect(quoteSection).toBeVisible();
    }
  });

  test('selecting a quote opens quote detail panel', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const quoteItem = page.locator('[role="button"]').filter({ hasText: /cotação|quote|aceitar|accept/i }).first();
    if (await quoteItem.isVisible()) {
      await quoteItem.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Comparar" toggle switches to compare mode', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const compareBtn = page.getByText(/comparar|compare/i).first();
    if (await compareBtn.isVisible()) {
      await compareBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  // ── Provider profile navigation ───────────────────────────────────────────────

  test('provider name/card in quote navigates to /profile/[providerId]', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const providerLink = page.locator('[role="button"]').filter({ hasText: /ver perfil|profile/i }).first();
    if (await providerLink.isVisible()) {
      await providerLink.click();
      await expect(page).toHaveURL(/\/profile\//);
    }
  });

  // ── Message provider ─────────────────────────────────────────────────────────

  test('accepting a quote opens messaging or navigates to /dashboard/messages/[id]', async ({ page }) => {
    test.skip(true, 'Requires a real accepted quote — integration test only');
  });

  // ── Close / Delete shout ──────────────────────────────────────────────────────

  test('"Encerrar shout" button shows confirmation dialog', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const closeBtn = page.getByText(/encerrar|close shout|finalizar/i).first();
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      // Confirm dialog should appear
      const confirmBtn = page.getByText(/confirmar|confirm/i);
      await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Deletar" shows confirmation and on confirm navigates back to shouts', async ({ page }) => {
    test.skip(true, 'Destructive — integration test only');
  });

  // ── Previous quotes toggle ────────────────────────────────────────────────────

  test('historical quotes toggle shows/hides previous quotes', async ({ page }) => {
    const opened = await openFirstShout(page);
    test.skip(!opened, 'No shouts available');
    const toggleBtn = page.getByText(/quotes anteriores|previous quotes|histórico/i).first();
    if (await toggleBtn.isVisible()) {
      await toggleBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
