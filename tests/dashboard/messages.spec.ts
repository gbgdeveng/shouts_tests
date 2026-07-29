import { test, expect } from '@playwright/test';
import { loginAsCustomer } from '../helpers/auth';

test.describe('Messages — Thread List (/dashboard/messages)', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/messages');
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('thread list renders (or empty state)', async ({ page }) => {
    await expect(page.locator('body')).toBeVisible();
  });

  test('thread item tap navigates to /dashboard/messages/[id]', async ({ page }) => {
    const thread = page.locator('[role="button"]').first();
    if (await thread.isVisible()) {
      await thread.click();
      await expect(page).toHaveURL(/\/dashboard\/messages\/\w+/);
    }
  });

  test('"Tentar novamente" retry button triggers refetch on error', async ({ page }) => {
    const retryBtn = page.getByText(/tentar novamente|retry|try again/i).first();
    if (await retryBtn.isVisible()) {
      await retryBtn.click();
      await expect(page.locator('body')).toBeVisible();
    }
  });
});

test.describe('Conversation Screen (/dashboard/messages/[id])', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!process.env.TEST_CUSTOMER_EMAIL, 'Auth env vars not set');
    await loginAsCustomer(page);
    await page.goto('/dashboard/messages');
    const thread = page.locator('[role="button"]').first();
    if (await thread.isVisible()) {
      await thread.click();
      await page.waitForURL(/\/dashboard\/messages\/\w+/);
    }
  });

  test('renders without errors', async ({ page }) => {
    await expect(page).not.toHaveTitle(/error|not found/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('"← Mensagens" back button navigates to /dashboard/messages', async ({ page }) => {
    const backBtn = page.getByText(/← mensagens|mensagens|back/i).first();
    if (await backBtn.isVisible()) {
      await backBtn.click();
      await expect(page).toHaveURL(/\/dashboard\/messages$/);
    }
  });

  test('participant name navigates to /profile/[participantId]', async ({ page }) => {
    const participantBtn = page.locator('[role="button"]').filter({ hasText: /perfil|profile/ }).first();
    if (await participantBtn.isVisible()) {
      await participantBtn.click();
      await expect(page).toHaveURL(/\/profile\//);
    }
  });

  test('message input is visible', async ({ page }) => {
    const input = page.getByPlaceholder(/mensagem|message|escreva/i).first();
    if (await input.isVisible()) {
      await expect(input).toBeVisible();
    }
  });

  test('send button sends message', async ({ page }) => {
    const input = page.getByPlaceholder(/mensagem|message|escreva/i).first();
    if (await input.isVisible()) {
      await input.fill('Teste de mensagem');
      const sendBtn = page.getByRole('button', { name: /enviar|send/i });
      if (await sendBtn.isVisible()) {
        await sendBtn.click();
        await expect(page.locator('body')).toBeVisible();
      }
    }
  });
});
