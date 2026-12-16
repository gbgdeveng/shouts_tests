import { Browser, expect, Page, test } from '@playwright/test';
import { Api, API_URL, PASSWORD, TestUser } from './api';

/**
 * SH-ENRICHFAST: the customer answers the basic questions while the AI works. Uses the backend's fake AI service
 * (`/local/fake/ai/control`): each part answers after a delay, or is down. The web must work with a backend that still
 * makes the two calls one after the other: run with ENRICH_OLD_BACKEND=1 against one (skips the API timing tests).
 * ENRICH_SHOTS=<dir> also saves screenshots at three widths in both languages.
 */

const SHOTS = process.env.ENRICH_SHOTS;
const OLD_BACKEND = !!process.env.ENRICH_OLD_BACKEND;
const TEXT = {
  PTBR: { intent: /vazamento na pia hoje/, next: 'Próximo →', wait: 'Só mais um instante…', use: 'Usar sugestões', title: /título/i },
  ENUS: { intent: /fix my water line/, next: 'Next →', wait: 'Just a moment…', use: 'Use suggestions', title: /title/i },
};
type Lang = keyof typeof TEXT;

interface Part { up: boolean; delayMs: number }
const DOWN: Part = { up: false, delayMs: 0 };
const after = (delayMs: number): Part => ({ up: true, delayMs });

/** Letters only: long digit runs are masked as phone numbers before the AI sees the text. */
const word = () => Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const newText = () => `Consertar vazamento na pia ${word()}`;

async function fakeAi(api: Api, enrich: Part, tags: Part = enrich): Promise<void> {
  expect((await api.internal('POST', '/local/fake/ai/control', { enrich, tags })).status).toBe(204);
}
const asked = async (api: Api) => (await api.internal<{ enrich: string[]; tags: string[] }>('GET', '/local/fake/ai/control')).body;

async function openCreate(browser: Browser, lang: Lang = 'PTBR', width = 1280, email = customer.email): Promise<Page> {
  const context = await browser.newContext({ locale: lang === 'PTBR' ? 'pt-BR' : 'en-US', viewport: { width, height: width < 500 ? 760 : 900 } });
  await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto('/login');
  await page.getByPlaceholder(/@/).fill(email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByText(/^(login|entrar)$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
  await page.goto('/dashboard/shouts/create');
  return page;
}

async function writeNeed(page: Page, text: string, lang: Lang = 'PTBR'): Promise<void> {
  await page.getByPlaceholder(TEXT[lang].intent).fill(text);
  await page.getByText(TEXT[lang].next).click();
  await expect(page.getByTestId('create-shout-basics')).toBeVisible({ timeout: 1000 });
}

/** Nobody gets past the basics without a place that was found. */
async function answerPlace(page: Page): Promise<void> {
  await page.getByTestId('basics-location').fill('São Paulo, SP');
  await page.getByTestId('basics-location').blur();
  await expect(page.getByTestId('place-hint')).toContainText('São Paulo - SP');
}

async function answerBasics(page: Page): Promise<void> {
  await answerPlace(page);
  await page.getByRole('radio', { name: '1 semana' }).click();
  await page.getByRole('radio', { name: 'R$ 100–500' }).click();
}

const titleBox = (page: Page) => page.getByTestId('create-shout-form').getByRole('textbox').first();

/** Posts, then reads the shout back through the API. */
async function post(page: Page, api: Api, session: TestUser): Promise<any> {
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url() === `${API_URL}/shouts`, { timeout: 15_000 });
  await page.getByTestId('post-shout').click();
  const response = await created;
  expect(response.status()).toBe(201);
  await page.waitForURL(/\/dashboard\/shouts$/);
  const sent = response.request().postDataJSON();
  const shout = await api.call('GET', `/shouts/${(await response.json()).id}`, { token: session.token });
  return { ...shout, sentTagIds: sent.tagIds };
}

// An account of its own: the app follows the language saved on the account, and other tests change the shared one.
let customer: TestUser;
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext();
  const api = new Api(request);
  customer = await api.newUser('EnrichFast', { locale: 'pt-BR' });
  await api.verifyPhone(customer);
  await request.dispose();
});
test.afterEach(async ({ request }) => fakeAi(new Api(request), DOWN));

