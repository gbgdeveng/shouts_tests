import { Browser, expect, Page, test } from '@playwright/test';
import { Api, PASSWORD, remotePoint, TestUser, uniq } from './api';

/**
 * SH-WEBFIX3: the web app prints category names in the reader's language, never the backend's keys, and shows only
 * pictures, places, ratings and verifications that exist. WEBFIX_SHOTS=<dir> also saves screenshots of every place.
 */

type Lang = 'PTBR' | 'ENUS';
const LANGS: Lang[] = ['PTBR', 'ENUS'];
const WIDTHS = [1280, 390];
const SHOTS = process.env.WEBFIX_SHOTS;
const NAME = { PTBR: 'Reparo Doméstico', ENUS: 'Home Repair' };
const RAW = /HOME_REPAIR|PERSONAL_SERVICES|\b(CLEANING|LANDSCAPING|AUTOMOTIVE|EMERGENCY|HIGH)\b(?<!⚡ URGENT|🚨 EMERGENCY)/;
const INVENTED = /unsplash\.com|pravatar\.cc|via\.placeholder|New York/;
const PHOTO = 'https://media.example.test/shouts/real-photo.png';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64');

async function open(browser: Browser, lang: Lang, width: number, at: { lat: number; lng: number }, user?: TestUser): Promise<{ page: Page; stock: string[] }> {
  const context = await browser.newContext({
    locale: lang === 'PTBR' ? 'pt-BR' : 'en-US', viewport: { width, height: 900 },
    geolocation: { latitude: at.lat, longitude: at.lng }, permissions: ['geolocation'],
  });
  await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const stock: string[] = [];
  page.on('request', (r) => { if (INVENTED.test(r.url())) stock.push(r.url()); });
  await page.route(PHOTO, (route) => route.fulfill({ contentType: 'image/png', body: PNG }));
  if (user) {
    await page.goto('/login');
    await page.getByPlaceholder(/@/).fill(user.email);
    await page.getByPlaceholder('••••••••').fill(PASSWORD);
    await page.getByText(/^(login|entrar)$/i).last().click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
  }
  return { page, stock };
}

