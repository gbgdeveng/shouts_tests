// The search page keeps its tab in the URL (SH-WEBFIX3), signed out.
import { expect, test, type Page } from '@playwright/test';

const SHOTS = process.env.WEBFIX_SHOTS;
const tab = (page: Page, name: 'Gritos' | 'Profissionais') => page.getByText(name, { exact: true }).locator('visible=true');
const field = (page: Page, mode: 'shouts' | 'providers') =>
  page.getByPlaceholder(mode === 'shouts' ? /tipo de trabalho/ : /tipo de ajuda/).locator('visible=true').first();
/** Which tab shows, by what the page asks the backend for. */
const asks = (page: Page, mode: 'shouts' | 'providers') => page.waitForRequest((r) => r.url().includes(`/public/search/${mode}/viewport`));

for (const width of [1280, 390]) {
  test(`tab, reload, back and forward at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => localStorage.setItem('@gritaria_language', 'PTBR'));
    await page.goto('/');
    await page.goto('/search?tab=shouts&q=');
    await expect(page).toHaveURL(/\/search\?tab=shouts$/);

    // A filter and a map position of its own.
    const maps: string[] = [];
    page.on('request', (r) => r.url().includes('/viewport') && maps.push(r.url()));
    await page.getByText('Emergência', { exact: false }).locator('visible=true').first().click();
    await page.locator('.leaflet-control-zoom-in').click();
    await page.waitForTimeout(1500);
    const box = (url: string) => new URL(url).searchParams.get('swLat');
    const before = maps.at(-1)!;
    expect(before).toContain('filter=emergency');

    const asked = asks(page, 'providers');
    await tab(page, 'Profissionais').click();
    expect(box((await asked).url())).toBe(box(before)); // same map position
    await expect(page).toHaveURL(/\/search\?tab=providers$/);

    maps.length = 0;
    await page.goBack();
    await expect(page).toHaveURL(/\/search\?tab=shouts$/);
    await page.waitForTimeout(1500);
    // Still the same page: nothing was searched again elsewhere, or only in the same place with the same filter.
    for (const url of maps) {
      expect(url).toContain('filter=emergency');
      expect(box(url)).toBe(box(before));
    }
    await page.goForward();
    await expect(page).toHaveURL(/\/search\?tab=providers$/);

    await page.reload();
    await expect(field(page, 'providers')).toBeVisible();
    await expect(page).toHaveURL(/\/search\?tab=providers$/);
    await page.goBack(); // across the reload
    await expect(field(page, 'shouts')).toBeVisible();
    await expect(page).toHaveURL(/\/search\?tab=shouts$/);

    // Leaving the page and coming back.
    await page.goForward();
    await expect(page).toHaveURL(/tab=providers$/);
    if (width > 1000) {
      await page.getByText('Como Funciona').first().click();
      await expect(page).toHaveURL(/how-it-works/);
      await page.goBack();
      await expect(field(page, 'providers')).toBeVisible();
      await expect(page).toHaveURL(/\/search\?tab=providers$/);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/search-providers-pt-${width}.png` });
  });
}

test('text, category and tags go to the search; no empty parameters, no "#"', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('@gritaria_language', 'PTBR'));
  const asked = page.waitForRequest((r) => r.url().includes('/shouts/viewport') && r.url().includes('category=HOME_REPAIR'));
  await page.goto('/search?category=home_repair&tab=shouts');
  await asked;
  await expect(page).toHaveURL(/category=HOME_REPAIR/);
  const chip = page.getByLabel('Remover filtro Reparo Doméstico');
  await expect(chip).toBeVisible();
  expect(await page.locator('body').innerText()).not.toContain('#');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/search-category-pt-1280.png` });

  await chip.click();
  await expect(page).toHaveURL(/\/search\?tab=shouts$/);
  await field(page, 'shouts').fill('torneira');
  await expect(page).toHaveURL(/\/search\?tab=shouts&q=torneira$/);
  await field(page, 'shouts').fill('');
  await expect(page).toHaveURL(/\/search\?tab=shouts$/);

  // Opened from the landing page without a text.
  await page.goto('/');
  await page.getByText('Buscar Profissionais').first().click();
  await expect(page).toHaveURL(/\/search\?tab=providers$/);
});
