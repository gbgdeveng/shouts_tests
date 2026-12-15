import { expect, test } from '@playwright/test';
import { Api, formatCpf, PASSWORD, randomCpf } from './api';

/**
 * SH-LOCALE: the backend owns the user's language (users.locale, always pt-BR | en-US).
 *  - Signup stores the body locale, else the Accept-Language header, else pt-BR; the verification email follows it.
 *  - The web app sends its language as Accept-Language, so signing up in English gives an en-US user.
 *  - Changing the language in the app updates the profile, and later emails follow it.
 * Push/in-app copy reads the same column (chat-notifications.spec covers both locales there).
 */

const EN_VERIFY = 'Verify your email – Gritaria';
const PT_VERIFY = 'Confirme seu e-mail – Gritaria';
const EN_RESET = 'Password Reset – Gritaria';
const PT_RESET = 'Redefinição de senha – Gritaria';

let seq = 0;
function freshUser(label: string) {
  const id = `${Date.now()}${Math.floor(Math.random() * 1e4)}${seq++}`;
  return {
    name: `${label} ${id.slice(-4)}`,
    email: `${label.toLowerCase()}.${id}@local.gritaria.test`,
    phone: `119${id.slice(-8)}`,
    cpf: randomCpf(),
  };
}

const subjects = async (api: Api, email: string) =>
  (await api.outbox(email)).filter((m) => m.channel === 'email').map((m) => m.subject);

async function verifyAndLogin(api: Api, email: string) {
  const token = await Api.eventually(`the verification email for ${email}`, async () => {
    const mail = (await api.outbox(email)).find((m) => /verify-email\?token=/.test(m.body));
    return mail?.body.match(/verify-email\?token=([\w-]+)/)?.[1];
  });
  await api.call('GET', `/public/users/auth/email/verify?token=${token}`);
  return api.login(email);
}

test('API: signup locale = body, else Accept-Language, else pt-BR; PUT /users changes it', async ({ request }) => {
  const api = new Api(request);

  const en = freshUser('LocaleEn');
  await api.call('POST', '/public/users', {
    body: { ...en, password: PASSWORD }, headers: { 'Accept-Language': 'en-US,en;q=0.9,pt;q=0.5' }, expect: [201],
  });
  const pt = freshUser('LocalePt');
  await api.call('POST', '/public/users', { body: { ...pt, password: PASSWORD }, expect: [201] });
  const bodyWins = freshUser('LocaleBody');
  await api.call('POST', '/public/users', {
    body: { ...bodyWins, locale: 'pt-BR', password: PASSWORD }, headers: { 'Accept-Language': 'en-US' }, expect: [201],
  });

  const enS = await verifyAndLogin(api, en.email);
  const ptS = await verifyAndLogin(api, pt.email);
  const bodyS = await verifyAndLogin(api, bodyWins.email);
  expect((await api.call('GET', '/users/me', { token: enS.token })).locale).toBe('en-US');
  expect((await api.call('GET', '/users/me', { token: ptS.token })).locale).toBe('pt-BR');
  expect((await api.call('GET', '/users/me', { token: bodyS.token })).locale).toBe('pt-BR');

  expect(await subjects(api, en.email)).toContain(EN_VERIFY);
  expect(await subjects(api, en.email)).not.toContain(PT_VERIFY);
  expect(await subjects(api, pt.email)).toContain(PT_VERIFY);
  expect(await subjects(api, pt.email)).not.toContain(EN_VERIFY);

  // Change: legacy app code is normalized; an unsupported language is a 422 and changes nothing.
  expect((await api.call('PUT', '/users', { token: ptS.token, body: { locale: 'ENUS' } })).locale).toBe('en-US');
  const bad = await api.call('PUT', '/users', { token: ptS.token, body: { locale: 'fr' }, expect: [422] });
  expect(bad.error).toBe('UnsupportedLocale');
  expect((await api.call('GET', '/users/me', { token: ptS.token })).locale).toBe('en-US');

  // Later emails follow the new language.
  await api.call('POST', '/public/users/auth/password/forgot', { body: { email: pt.email } });
  await Api.eventually('the en-US reset email', async () => (await subjects(api, pt.email)).includes(EN_RESET));
});

test('web: signing up in English stores en-US; switching to PT in the app makes later emails Portuguese', async ({ browser, request }) => {
  const api = new Api(request);
  const user = freshUser('WebLocale');
  const context = await browser.newContext();
  // The app's own language choice (what the footer toggle stores), before the first page load.
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-locale-seeded')) {
      localStorage.setItem('shouts_locale', 'ENUS');
      sessionStorage.setItem('e2e-locale-seeded', '1');
    }
  });
  const page = await context.newPage();

  await page.goto('/create-account');
  await page.getByText(/^i need help$/i).first().click();
  const cpf = page.getByPlaceholder('000.000.000-00');
  await cpf.fill(formatCpf(user.cpf));
  await cpf.blur();
  await page.getByPlaceholder(/full name/i).fill(user.name);
  await page.getByPlaceholder(/you@email\.com/i).fill(user.email);
  await page.getByPlaceholder(/\(11\) 99999-9999/).fill(user.phone);
  await page.getByPlaceholder(/min\. 8 characters/i).fill(PASSWORD);
  await page.getByPlaceholder(/repeat password/i).fill(PASSWORD);
  await page.getByText(/^create account$/i).last().click();
  await page.waitForURL(/\/verify-email/, { timeout: 60_000 });

  // No locale field was sent: the backend took the app's Accept-Language.
  await Api.eventually('the English verification email', async () => (await subjects(api, user.email)).includes(EN_VERIFY));
  expect(await subjects(api, user.email)).not.toContain(PT_VERIFY);

  // Verify email + phone through the outbox, then use the app signed in.
  const link = await Api.eventually('the verification link', async () =>
    (await api.outbox(user.email)).find((m) => /verify-email\?token=/.test(m.body))?.body.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0]);
  await page.goto(new URL(link).pathname + new URL(link).search);
  await page.waitForURL(/\/verify-phone/, { timeout: 30_000 });
  // SMS consent (SH-ACCTDELETE): the code is only sent once the user taps "Send code".
  await page.getByRole('button', { name: /^(enviar código|send code)$/i }).click();
  const digits = user.phone.replace(/\D/g, '');
  const code = await Api.eventually('the phone verification SMS', async () =>
    (await api.outbox()).find((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits))?.body.match(/\b(\d{6})\b/)?.[1]);
  await page.getByPlaceholder('••••••').fill(code);
  await page.getByText(/^submit$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).toMatch(/^\/(dashboard|explore)/);

  const session = await api.login(user.email);
  expect((await api.call('GET', '/users/me', { token: session.token })).locale).toBe('en-US');

  await page.goto('/dashboard/platform-settings');
  await page.getByText('PT', { exact: true }).first().click();
  await Api.eventually('the profile locale switched to pt-BR', async () =>
    (await api.call('GET', '/users/me', { token: session.token })).locale === 'pt-BR');
  // The UI switched too (the settings title is localized).
  await expect(page.getByText(/configurações/i).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/locale-settings-pt.png', fullPage: true });

  await api.call('POST', '/public/users/auth/password/forgot', { body: { email: user.email } });
  await Api.eventually('the pt-BR reset email', async () => (await subjects(api, user.email)).includes(PT_RESET));
  expect(await subjects(api, user.email)).not.toContain(EN_RESET);
  await context.close();
});