test('normal AI: basics at once, only the new question, form filled in, one request per text', async ({ browser, request }) => {
  const api = new Api(request);
  await fakeAi(api, after(300));
  const page = await openCreate(browser);
  const text = newText();
  await writeNeed(page, text);
  await expect(page.getByTestId('ai-status')).toHaveText('Sugestões prontas.');
  await answerBasics(page);
  await page.getByTestId('basics-next').click();
  await expect(page.getByText('De onde vem a água?')).toBeVisible();
  await expect(page.getByText('1 / 1')).toBeVisible();
  await page.getByPlaceholder('De onde vem a água?').fill('Do cano');
  await page.getByText('Próximo →').click();
  await expect(titleBox(page)).toHaveValue(`Pedido: ${text}`);

  // Back to the start and forward again with the same text: everything is still there, and the AI is not asked again.
  for (const step of ['create-shout-question', 'create-shout-basics']) {
    await page.getByTestId('create-shout-back').click();
    await expect(page.getByTestId(step)).toBeVisible();
  }
  await expect(page.getByTestId('basics-location')).toHaveValue('São Paulo, SP');
  await page.getByTestId('create-shout-back').click();
  await writeNeed(page, text);
  await page.getByTestId('basics-next').click();
  await page.getByText('Próximo →').click();
  expect(await asked(api)).toEqual({ enrich: [text], tags: [text] });

  const shout = await post(page, api, customer);
  expect(shout).toMatchObject({ title: `Pedido: ${text}`, category: 'HOME_REPAIR', locationLabel: 'São Paulo - SP', budgetMax: 500 });
  expect(shout.attributes).toMatchObject({ comodo: 'cozinha', leak_source: 'Do cano' });
  expect(shout.sentTagIds.length).toBeGreaterThan(0);
});

test('slow AI: the page does not move when it answers, and an early customer goes on after 3 s', async ({ browser, request }) => {
  const api = new Api(request);
  await fakeAi(api, after(6000), after(3000));
  const page = await openCreate(browser, 'PTBR', 390);
  const text = newText();
  await writeNeed(page, text);
  await answerBasics(page);
  const next = page.getByTestId('basics-next');
  const place = await next.boundingBox();
  const start = Date.now();
  await next.click();
  await expect(page.getByTestId('ai-status')).toHaveText(TEXT.PTBR.wait);
  await expect(next).toHaveAttribute('aria-busy', 'true');
  expect(await next.boundingBox()).toEqual(place);
  await expect(page.getByTestId('create-shout-form')).toBeVisible();
  expect(Date.now() - start).toBeLessThan(4500);
  await expect(titleBox(page)).toHaveValue(text);
  await titleBox(page).fill('Meu título');

  // The late answer only offers itself; nothing moves until the tap.
  const postPlace = await page.getByTestId('post-shout').boundingBox();
  await expect(page.getByTestId('use-late-ai')).toBeVisible({ timeout: 15_000 });
  expect(await page.getByTestId('post-shout').boundingBox()).toEqual(postPlace);
  await expect(page.getByTestId('suggested-tags')).toHaveCount(0);
  await page.getByTestId('use-late-ai').click();
  await expect(page.getByTestId('suggested-tags')).toBeVisible();
  await expect(titleBox(page)).toHaveValue('Meu título');
  const shout = await post(page, api, customer);
  expect(shout).toMatchObject({ title: 'Meu título', description: 'Descrição sugerida pela IA.' });
  expect(shout.sentTagIds.length).toBeGreaterThan(0);
  const calls = await asked(api);
  expect(calls.enrich.length + calls.tags.length).toBe(2);
});

test('slow AI: posting at once without tags still sends the AI tags', async ({ browser, request }) => {
  const api = new Api(request);
  await fakeAi(api, after(5000), after(1500));
  const page = await openCreate(browser);
  const text = newText();
  await writeNeed(page, text);
  await answerPlace(page);
  await page.getByTestId('basics-next').click();
  await expect(page.getByTestId('create-shout-form')).toBeVisible();
  const shout = await post(page, api, customer);
  expect(shout).toMatchObject({ title: text, category: 'HOME_REPAIR' });
  expect(shout.sentTagIds.length).toBeGreaterThan(0);
});

