import { Browser, expect, Page, test } from '@playwright/test';
import { Api, LatLng, PASSWORD, remotePoint, TestUser, uniq } from './api';

/** SH-WEBFIX3: a quote in the web app, from the provider's form to the customer's page, and after a cancelled order. */

const SHOTS = process.env.WEBFIX_SHOTS;
const NEXT_YEAR = new Date().getFullYear() + 1;
const TEXT = {
  PTBR: {
    locale: 'pt-BR', send: 'Enviar Orçamento', sent: 'Proposta enviada com sucesso!', noProfile: /preencha antes seu perfil/, fill: 'Preencher meu perfil de profissional',
    own: /Este Grito é seu/, accept: /^aceitar orçamento$/i, accepted: 'ACEITO', cancelled: 'Cancelada', waiting: /Aguardando a resposta do cliente/, count: /^\d+ Gritos/i,
  },
  ENUS: {
    locale: 'en-US', send: 'Submit a Quote', sent: 'Quote submitted successfully!', noProfile: /fill in your provider profile first/, fill: 'Fill in my provider profile',
    own: /This Shout is yours/, accept: /^accept quote$/i, accepted: 'ACCEPTED', cancelled: 'Cancelled', waiting: /Waiting for the customer/, count: /^\d+ Shouts/i,
  },
};
type Lang = keyof typeof TEXT;

async function open(browser: Browser, lang: Lang, width: number, at: LatLng, user?: TestUser): Promise<Page> {
  const context = await browser.newContext({
    locale: TEXT[lang].locale, viewport: { width, height: 900 }, geolocation: { latitude: at.lat, longitude: at.lng }, permissions: ['geolocation'],
  });
  await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  if (user) {
    await page.goto('/login');
    await page.getByPlaceholder(/@/).fill(user.email);
    await page.getByPlaceholder('••••••••').fill(PASSWORD);
    await page.getByText(/^(login|entrar)$/i).last().click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
  }
  return page;
}

