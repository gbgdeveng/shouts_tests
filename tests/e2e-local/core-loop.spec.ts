import { expect, Page, test } from '@playwright/test';
import { Api, formatCpf, PASSWORD, randomCpf, REGISTRY_PERSON, Session } from './api';

/**
 * SH-E2ELOCAL: one end-to-end smoke of the Shouts core loop against the local stack (no AWS).
 *
 *   register customer + provider (web UI) -> provider profile + tag (API: no single web form for it)
 *   -> customer creates a shout (API: AI-free enrichment + create) -> matching recommends it to the provider
 *   -> customer invites the provider -> provider quotes -> customer accepts the quote (web UI)
 *   -> task order -> provider requests completion, customer confirms -> customer reviews
 *   -> both users' in-app notification rows.
 *
 * The local backend delivers domain events in process, asynchronously, so side effects are polled.
 */

const run = `${Date.now()}`;
const customer = {
  name: 'Cliente E2E',
  email: `customer.${run}@local.gritaria.test`,
  phone: `119${run.slice(-7)}1`,
};
/** Signs up as a provider, so the fake registry checks the CPF with name and birth date (SH-IDVERIFY). */
const provider = {
  name: 'Prestador E2E',
  email: `provider.${run}@local.gritaria.test`,
  phone: `119${run.slice(-7)}2`,
  cpf: randomCpf(),
};
// The keyword tag fallback (AI off locally) matches English catalog names, so "plumbing" must be in the text.
const SHOUT = {
  title: `Vazamento na pia ${run.slice(-5)}`,
  description: 'Preciso de plumbing para consertar um vazamento na pia da cozinha.',
};
const SE = { lat: -23.5505, lng: -46.6333 };

async function registerViaWeb(page: Page, api: Api, user: typeof customer & { cpf?: string }) {
  await page.goto('/create-account');
  if (user.cpf) {
    await page.getByText(/posso ajudar|i can help/i).first().click();
    await page.getByTestId('cpf-form-cpf').fill(formatCpf(user.cpf));
    await page.getByTestId('cpf-form-legal-name').fill(REGISTRY_PERSON.legalName);
    await page.getByTestId('cpf-form-birth-date').fill('01/01/1990');
    await page.getByText(/^(reparo doméstico|home repair)$/i).click();
  } else {
    // Customer ("Preciso de Ajuda") is the default role; click it anyway in case the default changes.
    await page.getByText(/^(preciso de ajuda|i need help)$/i).first().click();
  }
  await page.getByPlaceholder(/seu nome completo|full name/i).fill(user.name);
  await page.getByPlaceholder(/voce@email\.com|you@email\.com/i).fill(user.email);
  await page.getByPlaceholder(/\(11\) 99999-9999/).fill(user.phone);
  await page.getByPlaceholder(/mín\. 8 caracteres|min\. 8 characters/i).fill(PASSWORD);
  await page.getByPlaceholder(/repita a senha|repeat password/i).fill(PASSWORD);
  await page.getByText(/^(criar conta|create account)$/i).last().click();
  // Registration logs the user in and asks them to verify the email. The local backend "sends" it to its outbox.
  await page.waitForURL(/\/verify-email/, { timeout: 60_000 });
  const link = await Api.eventually('the verification email', async () => {
    const mail = (await api.outbox(user.email)).find((m) => m.channel === 'email' && /verify-email\?token=/.test(m.body));
    return mail?.body.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
  });
  await page.goto(new URL(link).pathname + new URL(link).search);
  // Email verified -> the app asks for the phone and "texts" a 6-digit code (also in the outbox).
  await page.waitForURL(/\/verify-phone/, { timeout: 30_000 });
  // SMS consent (SH-ACCTDELETE): the code is only sent once the user taps "Send code".
  await page.getByRole('button', { name: /^(enviar código|send code)$/i }).click();
  const digits = user.phone.replace(/\D/g, '');
  const code = await Api.eventually('the phone verification SMS', async () => {
    const sms = (await api.outbox()).find((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits));
    return sms?.body.match(/\b(\d{6})\b/)?.[1];
  });
  await page.getByPlaceholder('••••••').fill(code);
  await page.getByText(/^(enviar|submit)$/i).last().click();
  // SH-FLOWFIX: a freshly verified user is routed client-side to the dashboard (providers: /explore) with no
  // reload, and never bounced back to /verify-email.
  await expect
    .poll(() => new URL(page.url()).pathname, { timeout: 15_000, message: `${user.email} left the verify screens` })
    .toMatch(/^\/(dashboard|explore)/);
  // Hold for a moment: the old bug re-routed to /verify-email after the first landing.
  await page.waitForTimeout(2_000);
  expect(new URL(page.url()).pathname, 'not bounced back to a verify screen').not.toMatch(/^\/verify-/);
}