test('changed text: the old answer does not come back', async ({ browser, request }) => {
  const api = new Api(request);
  await fakeAi(api, after(2500), after(100));
  const page = await openCreate(browser);
  await writeNeed(page, newText());
  await page.getByTestId('create-shout-back').click();
  await fakeAi(api, after(3500), after(100));
  const second = newText();
  await writeNeed(page, second);
  await page.waitForTimeout(2800); // the first answer is in by now
  await expect(page.getByTestId('ai-status')).toContainText('Estamos preparando');
  await expect(page.getByTestId('ai-status')).toHaveText('Sugestões prontas.');
  await answerPlace(page);
  await page.getByTestId('basics-next').click();
  await page.getByText('Próximo →').click();
  await expect(titleBox(page)).toHaveValue(`Pedido: ${second}`);
});

test('failing AI: the keyword tags fill in, and the shout can be posted', async ({ browser, request }) => {
  const api = new Api(request);
  await fakeAi(api, DOWN);
  const page = await openCreate(browser);
  await writeNeed(page, newText());
  await answerBasics(page);
  await page.getByTestId('basics-next').click();
  await expect(page.getByTestId('create-shout-form')).toBeVisible();
  expect((await post(page, api, customer)).sentTagIds.length).toBeGreaterThan(0);
});

test('no answer from our server at all: the customer still gets the form', async ({ browser }) => {
  const page = await openCreate(browser);
  await page.route('**/shouts/enrich', (r) => r.abort());
  const text = newText();
  await writeNeed(page, text);
  await answerPlace(page);
  await page.getByTestId('basics-next').click();
  await expect(titleBox(page)).toHaveValue(text);
  await expect(page.getByTestId('late-ai')).toContainText('Sem sugestões desta vez');
});

test('more tags: search with the keyboard; a late AI answer keeps the customer\'s picks', async ({ browser, request }) => {
  const api = new Api(request);
  const haircut = (await api.call<any[]>('GET', '/public/tags?locale=pt-BR&q=cabel&limit=10')).find((t) => t.name.toLowerCase() === 'haircut')!;
  await fakeAi(api, after(9000), after(100));
  const page = await openCreate(browser);
  const tagRequests: string[] = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/public/tags') tagRequests.push(r.url()); });
  await writeNeed(page, newText());
  await answerPlace(page);
  await page.getByTestId('basics-next').click();
  await page.getByText('Mais opções').click();
  await expect(page.getByTestId(/^tag-option-/)).toHaveCount(10);
  await page.getByTestId('tag-picker-search').focus();
  await page.keyboard.type('cabel');
  const result = page.getByTestId(`tag-option-${haircut.id}`);
  await expect(result).toHaveText('Corte de Cabelo');
  for (let i = 0; i < 12 && !(await result.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page.getByTestId(`tag-picked-${haircut.id}`)).toBeVisible();

  await page.getByTestId('use-late-ai').click({ timeout: 15_000 });
  const suggested = page.getByTestId('suggested-tags').getByRole('checkbox');
  await expect(suggested.first()).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId(/^tag-picked-/)).toHaveCount(1);
  await suggested.first().click(); // the customer may still take one
  await expect(page.getByTestId(/^tag-picked-/)).toHaveCount(2);
  const shout = await post(page, api, customer);
  expect(shout.sentTagIds).toHaveLength(2);
  expect(shout.sentTagIds).toContain(haircut.id);
  expect(tagRequests.length).toBeGreaterThan(0);
  expect(tagRequests.filter((url) => !new URL(url).searchParams.has('limit')), 'no request for the whole catalog').toEqual([]);
});