for (const [lang, width] of [['PTBR', 390], ['ENUS', 1280], ['PTBR', 1280], ['ENUS', 390]] as [Lang, number][]) {
  test(`a quote from the form to a cancelled order, ${lang} at ${width} px`, async ({ browser, request }) => {
    test.setTimeout(240_000);
    const t = TEXT[lang];
    const api = new Api(request);
    const at = remotePoint();
    const customer = await api.newUser('Cliente', { locale: t.locale });
    const provider = await api.newUser('Maria Aparecida Encanamentos', { locale: t.locale });
    const visitor = await api.newUser('Curioso', { locale: t.locale });
    for (const u of [customer, provider, visitor]) await api.verifyPhone(u);
    await api.makeProvider(provider, at);
    const shout = await api.createShout(customer, at, `Pia ${uniq().slice(-6)}`);
    const shot = async (page: Page, name: string) => {
      if (!SHOTS) return;
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SHOTS}/${name}-${lang}-${width}.png` });
    };
    const details = async (page: Page) => {
      await page.goto('/search?tab=shouts');
      if (width < 768) await page.getByText(t.count).first().click();
      await page.getByText(shout.title).first().click();
      await expect(page.getByText(shout.title).last()).toBeVisible();
    };
    const send = async (page: Page, price: string) => {
      await page.getByText(t.send, { exact: true }).last().click();
      await page.getByTestId('quote-price').fill(price);
      await page.getByTestId('quote-submit').click();
    };

    await test.step('signed out, the button leads to the login', async () => {
      const page = await open(browser, lang, width, at);
      await details(page);
      await page.getByText(t.send, { exact: true }).last().click();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/login');
      await page.context().close();
    });

    await test.step('without a provider profile it says so and leads there, still signed in', async () => {
      const page = await open(browser, lang, width, at, visitor);
      await details(page);
      await send(page, '100');
      await expect(page.getByTestId('quote-error')).toHaveText(t.noProfile);
      await shot(page, 'quote-no-profile');
      await page.getByText(t.fill).click();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/dashboard/provider-profile');
      await page.context().close();
    });

    await test.step('the own shout takes no quote', async () => {
      const page = await open(browser, lang, width, at, customer);
      await details(page);
      await expect(page.getByTestId('own-shout')).toHaveText(t.own);
      await expect(page.getByText(t.send, { exact: true })).toHaveCount(0);
      await shot(page, 'quote-own-shout');
      await page.context().close();
    });

    await test.step('a provider sends 1.500,50 once', async () => {
      const page = await open(browser, lang, width, at, provider);
      await details(page);
      await page.getByText(t.send, { exact: true }).last().click();
      await page.getByPlaceholder(/descreva|describe/i).last().fill('Posso ir amanhã cedo.');
      await page.getByTestId('quote-price').fill('1.500,50');
      await page.getByTestId('quote-availability').fill('2026-12-20');
      await page.getByTestId('quote-submit').click();
      await expect(page.getByTestId('quote-error')).toContainText(lang === 'PTBR' ? 'dd/mm/aaaa' : 'mm/dd/yyyy');
      await page.getByTestId('quote-availability').fill(`${lang === 'PTBR' ? '20/02' : '02/20'}/${NEXT_YEAR}`);
      await shot(page, 'quote-form');
      await page.getByTestId('quote-submit').click();
      await expect(page.getByText(t.sent)).toBeVisible();
      await details(page);
      await expect(page.getByTestId('quote-pending')).toHaveText(t.waiting);
      await expect(page.getByText(t.send, { exact: true })).toHaveCount(0);
      await page.context().close();
    });

    const again = await api.send('POST', `/shouts/${shout.id}/quotes`, { token: provider.token, body: { price: 10 } });
    expect([again.status, again.body.error]).toEqual([409, 'QuoteAlreadySent']);
    const [quote] = await api.call<any[]>('GET', `/shouts/${shout.id}/quotes`, { token: customer.token });
    expect(quote).toMatchObject({ price: 1500.5, message: 'Posso ir amanhã cedo.', status: 'SUBMITTED' });
    const day = new Date(quote.earliestAvailability);
    expect([day.getFullYear(), day.getMonth() + 1, day.getDate()]).toEqual([NEXT_YEAR, 2, 20]);

    const page = await open(browser, lang, width, at, customer);
    await test.step('the customer reads it, nothing covers the name, and accepts', async () => {
      await page.goto(`/dashboard/shouts/${shout.id}`);
      await expect(page.getByTestId('quote-amount')).toHaveText('R$ 1.500,50');
      const boxes = await Promise.all(['quote-provider', 'quote-new', 'quote-amount'].map((id) => page.getByTestId(id).boundingBox()));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i]!, boxes[j]!];
          const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
          expect(apart, `boxes ${i} and ${j} overlap`).toBe(true);
        }
        expect(boxes[i]!.x + boxes[i]!.width).toBeLessThanOrEqual(width);
      }
      await shot(page, 'quote-card');
      await page.getByTestId('quote-amount').click();
      await expect(page.getByText('Posso ir amanhã cedo.')).toBeVisible();
      await shot(page, 'quote-details');
      await page.goto(`/dashboard/shouts/${shout.id}`);
      await page.getByRole('button', { name: t.accept }).first().click();
      await page.getByText(t.accept).last().click();
      await expect(page.getByText(t.accepted, { exact: true })).toBeVisible();
      await shot(page, 'quote-accepted');
    });

    await test.step('after the order is cancelled, nothing says accepted or in progress', async () => {
      const order = (await api.call<any[]>('GET', '/task-orders', { token: customer.token })).find((o) => o.shoutId === shout.id);
      await api.call('PUT', `/task-orders/${order.id}/cancel`, { token: customer.token, body: { reason: 'x' } });
      await page.goto(`/dashboard/shouts/${shout.id}`);
      await expect(page.getByTestId('quote-status')).toHaveText(t.cancelled);
      await expect(page.getByText(t.accepted, { exact: true })).toHaveCount(0);
      await expect(page.getByText(/^(Em andamento|In Progress)$/i)).toHaveCount(0);
      await shot(page, 'quote-cancelled');
      await page.context().close();
    });
  });
}