async function check(page: Page, name: string, lang: Lang, width: number): Promise<void> {
  expect(await page.title(), name).toBe('Gritaria');
  const text = await page.locator('body').innerText();
  expect(text, name).not.toMatch(RAW);
  expect(text, name).not.toMatch(INVENTED);
  if (/^(shout|order|explore|search|dashboard)/.test(name)) expect(text, name).not.toMatch(/Carlos R\.|Luana S\.|Marcos P\.|\b0\.0\b/);
  if (SHOTS) await page.waitForTimeout(600); // fade-ins and map tiles
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${lang === 'PTBR' ? 'pt' : 'en'}-${width}.png` });
}

test('categories are localized and nothing is invented, signed out and in', async ({ browser, request }) => {
  test.setTimeout(900_000);
  const api = new Api(request);
  const at = remotePoint();
  const customer = await api.newUser('Verdade');
  await api.verifyPhone(customer);
  const provider = await api.newUser('Oficio');
  await api.makeProvider(provider, at, { tag: 'Deep Cleaning' });
  const id = uniq().slice(-5);
  const post = (title: string, extra: object) => api.call('POST', '/shouts', {
    token: customer.token, expect: [201],
    body: { title, description: 'A torneira pinga sem parar.', category: 'HOME_REPAIR', urgency: 'HIGH', locationLat: at.lat, locationLng: at.lng, budgetMax: 300, ...extra },
  });
  const bare = await post(`Torneira ${id}`, {});
  const withPhoto = await post(`Pintura ${id}`, { photos: [PHOTO], locationLabel: 'Centro' });
  const ordered = await post(`Porta ${id}`, {});
  const order = await api.orderFor(customer, provider, ordered.id);

  for (const lang of LANGS) {
    for (const width of WIDTHS) {
      const { page, stock } = await open(browser, lang, width, at);
      const listOf = async () => { if (width < 768) await page.getByText(/^\d+ (Gritos|Shouts|Profissionais|Providers|Serviços)/i).first().click(); };

      await page.goto('/search?tab=shouts');
      await listOf();
      await expect(page.getByText(bare.title).first()).toBeVisible();
      await expect(page.getByText(NAME[lang]).first()).toBeVisible();
      await check(page, 'search-list', lang, width);
      await page.getByText(bare.title).first().click();
      await expect(page.getByText(/R\$\s?300/).first()).toBeVisible();
      await expect(page.getByTestId('shout-media')).toHaveCount(0);
      await expect(page.getByTestId('shouter-rating')).toHaveCount(0);
      await check(page, 'search-details-no-media', lang, width);
      await page.goto('/search?tab=shouts');
      await listOf();
      await page.getByText(withPhoto.title).first().click();
      await expect(page.getByTestId('shout-media')).toBeVisible();
      expect(await page.getByTestId('shout-media').innerHTML()).toContain(PHOTO);
      await page.getByTestId('shout-media').scrollIntoViewIfNeeded();
      await check(page, 'search-details-real-photo', lang, width);

      await page.goto('/search?tab=providers');
      await listOf();
      await expect(page.getByText(provider.name).first()).toBeVisible();
      if (lang === 'PTBR') await expect(page.getByText('Limpeza Profunda').first()).toBeVisible();
      await check(page, 'search-providers', lang, width);

      await page.goto(`/p/shouts/${bare.id}`);
      await expect(page.getByText(NAME[lang])).toBeVisible();
      await check(page, 'public-preview', lang, width);

      await page.goto('/create-account');
      await page.getByText(lang === 'PTBR' ? 'Posso Ajudar' : 'I Can Help').first().click();
      await expect(page.getByText(NAME[lang])).toBeVisible();
      await page.getByText(NAME[lang]).scrollIntoViewIfNeeded();
      await check(page, 'sign-up', lang, width);

      await page.goto(`/profile/${customer.userId}`);
      await expect(page.getByText(NAME[lang]).first()).toBeVisible();
      await page.getByText(NAME[lang]).first().scrollIntoViewIfNeeded();
      await check(page, 'profile-shouts', lang, width);

      await page.goto('/become-provider');
      await page.waitForLoadState('networkidle');
      await check(page, 'become-provider', lang, width);
      expect(stock, 'stock pictures requested').toEqual([]);
      await page.context().close();

      // After sign-in the account's own language wins over the browser's.
      await api.call('PUT', '/users', { token: customer.token, body: { locale: lang } });
      const signedIn = await open(browser, lang, width, at, customer);
      const me = signedIn.page;
      // This database keeps providers of earlier runs; production has none.
      await me.route('**/public/providers/highlighted*', (route) => route.fulfill({ json: [] }));
      await me.goto('/dashboard');
      await expect(me.getByTestId('suggested-providers-empty')).toBeVisible();
      await me.getByTestId('suggested-providers-empty').scrollIntoViewIfNeeded();
      await check(me, 'dashboard-no-providers', lang, width);
      await me.goto(`/dashboard/shouts/${bare.id}`);
      await expect(me.getByText(NAME[lang]).first()).toBeVisible();
      await check(me, 'shout-detail', lang, width);
      await me.goto(`/dashboard/shouts/${bare.id}/edit`);
      await expect(me.getByText(NAME[lang])).toBeVisible();
      await check(me, 'shout-edit', lang, width);
      await me.goto(`/dashboard/task-orders/${order.id}`);
      await me.getByText(lang === 'PTBR' ? 'Detalhes do Pedido Original' : 'Original Request Details').first().click();
      await expect(me.getByText(NAME[lang]).first()).toBeVisible();
      await me.getByText(NAME[lang]).first().scrollIntoViewIfNeeded();
      await check(me, 'order', lang, width);
      await me.goto('/explore');
      await me.waitForLoadState('networkidle');
      await check(me, 'explore', lang, width);
      expect(signedIn.stock, 'stock pictures requested').toEqual([]);
      await me.context().close();
    }
  }
});
