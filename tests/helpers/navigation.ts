import { Page, expect } from '@playwright/test';

export async function assertNavigatesTo(
  page: Page,
  trigger: () => Promise<void>,
  expectedUrlPattern: string | RegExp,
) {
  await trigger();
  await expect(page).toHaveURL(expectedUrlPattern, { timeout: 10_000 });
}

export async function assertUrlContains(page: Page, fragment: string) {
  await expect(page).toHaveURL(new RegExp(fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
}
