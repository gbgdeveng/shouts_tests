// SH-WEBFIX3 item 15: the home page field "Cidade, bairro ou CEP" opens the search map at that place, signed out.
// OpenStreetMap is faked; the place is São Luís, far from the São Paulo default, and the browser gives no position.
import { expect, test, type Page, type Request } from '@playwright/test';

const SHOTS = process.env.WEBFIX_SHOTS;
const COHAMA = { lat: -2.5137, lng: -44.2486 };
const PLACE = {
  place_id: 4242, lat: String(COHAMA.lat), lon: String(COHAMA.lng), display_name: 'Cohama, São Luís, Maranhão',
  address: { neighbourhood: 'Cohama', city: 'São Luís', state: 'Maranhão' },
};

/** The map's box, by what the search page asks the backend for. */
const box = (r: Request) => {
  const p = new URL(r.url()).searchParams;
  return { swLat: Number(p.get('swLat')), swLng: Number(p.get('swLng')), neLat: Number(p.get('neLat')), neLng: Number(p.get('neLng')) };
};
const holds = (b: ReturnType<typeof box>, at: { lat: number; lng: number }) =>
  b.swLat < at.lat && at.lat < b.neLat && b.swLng < at.lng && at.lng < b.neLng;
const mapAsks = (page: Page) => page.waitForRequest((r) => r.url().includes('/public/search/providers/viewport'));

for (const width of [1280, 390]) {
  test(`a typed place opens the search map there, signed out, at ${width} px`, async ({ browser }) => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width, height: 844 }, permissions: [] });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('@gritaria_language', 'PTBR'));
    const lookups: string[] = [];
    await page.route('https://nominatim.openstreetmap.org/**', (r) => {
      lookups.push(r.request().url());
      return r.fulfill({ json: [PLACE] });
    });

    await page.goto('/');
    const field = page.getByPlaceholder('Cidade, bairro ou CEP').locator('visible=true').first();
    await field.pressSequentially('Cohama', { delay: 80 });
    await page.waitForTimeout(1500);
    expect(lookups, 'no lookup while typing').toHaveLength(0);
    await field.blur();
    const suggestion = page.getByText('Cohama, São Luís - Maranhão').locator('visible=true').first();
    await expect(suggestion).toBeVisible();
    expect(lookups, 'one lookup on leaving the field').toHaveLength(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-place-suggestion-${width}.png` });
    await suggestion.click();

    const asked = mapAsks(page);
    await page.getByTestId('search-submit').locator('visible=true').first().click();
    await expect(page).toHaveURL(/\/search\?tab=providers&at=-2\.5137%2C-44\.2486$/);
    expect(holds(box(await asked), COHAMA), 'the map opens at the place').toBe(true);
    expect(lookups, 'choosing asks nothing more').toHaveLength(1);
    if (SHOTS) {
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${SHOTS}/home-place-search-${width}.png` });
    }

    // A reload, or the link shared, opens the same place.
    const again = mapAsks(page);
    await page.reload();
    expect(holds(box(await again), COHAMA), 'after a reload too').toBe(true);
    await context.close();
  });
}

test('without a place the search opens as before, and a bad point is dropped from the URL', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('@gritaria_language', 'PTBR'));
  await page.goto('/');
  await page.getByTestId('search-submit').locator('visible=true').first().click();
  await expect(page).toHaveURL(/\/search\?tab=providers$/);
  await page.goto('/search?tab=providers&at=999,1');
  await expect(page).toHaveURL(/\/search\?tab=providers$/);
});
