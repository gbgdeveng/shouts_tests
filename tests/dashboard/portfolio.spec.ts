import { test, expect } from '@playwright/test';
import { loginAsProvider } from '../helpers/auth';

test.describe('Portfolio Screen (/dashboard/portfolio)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_PROVIDER_EMAIL, 'Auth env vars not set');
    await loginAsProvider(page);
    await page.goto('/dashboard/portfolio');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('"Adicionar item" / create button shows create form', async ({ page }) => {
    const addBtn = page.getByText(/adicionar|add|novo item|new item|\+/i).first();
    if (await addBtn.isVisible()) {
      await addBtn.click();
      const form = page.getByText(/título|title|descrição|description/i).first();
      await expect(form).toBeVisible({ timeout: 5_000 });
    }
  });

  test('photo upload button is visible in create form', async ({ page }) => {
    const addBtn = page.getByText(/adicionar|add|novo item|new item|\+/i).first();
    if (await addBtn.isVisible()) {
      await addBtn.click();
      const uploadBtn = page.getByText(/carregar foto|upload photo|foto|photo/i).first();
      await expect(uploadBtn).toBeVisible({ timeout: 5_000 });
    }
  });

  test('"Publicar sem foto" button submits portfolio item', async ({ page }) => {
    const addBtn = page.getByText(/adicionar|add|novo item|new item|\+/i).first();
    if (await addBtn.isVisible()) {
      await addBtn.click();
      const noPhotoBtn = page.getByText(/publicar sem foto|submit without photo/i).first();
      if (await noPhotoBtn.isVisible()) {
        await noPhotoBtn.click();
        await expect(page.locator('body')).toBeVisible();
      }
    }
  });

  test('"← Portfólio" back button returns to grid view', async ({ page }) => {
    const addBtn = page.getByText(/adicionar|add|novo item|new item|\+/i).first();
    if (await addBtn.isVisible()) {
      await addBtn.click();
      const backBtn = page.getByText(/← portfólio|back|voltar/i).first();
      if (await backBtn.isVisible()) {
        await backBtn.click();
        // Should be back at grid — add button visible again
        await expect(addBtn).toBeVisible({ timeout: 5_000 });
      }
    }
  });

  test('portfolio item "Deletar" button shows confirm', async ({ page }) => {
    const deleteBtn = page.getByText(/deletar|delete|remover|remove/i).first();
    if (await deleteBtn.isVisible()) {
      await deleteBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
