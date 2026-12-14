import { Browser, expect, Page, test } from '@playwright/test';
import { Api, PASSWORD, randomBrMobile, randomCpf, remotePoint, TestUser, uniq } from './api';

/**
 * SH-ACCTDELETE AC-8: in-app account deletion on the local stack.
 *  - Delete through the web settings UI (password-confirmed modal). A wrong password shows the inline error and keeps
 *    the session.
 *  - Afterwards, at the API: the old access token is 401, its refresh token is 401, login with the old credentials is 401.
 *  - The chat counterpart sees "Deleted user" in the thread list and the conversation.
 *  - Signing up again with the same email creates a fresh account.
 *  - The public /account/delete page shows the instructions signed out (and the form signed in).
 * The web app runs in English here (shouts_locale=ENUS), so the labels are the en strings.
 * Screenshots go to test-results/account-delete/.
 */

const SHOTS = 'test-results/account-delete';
const DELETED_USER = 'Deleted user';
const WRONG_PASSWORD = 'Incorrect password. Your account was not deleted.';
const DELETED_TOAST = 'Your account has been deleted.';

/** A browser context with the web app's language preset to English. */
async function englishPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US' });
  await context.addInitScript(() => localStorage.setItem('shouts_locale', 'ENUS'));
  return context.newPage();
}

/** Verifies the user's phone through the outbox SMS, so the web app lets them past /verify-phone. */
async function verifyPhone(api: Api, u: TestUser): Promise<void> {
  const digits = u.phone.replace(/\D/g, '');
  const smsCount = async () =>
    (await api.outbox()).filter((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits)).length;
  const before = await smsCount();
  await api.call('POST', '/users/auth/phone/send-code', { token: u.token });
  const code = await Api.eventually('the phone verification SMS', async () => {
    const sms = (await api.outbox()).filter((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits));
    return sms.length > before ? sms[0].body.match(/\b(\d{6})\b/)?.[1] : undefined;
  });
  await api.call('POST', '/users/auth/phone/verify', { token: u.token, body: { code } });
}

