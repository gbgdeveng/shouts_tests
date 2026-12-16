import { expect, test } from '@playwright/test';
import { Api, uniq } from './api';

/** SH-WEBFIX3: everything posted from one home is shown at one point, and each shout there can still be opened from the map. */

const SHOTS = process.env.WEBFIX_SHOTS;

test('three shouts from one home: three pins, each opens its shout', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const api = new Api(request);
  const customer = await api.newUser('Casa');
  await api.verifyPhone(customer);
  // A place of its own for every run, far from the other tests. Each shout is up to 15 m off, as a phone measures.
  const home = { lat: -(12 + Math.random() * 3), lng: -(57 + Math.random() * 3) };
  const titles: string[] = [];
  for (let i = 0; i < 3; i++) {
    const title = `Casa ${i} ${uniq().slice(-6)}`;
    await api.createShout(customer, { lat: home.lat + (Math.random() - 0.5) * 0.00027, lng: home.lng + (Math.random() - 0.5) * 0.00027 }, title);
    titles.push(title);
  }
  const box = `swLat=${home.lat - 0.02}&swLng=${home.lng - 0.02}&neLat=${home.lat + 0.02}&neLng=${home.lng + 0.02}`;
  const { shouts } = await api.call<any>('GET', `/public/search/shouts/viewport?${box}`);
  const ours = shouts.filter((s: any) => titles.includes(s.title));
  expect(ours).toHaveLength(3);
  const points = new Set(ours.map((s: any) => `${s.areaLat},${s.areaLng}`));
  expect(points.size).toBe(1);
  expect(points).not.toContain(`${home.lat},${home.lng}`);

  const context = await browser.newContext({
    locale: 'pt-BR', viewport: { width: 1280, height: 900 }, permissions: ['geolocation'],
    geolocation: { latitude: home.lat, longitude: home.lng },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const opened = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await page.goto('/search?tab=shouts');
    const pins = page.locator('.shout-marker');
    await expect(async () => {
      if ((await pins.count()) < 3 && (await page.locator('.cluster-marker').count())) await page.locator('.cluster-marker').first().click({ timeout: 2000 });
      await page.waitForTimeout(800);
      await expect(pins).toHaveCount(3, { timeout: 2000 });
    }).toPass({ timeout: 45_000 });
    for (let zoom = 0; zoom < 6; zoom++) { // until they no longer touch
      const boxes = (await Promise.all((await pins.all()).map((p) => p.boundingBox()))).map((b) => b!);
      const apart = boxes.every((a, x) => boxes.every((b, y) => x === y || Math.hypot(a.x - b.x, a.y - b.y) > 30));
      if (apart) break;
      await page.locator('.leaflet-control-zoom-in').click();
      await page.waitForTimeout(600);
    }
    if (i === 0 && SHOTS) await page.screenshot({ path: `${SHOTS}/map-pins-one-home.png` });
    await pins.nth(i).click();
    await expect(page.getByText('Detalhes do Grito')).toBeVisible();
    await page.waitForTimeout(800);
    if (i === 0 && SHOTS) await page.screenshot({ path: `${SHOTS}/map-pins-opened.png` });
    // Every title is in the list; the opened one is on the page once more.
    for (const title of titles) if ((await page.getByText(title).count()) > 1) opened.add(title);
    expect(opened.size).toBe(i + 1);
  }
  expect([...opened].sort()).toEqual([...titles].sort());
  await context.close();
});
