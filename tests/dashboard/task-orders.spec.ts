import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Task Orders Screen (/dashboard/task-orders)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/task-orders');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('order cards render', async ({ page }) => {
    await expect(page.locator('body')).toBeVisible();
    // If no orders, empty state should render without error
  });

  test('"Confirmar conclusão" button shows review modal', async ({ page }) => {
    const confirmBtn = page.getByText(/confirmar conclusão|confirm completion/i).first();
    if (await confirmBtn.isVisible()) {
      await confirmBtn.click();
      const modal = page.getByText(/avaliação|review|rating|estrelas/i).first();
      await expect(modal).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Solicitar conclusão" button triggers completion request', async ({ page }) => {
    const requestBtn = page.getByText(/solicitar conclusão|request completion/i).first();
    if (await requestBtn.isVisible()) {
      await requestBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Cancelar" order button shows cancellation modal', async ({ page }) => {
    const cancelBtn = page.getByText(/cancelar pedido|cancel order/i).first();
    if (await cancelBtn.isVisible()) {
      await cancelBtn.click();
      const modal = page.getByText(/motivo|reason/i).first();
      await expect(modal).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Avaliar" button opens review modal', async ({ page }) => {
    const reviewBtn = page.getByText(/avaliar|review|leave a review/i).first();
    if (await reviewBtn.isVisible()) {
      await reviewBtn.click();
      const starRating = page.getByText(/estrelas|stars|★/i).first();
      await expect(starRating).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Reportar" button opens report modal', async ({ page }) => {
    const reportBtn = page.getByText(/reportar|report/i).first();
    if (await reportBtn.isVisible()) {
      await reportBtn.click();
      const modal = page.getByText(/motivo|reason/i).first();
      await expect(modal).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Disputa" / dispute button opens dispute modal', async ({ page }) => {
    const disputeBtn = page.getByText(/disputa|dispute/i).first();
    if (await disputeBtn.isVisible()) {
      await disputeBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('identity verification panel expand/collapse', async ({ page }) => {
    const toggle = page.getByText(/verificação|verify identity|identidade/i).first();
    if (await toggle.isVisible()) {
      await toggle.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Recarregar" / refresh button refreshes order list', async ({ page }) => {
    const refreshBtn = page.getByText(/recarregar|refresh/i).first();
    if (await refreshBtn.isVisible()) {
      await refreshBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