test('core loop: register -> shout -> match/invite -> quote -> accept -> order -> complete -> review -> notifications', async ({ browser, request }) => {
  const api = new Api(request);

  // 1. Register both users through the web sign-up form (the provider's CPF is checked by the local fake registry).
  const customerCtx = await browser.newContext();
  const providerCtx = await browser.newContext();
  const customerPage = await customerCtx.newPage();
  const providerPage = await providerCtx.newPage();

  await test.step('register customer and provider (web)', async () => {
    await registerViaWeb(customerPage, api, customer);
    await registerViaWeb(providerPage, api, provider);
  });

  const c: Session = await api.login(customer.email);
  const p: Session = await api.login(provider.email);

  // 2. Provider onboarding (the sign-up made the account a provider): service area around central São Paulo, Plumbing tag.
  await test.step('provider profile + tag (API)', async () => {
    expect(await api.call('GET', '/users/me', { token: p.token })).toMatchObject({ isProvider: true, cpfVerified: true });
    await api.call('PUT', '/users/me/provider-profile', {
      token: p.token,
      body: {
        fantasyName: 'Prestador E2E', availabilityStatus: 'AVAILABLE',
        serviceCenterLat: SE.lat, serviceCenterLng: SE.lng, serviceRadiusKm: 30, city: 'São Paulo', state: 'SP',
      },
    });
    await api.call('POST', '/users/me/provider-profile/tags', { token: p.token, body: { tagName: 'Plumbing' } });
  });

  // 3. Customer creates a shout, tagged by the AI-free enrichment.
  const shoutId = await test.step('customer creates a shout (API)', async () => {
    const enriched = await api.call('POST', '/shouts/enrich', {
      token: c.token, body: { ...SHOUT, locale: 'pt-BR' },
    });
    const tagIds: string[] = [...enriched.suggestedTags.selected, ...enriched.suggestedTags.optional].map((t: any) => t.id);
    expect(tagIds.length, 'enrichment proposed at least one tag').toBeGreaterThan(0);
    const shout = await api.call('POST', '/shouts', {
      token: c.token,
      body: {
        ...SHOUT, tagIds, locationLat: SE.lat, locationLng: SE.lng, locationLabel: 'Sé, São Paulo - SP',
        budgetMin: 100, budgetMax: 300,
      },
      expect: [201],
    });
    return shout.id as string;
  });

  const hasShout = (list: any[]) =>
    list.some((x) => (x.shoutId ?? x.id ?? x.shout?.id) === shoutId);

  // 4. Matching (in-process ShoutCreated handler) recommends it to the provider; the customer invites them.
  await test.step('match + invite', async () => {
    await Api.eventually('the shout is recommended to the provider', async () =>
      hasShout(await api.call('GET', '/shouts/recommended/mine', { token: p.token })));
    await api.call('POST', `/shouts/${shoutId}/invite`, { token: c.token, body: { providerId: p.userId }, expect: [204] });
  });

  // 4b. SH-FLOWFIX: inviting an already-matched provider moves the shout from "recommended" to the invite inbox.
  await test.step('invite is in the provider inbox (API + web)', async () => {
    expect(hasShout(await api.call('GET', '/shouts/invites/mine', { token: p.token })), 'in invites/mine').toBe(true);
    expect(hasShout(await api.call('GET', '/shouts/recommended/mine', { token: p.token })), 'left recommended/mine').toBe(false);
    await providerPage.goto('/dashboard/work');
    await providerPage.getByText(/^(solicitação|invite)$/i).first().click();
    await expect(providerPage.getByText(SHOUT.title).first()).toBeVisible({ timeout: 60_000 });
  });

  // 5. Provider quotes.
  const quoteId = await test.step('provider quotes (API)', async () => {
    const quote = await api.call('POST', `/shouts/${shoutId}/quotes`, {
      token: p.token, body: { price: 200, message: 'Posso ir amanhã de manhã.' }, expect: [201],
    });
    return quote.id as string;
  });

  // 6. Customer accepts the quote in the web shout detail page.
  await test.step('customer accepts the quote (web)', async () => {
    await customerPage.goto(`/dashboard/shouts/${shoutId}`);
    await expect(customerPage.getByText(SHOUT.title).first()).toBeVisible({ timeout: 60_000 });
    // SH-FLOWFIX REQ-2: the quote card's icon-only accept control has an accessible name.
    await customerPage.getByRole('button', { name: /^(aceitar orçamento|accept quote)$/i }).first().click();
    await customerPage.getByText(/^(aceitar orçamento|accept quote)$/i).last().click();
    await Api.eventually('the quote is accepted', async () => {
      const q = await api.call('GET', `/quotes/${quoteId}`, { token: c.token });
      return q.status === 'ACCEPTED';
    });
  });

  // 7. Task order: provider requests completion, customer confirms.
  const orderId = await test.step('order complete + confirm (API)', async () => {
    const order = await Api.eventually('a task order exists for the shout', async () => {
      const orders: any[] = await api.call('GET', '/task-orders', { token: c.token });
      return orders.find((o) => o.shoutId === shoutId);
    });
    await api.call('PUT', `/task-orders/${order.id}/request-completion`, { token: p.token });
    const confirmed = await api.call('PUT', `/task-orders/${order.id}/confirm-completion`, { token: c.token });
    expect(confirmed.status).toBe('COMPLETED');
    return order.id as string;
  });

  // 8. Customer reviews the provider.
  await test.step('customer reviews (API)', async () => {
    await api.call('POST', '/reviews', {
      token: c.token, body: { shoutId, revieweeId: p.userId, rating: 5, comment: 'Ótimo serviço.' }, expect: [201],
    });
  });

  // 9. The provider (still signed in from registration) sees the completed order in the web app.
  await test.step('provider sees the completed order (web)', async () => {
    await providerPage.goto(`/dashboard/task-orders/${orderId}`);
    await expect(providerPage.getByText(SHOUT.title).first()).toBeVisible({ timeout: 60_000 });
  });

  // 10. In-app notification rows (SH-NOTIFY's notifier) for both sides of the loop.
  await test.step('notification rows', async () => {
    const providerTypes = await Api.eventually('provider notifications', async () => {
      const t = await api.notificationTypes(p);
      return ['NEW_SHOUT_MATCH', 'PROVIDER_INVITED', 'QUOTE_ACCEPTED', 'ORDER_COMPLETED'].every((x) => t.includes(x)) && t;
    });
    const customerTypes = await Api.eventually('customer notifications', async () => {
      const t = await api.notificationTypes(c);
      return ['NEW_QUOTE', 'COMPLETION_REQUESTED'].every((x) => t.includes(x)) && t;
    });
    test.info().annotations.push(
      { type: 'provider notifications', description: providerTypes.join(', ') },
      { type: 'customer notifications', description: customerTypes.join(', ') },
    );
  });

  await customerCtx.close();
  await providerCtx.close();
});