for (const [width, height] of [[390, 760], [1280, 900]]) {
  test(`every step starts at the same place in the top half (${width} px)`, async ({ browser, request }) => {
    const api = new Api(request);
    await fakeAi(api, after(100));
    const page = await openCreate(browser, 'PTBR', width);
    const box = async (step: string) => {
      const b = (await page.getByTestId(step).boundingBox())!;
      return { x: b.x, y: b.y, width: b.width };
    };
    await expect(page.getByTestId('create-shout-intent')).toBeVisible();
    const first = await box('create-shout-intent');
    expect(first.y).toBeLessThan(height / 3);
    if (width < 600) {
      // With a phone keyboard open, the text box and the button are still on the screen
      await page.setViewportSize({ width, height: 430 });
      expect(await box('create-shout-intent')).toEqual(first);
      await expect(page.getByPlaceholder(TEXT.PTBR.intent)).toBeInViewport({ ratio: 1 });
      await expect(page.getByText('Próximo →')).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width, height });
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-0-text-pt-${width}.png` });
    await writeNeed(page, newText());
    expect(await box('create-shout-basics')).toEqual(first);
    await expect(page.getByTestId('ai-status')).toHaveText('Sugestões prontas.');
    await answerPlace(page);
    await page.getByTestId('basics-next').click();
    await expect(page.getByTestId('create-shout-question')).toBeVisible();
    expect(await box('create-shout-question')).toEqual(first);
    await page.getByText('Próximo →').click();
    await expect(page.getByTestId('create-shout-form')).toBeVisible();
    expect(await box('create-shout-form')).toEqual(first);
  });
}

test.describe('API', () => {
  test.skip(OLD_BACKEND, 'the old backend makes the calls one after the other');

  const enrich = async (api: Api) => {
    const start = Date.now();
    const body = await api.call('POST', '/shouts/enrich', { token: customer.token, body: { intent: newText(), locale: 'pt-BR' } });
    return { body, ms: Date.now() - start };
  };

  test('both calls run at the same time', async ({ request }) => {
    const api = new Api(request);
    await fakeAi(api, after(4000), after(3500));
    const { body, ms } = await enrich(api);
    expect([body.source, body.suggestedTags.source]).toEqual(['ai-service', 'ai-service']);
    expect(ms).toBeGreaterThanOrEqual(4000);
    expect(ms).toBeLessThan(6500); // one after the other: 7500 or more
  });

  test('one part too late: keywords for it at the 12 s limit, the other part is kept', async ({ request }) => {
    const api = new Api(request);
    await fakeAi(api, after(100), after(14_000));
    const { body, ms } = await enrich(api);
    expect([body.source, body.suggestedTags.source]).toEqual(['ai-service', 'fallback']);
    expect(body.suggestedTags.selected.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(13_500);
  });
});

test('screenshots', async ({ browser, request }) => {
  test.skip(!SHOTS, 'set ENRICH_SHOTS=<dir>');
  test.setTimeout(600_000);
  const api = new Api(request);
  for (const lang of ['PTBR', 'ENUS'] as const) {
    // The app follows the language saved on the account.
    const user = await api.newUser('EnrichShots', { locale: lang === 'PTBR' ? 'pt-BR' : 'en-US' });
    await api.verifyPhone(user);
    for (const width of [320, 390, 1280]) {
      const shot = async (name: string) => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} ${lang} ${width}: no sideways scroll`).toBe(true);
        await page.screenshot({ path: `${SHOTS}/web-${name}-${lang === 'PTBR' ? 'pt' : 'en'}-${width}.png` });
      };
      await fakeAi(api, after(9000), after(100));
      const page = await openCreate(browser, lang, width, user.email);
      await writeNeed(page, newText(), lang);
      await shot('1-basics');
      await page.getByTestId('ai-status').scrollIntoViewIfNeeded();
      await page.getByTestId('basics-next').click();
      await shot('2-waiting');
      await expect(page.getByTestId('create-shout-form')).toBeVisible();
      await shot('3-form-without-ai');
      await expect(page.getByTestId('use-late-ai')).toBeVisible({ timeout: 15_000 });
      await shot('4-late-offer');
      await page.getByTestId('use-late-ai').click();
      await shot('5-late-used');
      await fakeAi(api, after(100));
      await page.goto('/dashboard/shouts/create');
      await writeNeed(page, newText(), lang);
      await page.waitForTimeout(700);
      await page.getByTestId('basics-next').click();
      await expect(page.getByTestId('create-shout-question')).toBeVisible();
      await shot('6-question');
      await page.getByText(TEXT[lang].next).click();
      await shot('7-form');
      await page.getByText(lang === 'PTBR' ? 'Mais opções' : 'More options').click();
      await expect(page.getByTestId(/^tag-option-/)).toHaveCount(10);
      await page.getByTestId('tag-picker').scrollIntoViewIfNeeded();
      await shot('8-tags');
      await page.getByTestId('tag-picker-search').fill(lang === 'PTBR' ? 'cabel' : 'hair');
      await expect(page.getByText(lang === 'PTBR' ? 'Resultados' : 'Results')).toBeVisible();
      await expect(page.getByTestId(/^tag-option-/).first()).toBeVisible();
      await shot('9-tag-search');
      await page.context().close();
    }
  }
});
