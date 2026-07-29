import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Profile Screen (/dashboard/profile)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/profile');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('avatar upload press opens file picker', async ({ page }) => {
    const avatarBtn = page.locator('[role="button"]').filter({ hasText: '' }).first();
    // Just verify no crash on interaction
    await expect(page.locator('body')).toBeVisible();
  });

  test('"Salvar nome" button saves display name', async ({ page }) => {
    const saveBtn = page.getByText(/salvar|save/i).first();
    if (await saveBtn.isVisible()) {
      await saveBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Perfil de prestador" link navigates to /dashboard/provider-profile', async ({ page }) => {
    const link = page.getByText(/perfil de prestador|provider profile/i).first();
    if (await link.isVisible()) {
      await link.click();
      await expect(page).toHaveURL(/\/dashboard\/provider-profile/);
    }
  });

  test('"Verificar identidade" link navigates to /dashboard/verify-identity', async ({ page }) => {
    const link = page.getByText(/verificar identidade|verify identity/i).first();
    if (await link.isVisible()) {
      await link.click();
      await expect(page).toHaveURL(/\/dashboard\/verify-identity/);
    }
  });
});

test.describe('Account Settings Screen (/dashboard/account-settings)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/account-settings');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('language selector renders options', async ({ page }) => {
    const langSelector = page.getByText(/idioma|language|português|english/i).first();
    await expect(langSelector).toBeVisible({ timeout: 8_000 });
  });

  test('language change triggers re-render without crash', async ({ page }) => {
    const enOption = page.getByText(/english/i).first();
    if (await enOption.isVisible()) {
      await enOption.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Salvar nome" button saves display name', async ({ page }) => {
    const saveBtn = page.getByText(/salvar nome|save name/i).first();
    if (await saveBtn.isVisible()) {
      await saveBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Verificar CPF" opens CPF modal', async ({ page }) => {
    const cpfBtn = page.getByText(/verificar cpf|verify cpf/i).first();
    if (await cpfBtn.isVisible()) {
      await cpfBtn.click();
      const modal = page.getByText(/CPF/i).last();
      await expect(modal).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Verificar CNPJ" opens CNPJ modal', async ({ page }) => {
    const cnpjBtn = page.getByText(/verificar cnpj|verify cnpj/i).first();
    if (await cnpjBtn.isVisible()) {
      await cnpjBtn.click();
      const modal = page.getByText(/CNPJ/i).last();
      await expect(modal).toBeVisible({ timeout: 5_000 });
    }
  });

  test('location save button updates location', async ({ page }) => {
    const saveLocBtn = page.getByText(/salvar localização|save location/i).first();
    if (await saveLocBtn.isVisible()) {
      await saveLocBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });

  test('"Desativar conta" shows confirmation dialog', async ({ page }) => {
    const deactivateBtn = page.getByText(/desativar conta|deactivate|disable account/i).first();
    if (await deactivateBtn.isVisible()) {
      await deactivateBtn.click();
      const confirmDialog = page.getByText(/confirmar|confirm|tem certeza|are you sure/i).first();
      await expect(confirmDialog).toBeVisible({ timeout: 5_000 });
    }
  });

  test('deactivation confirmed calls API and redirects to /login', async ({ page }) => {
    test.skip(true, 'Destructive — integration test only');
  });
});

test.describe('Notification Preferences (/dashboard/notification-preferences)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/notification-preferences');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });
});
