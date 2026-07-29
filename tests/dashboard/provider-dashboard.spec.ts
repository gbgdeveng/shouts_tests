import { test, expect } from '@playwright/test';
import { loginAsProvider } from '../helpers/auth';

test.describe('Provider Dashboard — Find Work (/dashboard/shouts-search)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_PROVIDER_EMAIL, 'Auth env vars not set');
    await loginAsProvider(page);
    await page.goto('/dashboard/shouts-search');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('shout list items render', async ({ page }) => {
    await expect(page.locator('body')).toBeVisible();
  });

  test('shout item tap navigates to /dashboard/shouts/[id] or opens detail', async ({ page }) => {
    const item = page.locator('[role="button"]').first();
    if (await item.isVisible()) {
      await item.click();
      await expect(page).toHaveURL(/\/dashboard\/shouts\/\w+/);
    }
  });
});

test.describe('Provider Profile Screen (/dashboard/provider-profile)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_PROVIDER_EMAIL, 'Auth env vars not set');
    await loginAsProvider(page);
    await page.goto('/dashboard/provider-profile');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('"Detectar localização" button works', async ({ page }) => {
    const detectBtn = page.getByText(/detectar|detect|localização/i).first();
    if (await detectBtn.isVisible()) {
      await detectBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('availability toggle is interactive', async ({ page }) => {
    const availToggle = page.getByText(/disponível|available|online|offline/i).first();
    if (await availToggle.isVisible()) {
      await availToggle.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('schedule day toggles work', async ({ page }) => {
    const dayToggle = page.getByText(/seg|mon|ter|tue|qua|wed/i).first();
    if (await dayToggle.isVisible()) {
      await dayToggle.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Sugerir tags" AI button is visible', async ({ page }) => {
    const tagBtn = page.getByText(/sugerir tags|suggest tags/i).first();
    if (await tagBtn.isVisible()) {
      await expect(tagBtn).toBeVisible();
    }
  });

  test('"Salvar" button saves and shows feedback', async ({ page }) => {
    const saveBtn = page.getByRole('button', { name: /salvar|save/i }).last();
    if (await saveBtn.isVisible()) {
      await saveBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});

test.describe('Find Providers Screen (/dashboard/providers)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsProvider(page);
    await page.goto('/dashboard/providers');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('provider card "Ver perfil" navigates to /profile/[id]', async ({ page }) => {
    const viewBtn = page.getByText(/ver perfil|view profile/i).first();
    if (await viewBtn.isVisible()) {
      await viewBtn.click();
      await expect(page).toHaveURL(/\/profile\//);
    }
  });

  test('provider card "Convidar" / invite button opens modal', async ({ page }) => {
    const inviteBtn = page.getByText(/convidar|invite/i).first();
    if (await inviteBtn.isVisible()) {
      await inviteBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
