import { test, expect } from '@playwright/test';

test.describe('Safety Page (/safety)', () => {
  test('renders without errors', async ({ page }) => {
    await page.goto('/safety');
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });
});
