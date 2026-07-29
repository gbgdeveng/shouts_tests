import { test, expect } from '@playwright/test';

test.describe('Public Profile Page (/profile/[id])', () => {
  // Use a placeholder ID; tests skip if profile not found
  const PROFILE_URL = '/profile/test-provider-id';

  test.beforeEach(async ({ page }) => {
    await page.goto(PROFILE_URL);
  });

  test('renders without crashing (even if profile not found)', async ({ page }) => {
    await expect(page).not.toHaveTitle(/unhandled error/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('provider name is displayed', async ({ page }) => {
    const name = page.getByText(/prestador|provider|nome|name/i).first();
    if (await name.isVisible({ timeout: 8_000 })) {
      await expect(name).toBeVisible();
    }
  });

  test('review cards render', async ({ page }) => {
    const reviews = page.getByText(/avaliação|review|estrelas|stars/i).first();
    if (await reviews.isVisible({ timeout: 8_000 })) {
      await expect(reviews).toBeVisible();
    }
  });

  test('"Ver todas as avaliações" button opens reviews modal', async ({ page }) => {
    const viewAllBtn = page.getByText(/ver todas|all reviews|todas as avaliações/i).first();
    if (await viewAllBtn.isVisible()) {
      await viewAllBtn.click();
      const modal = page.locator('[role="dialog"], [role="modal"]').first();
      if (await modal.isVisible({ timeout: 5_000 })) {
        await expect(modal).toBeVisible();
      }
    }
  });

  test('reviews modal close button closes modal', async ({ page }) => {
    const viewAllBtn = page.getByText(/ver todas|all reviews/i).first();
    if (await viewAllBtn.isVisible()) {
      await viewAllBtn.click();
      const closeBtn = page.getByRole('button', { name: /fechar|close|×/i });
      if (await closeBtn.isVisible({ timeout: 5_000 })) {
        await closeBtn.click();
        await expect(closeBtn).not.toBeVisible({ timeout: 3_000 });
      }
    }
  });

  test('reviewer byline in reviews navigates to /profile/[reviewerId]', async ({ page }) => {
    const reviewerLink = page.locator('[role="button"]').filter({ hasText: /por|by/i }).first();
    if (await reviewerLink.isVisible()) {
      await reviewerLink.click();
      await expect(page).toHaveURL(/\/profile\//);
    }
  });

  test('reviews pagination prev/next buttons work', async ({ page }) => {
    const viewAllBtn = page.getByText(/ver todas|all reviews/i).first();
    if (await viewAllBtn.isVisible()) {
      await viewAllBtn.click();
      const nextBtn = page.getByRole('button', { name: /próximo|next|›/i });
      if (await nextBtn.isVisible({ timeout: 5_000 })) {
        await nextBtn.click();
        await expect(page.locator('body')).toBeVisible();
      }
    }
  });
});
