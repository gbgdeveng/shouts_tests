import { Browser, expect, Page, test } from '@playwright/test';
import { Api, API_URL, PASSWORD, TestUser } from './api';

/**
 * SH-TAGPICKER: providers pick tags from a short sample and an autocomplete box; the app never loads the whole catalog.
 * TAG_PICKER_SHOTS=<dir> also saves screenshots at three widths in both languages.
 */

const SHOTS = process.env.TAG_PICKER_SHOTS;
const AT = { lat: -23.55, lng: -46.63 };
interface Tag { id: string; name: string; localizedName?: string | null }

const tags = (api: Api, query: string) => api.call<Tag[]>('GET', `/public/tags?${query}`);

async function verifyPhone(api: Api, u: TestUser): Promise<void> {
  const digits = u.phone.replace(/\D/g, '');
  await api.call('POST', '/users/auth/phone/send-code', { token: u.token });
  const code = await Api.eventually('the SMS code', async () =>
    (await api.outbox()).find((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits))?.body.match(/\b(\d{6})\b/)?.[1]);
  await api.call('POST', '/users/auth/phone/verify', { token: u.token, body: { code } });
}

async function openProfile(browser: Browser, user: TestUser, lang: 'PTBR' | 'ENUS'): Promise<{ page: Page; tagRequests: string[] }> {
  const context = await browser.newContext({ locale: lang === 'PTBR' ? 'pt-BR' : 'en-US' });
  await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const tagRequests: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().startsWith(`${API_URL}/public/tags`)) tagRequests.push(r.url());
  });
  await page.goto('/login');
  await page.getByPlaceholder(/@/).fill(user.email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByText(/^(login|entrar)$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
  await page.goto('/dashboard/provider-profile');
  await expect(page.getByTestId('tag-picker')).toBeVisible({ timeout: 60_000 });
  return { page, tagRequests };
}

test('API: the full list stays; sample and search are bounded, bilingual and leave out picks', async ({ request }) => {
  const api = new Api(request);
  expect((await tags(api, 'locale=pt-BR')).length).toBeGreaterThan(50);
  expect((await tags(api, 'limit=1000')).length).toBe(20);
  const sample = await tags(api, 'locale=pt-BR&limit=10&selected=');
  expect(sample).toHaveLength(10);
  const next = await tags(api, `limit=10&selected=${sample.map((t) => t.id).join(',')}`);
  expect(next.filter((t) => sample.some((s) => s.id === t.id))).toEqual([]);
  for (const [q, name] of [['cabel', 'haircut'], ['eletric', 'electrical'], ['encan', 'plumbing'], ['ELÉTR', 'electrical']]) {
    for (const locale of ['pt-BR', 'en-US']) {
      const found = (await tags(api, `locale=${locale}&limit=10&q=${encodeURIComponent(q)}`)).map((t) => t.name.toLowerCase());
      expect(found, `${q} in ${locale}`).toContain(name);
    }
  }
  expect(await tags(api, 'q=e')).toEqual([]);
});

test('Web: search, pick and remove with the keyboard, save, reload', async ({ browser, request }) => {
  const api = new Api(request);
  const user = await api.newUser('TagPicker');
  await verifyPhone(api, user);
  await api.makeProvider(user, AT, { tag: 'Plumbing' });
  const [plumbing] = await tags(api, 'q=plumbing');
  const haircut = (await tags(api, 'locale=pt-BR&q=cabel')).find((t) => t.name.toLowerCase() === 'haircut')!;

  const { page, tagRequests } = await openProfile(browser, user, 'PTBR');
  const options = page.getByTestId(/^tag-option-/);
  await expect(page.getByTestId(`tag-picked-${plumbing.id}`)).toHaveText('Encanamento');
  await expect(options).toHaveCount(10);

  const search = page.getByTestId('tag-picker-search');
  await search.focus();
  await page.keyboard.type('cabel');
  const result = page.getByTestId(`tag-option-${haircut.id}`);
  await expect(result).toHaveText('Corte de Cabelo');
  for (let i = 0; i < 12 && !(await result.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(result).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId(`tag-picked-${haircut.id}`)).toBeVisible();

  await page.getByTestId(`tag-picked-${plumbing.id}`).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId(`tag-picked-${plumbing.id}`)).toHaveCount(0);
  await expect(page.getByTestId(`tag-picked-${haircut.id}`)).toBeFocused();

  await search.fill('zzzz');
  await expect(page.getByTestId('tag-picker-empty')).toBeVisible();
  await search.fill('');
  await expect(page.getByTestId(`tag-option-${plumbing.id}`)).toBeVisible(); // a removed pick can be picked again

  await page.getByTestId('tags-save').click();
  await expect.poll(async () => (await api.call('GET', '/users/me/provider-profile', { token: user.token })).tagIds).toEqual([haircut.id]);
  await page.reload();
  await expect(page.getByTestId(`tag-picked-${haircut.id}`)).toBeVisible({ timeout: 60_000 });

  expect(tagRequests.length).toBeGreaterThan(0);
  expect(tagRequests.filter((url) => !new URL(url).searchParams.has('limit')), 'no request for the whole catalog').toEqual([]);
  await page.context().close();
});

test('API: a profile save without a tag list keeps the tags; an empty list clears them', async ({ request }) => {
  const api = new Api(request);
  const user = await api.newUser('TagKeep');
  await verifyPhone(api, user);
  await api.makeProvider(user, AT, { tag: 'Plumbing' });
  const save = (body: object) => api.call<{ tagIds: string[] }>('PUT', '/users/me/provider-profile', { token: user.token, body });
  expect((await save({ serviceRadiusKm: 12 })).tagIds).toHaveLength(1);
  expect((await save({ serviceRadiusKm: 12, tagIds: null })).tagIds).toHaveLength(1);
  expect((await save({ tagIds: [] })).tagIds).toEqual([]);
});

test('Web: a profile that fails to load shows an error with retry, never an empty form', async ({ browser, request }) => {
  const api = new Api(request);
  const user = await api.newUser('TagLoadError');
  await verifyPhone(api, user);
  await api.makeProvider(user, AT, { tag: 'Plumbing' });
  const { page } = await openProfile(browser, user, 'PTBR');

  const profile = `${API_URL}/users/me/provider-profile`;
  const saves: string[] = [];
  page.on('request', (r) => { if (r.method() === 'PUT') saves.push(r.url()); });
  await page.route(profile, (route) => (route.request().method() === 'GET'
    ? route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"X","message":"x"}' })
    : route.continue()));
  await page.reload();
  await expect(page.getByTestId('profile-load-error')).toContainText('Não foi possível carregar seu perfil.');
  await expect(page.getByTestId('tag-picker')).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-PTBR-load-error.png` });
  await page.unroute(profile);
  await page.getByTestId('profile-load-retry').click();
  await expect(page.getByTestId(/^tag-picked-/)).toHaveText(['Encanamento']);
  expect(saves.filter((u) => u.includes('provider-profile'))).toEqual([]);
});

test('Screenshots at three widths in both languages', async ({ browser, request }) => {
  test.skip(!SHOTS, 'set TAG_PICKER_SHOTS');
  const api = new Api(request);
  for (const lang of ['PTBR', 'ENUS'] as const) {
    // The saved language wins over the browser's, so each language needs its own user.
    const user = await api.newUser('TagShots', { locale: lang === 'PTBR' ? 'pt-BR' : 'en-US' });
    await verifyPhone(api, user);
    await api.makeProvider(user, AT, { tag: 'Plumbing' });
    const { page } = await openProfile(browser, user, lang);
    await expect(page.getByTestId('tag-picker-search')).toHaveAttribute('placeholder', lang === 'PTBR' ? 'Buscar tags' : 'Search tags');
    for (const [size, width, height] of [['narrow', 320, 640], ['phone', 390, 844], ['desktop', 1280, 900]] as const) {
      await page.setViewportSize({ width, height });
      const picker = page.getByTestId('tag-picker');
      await expect(page.getByTestId(/^tag-option-/).first()).toBeVisible();
      await picker.screenshot({ path: `${SHOTS}/web-${lang}-${size}-sample.png` });
      await page.getByTestId('tag-picker-search').fill(lang === 'PTBR' ? 'cabel' : 'hair');
      await expect(page.getByTestId(/^tag-option-/).first()).toBeVisible();
      await picker.screenshot({ path: `${SHOTS}/web-${lang}-${size}-search.png` });
      const overflow = await picker.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${lang} ${size}: nothing cut off sideways`).toBeLessThanOrEqual(0);
      await page.getByTestId('tag-picker-search').fill('');
    }
    await page.context().close();
  }
});
