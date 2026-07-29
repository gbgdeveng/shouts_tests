import { Page } from '@playwright/test';

export const TEST_CUSTOMER = {
  email: process.env.TEST_CUSTOMER_EMAIL || 'customer@test.gritaria.com.br',
  password: process.env.TEST_CUSTOMER_PASSWORD || 'TestPass123!',
};

export const TEST_PROVIDER = {
  email: process.env.TEST_PROVIDER_EMAIL || 'provider@test.gritaria.com.br',
  password: process.env.TEST_PROVIDER_PASSWORD || 'TestPass123!',
};

export async function loginAs(page: Page, user: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByPlaceholder(/e-mail|email/i).fill(user.email);
  await page.getByPlaceholder(/senha|password/i).fill(user.password);
  await page.getByRole('button', { name: /entrar|sign in|login/i }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 15_000 });
}

export async function loginAsCustomer(page: Page) {
  return loginAs(page, TEST_CUSTOMER);
}

export async function loginAsProvider(page: Page) {
  return loginAs(page, TEST_PROVIDER);
}
