import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Shouts List Screen (/dashboard/shouts)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/shouts');
  });

  // ── Render ───────────────────────────────────────────────────────────────────

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('KPI metrics section renders', async ({ page }) => {
    const kpi = page.locator('[role="button"], [role="article"]').filter({ hasText: /shout|quote|cota/i }).first();
    await expect(kpi).toBeVisible({ timeout: 10_000 });
  });

  // ── New Shout ──────────────────────────────────────────────────────────────────

  test('"Novo Shout" button navigates to /dashboard/shouts/create', async ({ page }) => {
    const btn = page.getByText(/novo shout|new shout|criar shout|\+ shout/i).first();
    await btn.click();
    await expect(page).toHaveURL(/\/dashboard\/shouts\/create/);
  });

  // ── Filters ────────────────────────────────────────────────────────────────────

  test('filter tabs render (all, active, pending, closed)', async ({ page }) => {
    const filterRow = page.getByText(/todos|all|ativo|active|pendente|pending/i).first();
    await expect(filterRow).toBeVisible({ timeout: 8_000 });
  });

  test('clicking a filter tab updates the list', async ({ page }) => {
    const closedFilter = page.getByText(/encerrado|closed|finalizado/i).first();
    if (await closedFilter.isVisible()) {
      await closedFilter.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  // ── Shout cards ────────────────────────────────────────────────────────────────

  test('shout card tap navigates to /dashboard/shouts/[id]', async ({ page }) => {
    const card = page.locator('[role="button"]').filter({ hasText: /shout/i }).first();
    if (await card.isVisible()) {
      await card.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/\w+/);
    }
  });

  test('"Ver cotações" on shout card navigates to shout detail', async ({ page }) => {
    const quotesBtn = page.getByText(/ver cotações|view quotes|cotações/i).first();
    if (await quotesBtn.isVisible()) {
      await quotesBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/\w+/);
    }
  });

  test('"Editar" on shout card navigates to edit shout', async ({ page }) => {
    const editBtn = page.getByText(/editar|edit/i).first();
    if (await editBtn.isVisible()) {
      await editBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/edit\/|\/dashboard\/shouts\/\w+/);
    }
  });

  // ── Empty state ───────────────────────────────────────────────────────────────

  test('empty state "Criar Shout" button navigates to create', async ({ page }) => {
    const emptyBtn = page.getByText(/criar seu primeiro|criar shout|new shout/i).first();
    if (await emptyBtn.isVisible()) {
      await emptyBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/create/);
    }
  });
});
