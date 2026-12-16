import { execFileSync } from 'node:child_process';
import { expect, Page, test } from '@playwright/test';
import { Api, PASSWORD, TestUser } from './api';

/**
 * SH-ENRICHFAST follow-up: no shout without a real point. A typed place is looked up (local fake: Cohama, São Luís, Moema
 * and São Paulo are known, "Maranhão" is only a state), shown to the customer, and refused when it can't be found.
 * Deleting a shout cancels it. PLACE_SHOTS=<dir> also saves screenshots.
 */

const SHOTS = process.env.PLACE_SHOTS;
const COHAMA = { locationLat: -2.5137, locationLng: -44.2486 };

let customer: TestUser;
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  const api = new Api(request);
  customer = await api.newUser('Lugar', { locale: 'pt-BR' });
  await api.verifyPhone(customer);
  await request.dispose();
});

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 760 : 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
};

async function login(page: Page, user: TestUser): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('shouts_locale', 'PTBR'));
  await page.goto('/login');
  await page.getByPlaceholder(/@/).fill(user.email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByText(/^(login|entrar)$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
}

/** Why a city is queued for scraping; empty when it isn't known. */
const scrapeReason = (cityKey: string): string =>
  execFileSync('docker', ['exec', `shouts-local-pg-${process.env.SHOUTS_PG_PORT || '5432'}`, 'psql', '-tA', '-U', 'root', '-d', 'shouts_manager',
    '-c', `SELECT request_reason FROM scrape_coverage WHERE city_key = '${cityKey}'`]).toString().trim();

const shoutsOf = async (api: Api, u: TestUser): Promise<any[]> => api.call('GET', '/shouts', { token: u.token });

test('create: the typed place is shown to check, unknown ones are asked again, and the shout gets the real point', async ({ page, request }) => {
  const api = new Api(request);
  await login(page, customer);
  await page.goto('/dashboard/shouts/create');
  await page.getByPlaceholder(/vazamento na pia hoje/).fill('Consertar vazamento na pia do lugar');
  await page.getByText('Próximo →').click();
  const place = page.getByTestId('basics-location');
  const hint = page.getByTestId('place-hint');
  const next = page.getByTestId('basics-next');

  await next.click();
  await expect(hint).toContainText('Informe onde será o serviço');
  for (const unknown of ['Maranhão', 'xyzzy']) {
    await place.fill(unknown);
    await next.click();
    await expect(hint).toContainText('Não encontramos esse local');
  }
  await shot(page, 'create-not-found');

  const lookups: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/places/lookup')) lookups.push(r.postDataJSON().text); });
  await place.fill('');
  await place.pressSequentially('cohama');
  expect(lookups).toEqual([]);
  await place.blur();
  await expect(hint).toHaveText('Encontramos: Cohama, São Luís - MA. Se não for esse o local, corrija acima.');
  expect(lookups).toEqual(['cohama']);
  await shot(page, 'create-found');

  await next.click();
  await expect(page.getByTestId('create-shout-form')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('post-shout').click();
  await page.waitForURL(/\/dashboard\/shouts$/);
  const shout = (await shoutsOf(api, customer)).find((s) => s.title.includes('do lugar'));
  expect(shout).toMatchObject({ ...COHAMA, locationLabel: 'Cohama, São Luís - MA' });
});

test('"use my location": the shout names its city, and the city is queued for scraping ahead of others', async ({ browser, request }) => {
  const api = new Api(request);
  const name = `Vila ${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`;
  const at = { latitude: -4.2, longitude: -45.3 };
  const context = await browser.newContext({ locale: 'pt-BR', geolocation: at, permissions: ['geolocation'] });
  const page = await context.newPage();
  await page.route('https://nominatim.openstreetmap.org/**', (r) =>
    r.fulfill({ json: { address: { suburb: 'Centro', town: name, state: 'Maranhão', 'ISO3166-2-lvl4': 'BR-MA' } } }));
  await login(page, customer);
  await page.goto('/dashboard/shouts/create');
  await page.getByPlaceholder(/vazamento na pia hoje/).fill('Consertar vazamento na pia daqui');
  await page.getByText('Próximo →').click();
  await page.getByLabel('Usar minha localização').click();
  await expect(page.getByTestId('basics-location')).toHaveValue(`${name} - MA`);
  await page.getByTestId('basics-next').click();
  await expect(page.getByTestId('create-shout-form')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('post-shout').click();
  await page.waitForURL(/\/dashboard\/shouts$/);
  const shout = (await shoutsOf(api, customer)).find((s) => s.title.includes('pia daqui'));
  expect(shout).toMatchObject({ locationLat: at.latitude, locationLng: at.longitude, locationLabel: `${name} - MA` });
  await expect.poll(() => scrapeReason(`ma:${name.toLowerCase()}`)).toBe('SHOUT');
  await context.close();
});

test('edit: a new place moves the shout; an unknown one is not saved', async ({ page, request }) => {
  const api = new Api(request);
  const body = { title: 'Pia para mudar', locationLat: -23.6, locationLng: -46.66, locationLabel: 'Moema, SP' };
  const { id } = await api.call('POST', '/shouts', { token: customer.token, body, expect: [201] });
  await login(page, customer);
  await page.goto(`/dashboard/shouts/${id}/edit`);
  const place = page.getByTestId('edit-shout-location');
  await expect(place).toHaveValue('Moema, SP');

  await place.fill('xyzzy');
  await place.blur();
  await expect(page.getByTestId('place-hint')).toContainText('Não encontramos');
  await place.fill('01001-000');
  await place.blur();
  await expect(page.getByTestId('place-hint')).toContainText('Sé, São Paulo - SP');
  await place.fill('Cohama');
  await place.blur();
  await expect(page.getByTestId('place-hint')).toContainText('Cohama, São Luís - MA');
  await shot(page, 'edit-found');
  await page.getByText(/^salvar/i).last().click();
  await expect.poll(async () => (await api.call('GET', `/shouts/${id}`, { token: customer.token })).locationLat).toBe(COHAMA.locationLat);
});

test('installed apps: a typed place without a point is looked up, and refused with a readable reason', async ({ request }) => {
  const api = new Api(request);
  const post = (body: object, expected: number) => api.call('POST', '/shouts', { token: customer.token, body: { title: 'Pia de app antigo', ...body }, expect: [expected] });
  expect(await post({ locationLabel: 'Cohama, São Luís' }, 201)).toMatchObject(COHAMA);
  for (const body of [{}, { locationLat: 0, locationLng: 0 }, { locationLabel: 'Maranhão' }, { locationLabel: 'aproximado' }, { locationLat: 38.7, locationLng: -9.1 }]) {
    const refused = await post(body, 400);
    expect(refused).toMatchObject({ error: 'LocationRequired', message: expect.stringContaining('Informe o CEP') });
  }
  expect(await api.status('POST', '/places/lookup', { body: { text: 'Cohama' } })).toBe(401);
});

test('delete: the shout is cancelled, the provider keeps the chat with a note, a live job forbids it', async ({ page, request }) => {
  const api = new Api(request);
  const provider = await api.newUser('Prestador Lugar');
  const at = { lat: -3 - Math.random() * 4, lng: -58 - Math.random() * 10 };
  await api.makeProvider(provider, at);
  const shout = await api.createShout(customer, at, 'Pia para cancelar');
  await api.call('POST', `/shouts/${shout.id}/interest`, { token: provider.token, body: {} });

  await login(page, customer);
  await page.goto(`/dashboard/shouts/${shout.id}`);
  await page.getByTestId('cancel-shout').click();
  await expect(page.getByText(/O grito sai da busca e do mapa/)).toBeVisible();
  await page.getByTestId('cancel-shout-confirm').scrollIntoViewIfNeeded();
  await shot(page, 'cancel-confirm');
  await page.getByTestId('cancel-shout-confirm').click();
  await page.waitForURL(/\/dashboard\/shouts$/);

  expect((await shoutsOf(api, customer)).find((s) => s.id === shout.id).status).toBe('CANCELLED');
  expect((await api.call('GET', '/shouts/active', { token: customer.token })).map((s: any) => s.id)).not.toContain(shout.id);
  expect(await api.status('GET', `/public/shouts/${shout.id}/preview`)).toBe(404);

  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies();
  await api.verifyPhone(provider);
  await login(page, provider);
  await page.goto('/dashboard/messages');
  await expect(page.getByText(/Re: Pia para cancelar · Grito cancelado/)).toBeVisible();
  await shot(page, 'chat-cancelled');

  // With a job in progress it is refused.
  const busy = await api.createShout(customer, at, 'Pia em andamento');
  const quote = await api.call('POST', `/shouts/${busy.id}/quotes`, { token: provider.token, body: { price: 100 }, expect: [200, 201] });
  await api.call('PUT', `/quotes/${quote.id}/accept`, { token: customer.token, body: {} });
  expect(await api.call('DELETE', `/shouts/${busy.id}`, { token: customer.token, expect: [409] })).toMatchObject({ error: 'ShoutHasLiveOrder' });
});

test('request a quote: asks where, and the shout gets that point', async ({ browser, request }) => {
  const api = new Api(request);
  const provider = await api.newUser('Orcamento Lugar');
  await api.makeProvider(provider, { lat: -2.52, lng: -44.25 });
  const context = await browser.newContext({ locale: 'pt-BR', geolocation: { latitude: -2.52, longitude: -44.25 }, permissions: ['geolocation'] });
  const page = await context.newPage();
  await login(page, customer);
  await page.goto('/dashboard');
  await page.getByText('Solicitar Orçamento', { exact: true }).first().click();
  const title = `Pia pelo orçamento ${Date.now()}`;
  await page.getByPlaceholder('Título').last().fill(title);
  const send = page.getByText('Enviar Solicitação');
  await send.click();
  await expect(page.getByTestId('place-hint')).toContainText('Informe onde será o serviço');
  await page.getByTestId('request-quote-location').fill('Cohama');
  await page.getByTestId('request-quote-location').blur();
  await expect(page.getByTestId('place-hint')).toContainText('Cohama, São Luís - MA');
  await shot(page, 'quote-request');
  await send.click();
  await expect.poll(async () => (await shoutsOf(api, customer)).find((s) => s.title === title)).toMatchObject(COHAMA);
  await context.close();
});

test('the API gateway does not know the lookup yet (403): still logged in, a CEP works, other text asks for one', async ({ page }) => {
  await login(page, customer);
  await page.route('**/places/lookup', (r) => r.fulfill({
    status: 403, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"message":"Missing Authentication Token"}',
  }));
  await page.goto('/dashboard/shouts/create');
  await page.getByPlaceholder(/vazamento na pia hoje/).fill('Consertar vazamento na pia sem rota');
  await page.getByText('Próximo →').click();
  const place = page.getByTestId('basics-location');
  await place.fill('Cohama');
  await place.blur();
  await expect(page.getByTestId('place-hint')).toContainText('Informe o CEP ou use sua localização');
  await place.fill('01001-000');
  await place.blur();
  await expect(page.getByTestId('place-hint')).toContainText('Sé, São Paulo - SP');
  expect(new URL(page.url()).pathname).toBe('/dashboard/shouts/create');
});
