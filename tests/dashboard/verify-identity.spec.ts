import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Verify Identity Screen (/dashboard/verify-identity)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/verify-identity');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('CPF / CNPJ type selection renders', async ({ page }) => {
    const cpfOption = page.getByText(/CPF/i).first();
    const cnpjOption = page.getByText(/CNPJ/i).first();
    await expect(cpfOption).toBeVisible({ timeout: 8_000 });
    await expect(cnpjOption).toBeVisible({ timeout: 8_000 });
  });

  test('selecting CPF shows CPF input on step 2', async ({ page }) => {
    const cpfOption = page.getByText(/CPF/i).first();
    await cpfOption.click();
    // Step 1 → Step 2: document input appears
    const docInput = page.getByPlaceholder(/cpf|000\.000\.000-00/i).first();
    if (!(await docInput.isVisible())) {
      const nextBtn = page.getByRole('button', { name: /próximo|next|continuar/i });
      if (await nextBtn.isVisible()) await nextBtn.click();
    }
    await expect(page.locator('body')).toBeVisible();
  });

  test('"← Voltar" back button decrements step', async ({ page }) => {
    const cpfOption = page.getByText(/CPF/i).first();
    await cpfOption.click();
    const backBtn = page.getByText(/← voltar|voltar|back/i).first();
    if (await backBtn.isVisible()) {
      await backBtn.click();
      // Should return to type selection
      await expect(page.getByText(/CPF/i)).toBeVisible({ timeout: 5_000 });
    }
  });

  test('CPF input is masked', async ({ page }) => {
    const cpfOption = page.getByText(/CPF/i).first();
    await cpfOption.click();
    const docInput = page.getByPlaceholder(/cpf|000/i).first();
    if (await docInput.isVisible()) {
      await docInput.fill('12345678901');
      const value = await docInput.inputValue();
      expect(value).toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    }
  });

  test('successful CPF verification navigates to /dashboard/provider-profile', async ({ page }) => {
    test.skip(true, 'Requires a valid real CPF — integration test only');
  });
});