/** Logs in through the web login form. */
async function loginViaWeb(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.getByPlaceholder('you@email.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByText(/^login$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toMatch(/^\/dashboard/);
}

test('public /account/delete signed out shows the instructions and a login button', async ({ browser }) => {
  const page = await englishPage(browser);
  await page.goto('/account/delete');
  await expect(page.getByTestId('account-delete-page')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Delete your Gritaria account')).toBeVisible();
  await expect(page.getByText('How to delete your account')).toBeVisible();
  await expect(page.getByText(/open Settings and choose Delete account/)).toBeVisible();
  await expect(page.getByTestId('account-delete-support-email')).toHaveText('suporte@gritaria.com.br');
  await expect(page.getByTestId('account-delete-signed-out')).toBeVisible();
  await expect(page.getByTestId('account-delete-signed-in')).toHaveCount(0);
  await expect(page.getByTestId('delete-account-form')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/account-delete-signed-out.png`, fullPage: true });

  // The login button returns to the page.
  await page.getByTestId('account-delete-login').click();
  await expect.poll(() => page.url()).toContain('/login?redirect=%2Faccount%2Fdelete');
  await page.context().close();
});

test('delete via web settings: wrong password keeps the session; then tokens, refresh and login are 401, the counterpart sees "Deleted user", re-signup works', async ({ browser, request }) => {
  const api = new Api(request);
  const at = remotePoint();

  // The user to delete is a provider in a chat with a customer (the counterpart).
  const doomed = await api.newUser('Deletee', { locale: 'en-US' });
  const counterpart = await api.newUser('Counterpart', { locale: 'en-US' });
  await verifyPhone(api, doomed);
  await verifyPhone(api, counterpart);
  await api.makeProvider(doomed, at);
  const shout = await api.createShout(counterpart, at);
  const chat = await api.call('POST', '/chats', { token: counterpart.token, body: { shoutId: shout.id, participantId: doomed.userId } });
  await api.call('POST', `/chats/${chat.id}/messages`, { token: counterpart.token, body: { body: 'Can you come tomorrow?' } });
  await api.call('POST', `/chats/${chat.id}/messages`, { token: doomed.token, body: { body: 'Yes, at 9am.' } });

  // An API session of the doomed user beside the browser's own (deletion must revoke every session).
  const apiLogin = await api.call('POST', '/public/users/auth/login', { body: { email: doomed.email, password: PASSWORD }, expect: [200] });
  const oldAccess: string = apiLogin.accessToken;
  const oldRefresh: string = apiLogin.refreshToken;
  expect(oldRefresh, 'login returns a refresh token').toBeTruthy();

  const page = await englishPage(browser);
  await test.step('sign in to the web app; /account/delete shows the form signed in', async () => {
    await loginViaWeb(page, doomed.email);
    await page.goto('/account/delete');
    await expect(page.getByTestId('account-delete-signed-in')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(`Signed in as ${doomed.email}`)).toBeVisible();
    await expect(page.getByTestId('delete-account-form')).toBeVisible();
    await expect(page.getByTestId('account-delete-signed-out')).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/account-delete-signed-in.png`, fullPage: true });
  });

  await test.step('settings: Delete account opens the password modal', async () => {
    await page.goto('/dashboard/platform-settings');
    await page.getByTestId('settings-delete-account').click();
    await expect(page.getByTestId('delete-account-form')).toBeVisible();
    await expect(page.getByTestId('delete-account-password')).toBeVisible();
    await expect(page.getByText('What is kept')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/settings-delete-modal.png` });
  });

  await test.step('wrong password: inline error, account and session kept', async () => {
    await page.getByTestId('delete-account-password').fill('WrongPass999!');
    await page.getByTestId('delete-account-submit').click();
    await expect(page.getByTestId('delete-account-error')).toHaveText(WRONG_PASSWORD);
    await page.screenshot({ path: `${SHOTS}/settings-delete-wrong-password.png` });
    // Still signed in, still on settings with the form open; both sessions still work.
    expect(new URL(page.url()).pathname).toBe('/dashboard/platform-settings');
    await expect(page.getByTestId('delete-account-form')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('auth_access_token'))).toBeTruthy();
    const me = await api.call('GET', '/users/me', { token: oldAccess });
    expect(me.deleted).toBe(false);
    // Cancel closes the modal without deleting anything.
    await page.getByTestId('delete-account-cancel').click();
    await expect(page.getByTestId('delete-account-form')).toHaveCount(0);
  });

  await test.step('right password: deleted, signed out to /login', async () => {
    await page.getByTestId('settings-delete-account').click();
    await page.getByTestId('delete-account-password').fill(PASSWORD);
    await page.getByTestId('delete-account-submit').click();
    await expect(page.getByText(DELETED_TOAST).first()).toBeVisible();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/login');
    expect(await page.evaluate(() => localStorage.getItem('auth_access_token'))).toBeFalsy();
  });

  await test.step('API: old access token, refresh and login are 401', async () => {
    expect(await api.status('GET', '/users/me', { token: oldAccess }), 'old access token').toBe(401);
    expect(await api.status('GET', '/chats', { token: doomed.token }), 'the first login\'s access token').toBe(401);
    expect(
      await api.status('POST', '/users/auth/refresh', { token: oldAccess, body: { refreshToken: oldRefresh } }),
      'refresh with the old tokens',
    ).toBe(401);
    expect(
      await api.status('POST', '/public/users/auth/login', { body: { email: doomed.email, password: PASSWORD } }),
      'login with the old credentials',
    ).toBe(401);
  });

  await test.step('the counterpart sees "Deleted user" in chat (API + web)', async () => {
    const threads: any[] = await api.call('GET', '/chats', { token: counterpart.token });
    expect(threads.find((t) => t.id === chat.id)?.participantName).toBe('');
    const msgs: any[] = await api.call('GET', `/chats/${chat.id}/messages`, { token: counterpart.token });
    expect(msgs.map((m) => m.body)).toEqual(expect.arrayContaining(['Can you come tomorrow?', 'Yes, at 9am.']));

    const cp = await englishPage(browser);
    await loginViaWeb(cp, counterpart.email);
    await cp.goto('/dashboard/messages');
    await expect(cp.getByText(DELETED_USER).first()).toBeVisible({ timeout: 60_000 });
    await expect(cp.getByText(doomed.name)).toHaveCount(0);
    await cp.goto(`/dashboard/messages/${chat.id}`);
    await expect(cp.getByText('Yes, at 9am.').first()).toBeVisible({ timeout: 60_000 });
    await expect(cp.getByText(DELETED_USER).first()).toBeVisible();
    await expect(cp.getByText(doomed.name)).toHaveCount(0);
    await cp.screenshot({ path: `${SHOTS}/chat-deleted-user.png` });
    await cp.context().close();
  });

  await test.step('re-signup with the same email creates a fresh account', async () => {
    const mails = async () => (await api.outbox(doomed.email)).filter((m) => /verify-email\?token=/.test(m.body));
    const before = (await mails()).length;
    await api.register({ name: `Returning ${uniq().slice(-4)}`, email: doomed.email, phone: randomBrMobile().slice(3), cpf: randomCpf(), locale: 'en-US' });
    const token = await Api.eventually('a new verification email', async () => {
      const list = await mails();
      return list.length > before ? list[0].body.match(/verify-email\?token=([\w-]+)/)?.[1] : undefined;
    });
    await api.call('GET', `/public/users/auth/email/verify?token=${token}`);
    const fresh = await api.login(doomed.email);
    expect(fresh.userId).not.toBe(doomed.userId);
    const me = await api.call('GET', '/users/me', { token: fresh.token });
    expect(me.email).toBe(doomed.email);
    expect(me.deleted).toBe(false);
  });

  await page.context().close();
});
