import { Browser, expect, Locator, Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { Api, formatCpf, PASSWORD, randomBrMobile, randomCnpj, randomCpf, remotePoint, TestUser, uniq } from './api';

/**
 * SH-IDVERIFY in the web app, in both languages and at two widths: the CPF check, provider and customer sign-up, what a
 * customer sees of a provider, and the marks. IDENTITY_SHOTS=<dir> also saves screenshots. All CPFs are generated; the
 * rules behind the answers are in identity.spec.
 */

type Lang = 'PTBR' | 'ENUS';
const SHOTS = process.env.IDENTITY_SHOTS;
// Day and month differ, so a form that mixes up their order fails.
const PERSON = { name: 'Maria Aparecida de Souza', birthDate: '1990-03-04' };
const TEXT = {
  PTBR: {
    birthDate: '04/03/1990', cpfVerified: 'CPF Verificado', cnpj: 'CNPJ ativo',
    safety: 'Selo "Verificado"', provider: 'Posso Ajudar', category: 'Reparo Doméstico', create: 'Criar Conta', details: 'Ver detalhes do profissional', unverified: 'Identidade ainda não verificada',
    mismatch: /^Os dados não conferem com o CPF\./, blocked: /^Muitas tentativas\./, service: /^A verificação de CPF não está disponível agora\./,
    unavailable: 'Não é possível verificar este CPF nesta conta.',
  },
  ENUS: {
    birthDate: '03/04/1990', cpfVerified: 'CPF Verified', cnpj: 'Active CNPJ',
    safety: 'The "Verified" mark', provider: 'I Can Help', category: 'Home Repair', create: 'Create Account', details: 'Show provider details', unverified: 'Identity not yet verified',
    mismatch: /^The details don't match the CPF\./, blocked: /^Too many tries\./, service: /^The CPF check isn't available right now\./,
    unavailable: "We can't verify this CPF on this account.",
  },
};
/** The bare mark of a verified person, in any of its wordings. "E-mail verificado" and the like name what was checked. */
const VERIFIED_MARK = /^(verificado|verified|identidade verificada|verified identity|cpf verificado|cpf verified|cnpj verificado|cnpj verified)$/i;

for (const lang of ['PTBR', 'ENUS'] as Lang[]) {
  for (const width of [1280, 390]) {
    const t = TEXT[lang];
    const locale = lang === 'PTBR' ? 'pt-BR' : 'en-US';

    const open = async (browser: Browser, user?: TestUser): Promise<Page> => {
      const context = await browser.newContext({ locale, viewport: { width, height: 900 } });
      await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
      const page = await context.newPage();
      page.setDefaultTimeout(60_000);
      if (user) {
        await page.goto('/login');
        await page.getByPlaceholder(/@/).fill(user.email);
        await page.getByPlaceholder('••••••••').fill(PASSWORD);
        await page.getByText(/^(login|entrar)$/i).last().click();
        await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/(dashboard|explore)/);
      }
      return page;
    };
    const shot = async (page: Page, name: string, show?: Locator): Promise<void> => {
      if (!SHOTS) return;
      if (show) await show.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600); // fade-ins
      await page.screenshot({ path: `${SHOTS}/${name}-${lang === 'PTBR' ? 'pt' : 'en'}-${width}.png` });
    };
    const fill = async (page: Page, cpf: string, typed: { name?: string; birthDate?: string } = {}): Promise<void> => {
      await page.getByTestId('cpf-form-cpf').fill(formatCpf(cpf));
      await page.getByTestId('cpf-form-legal-name').fill(typed.name ?? PERSON.name);
      await page.getByTestId('cpf-form-birth-date').fill(typed.birthDate ?? t.birthDate);
    };
    /** Sends the CPF form and waits for the backend's answer, so a text of the try before isn't taken for this one. */
    const check = async (page: Page, status: number): Promise<void> => {
      const answer = page.waitForResponse((r) => r.url().endsWith('/users/me/verify-cpf') && r.request().method() === 'POST');
      await page.getByTestId('cpf-form-submit').click();
      expect((await answer).status()).toBe(status);
    };
    const newPerson = async (api: Api, label: string): Promise<TestUser> => {
      const user = await api.newUser(label, { locale });
      await api.verifyPhone(user);
      return user;
    };
    const person = async (api: Api): Promise<string> => {
      const cpf = randomCpf();
      await api.registry(cpf, 'OK', PERSON);
      return cpf;
    };

    test.describe(`${locale} ${width}`, () => {
      test('CPF check: empty fields, mismatch, blocked after five tries', async ({ browser, request }) => {
        const api = new Api(request);
        const user = await newPerson(api, 'Erra');
        const cpf = await person(api);
        const page = await open(browser, user);
        await page.goto('/dashboard/verify-identity');
        await page.getByTestId('identity-type-CPF').click();
        await expect(page.getByTestId('cpf-form-cpf')).toBeVisible();
        await shot(page, 'cpf-form');

        await page.getByTestId('cpf-form-submit').click();
        for (const field of ['cpf', 'legal-name', 'birth-date']) await expect(page.getByTestId(`cpf-form-${field}-error`)).toBeVisible();
        await shot(page, 'cpf-form-empty');

        const error = page.getByTestId('cpf-form-error');
        const texts: string[] = [];
        const tries = [{ name: 'Maria Aparecida Pereira' }, { birthDate: '05/05/1990' }, { name: 'Maria A. Souza' }, { name: 'Ana Souza' }, { birthDate: '06/06/1991' }];
        for (const typed of tries) {
          await fill(page, cpf, typed);
          await check(page, 422);
          await expect(error).toHaveText(t.mismatch);
          texts.push(await error.innerText());
        }
        expect(new Set(texts).size, 'one text, whatever is wrong').toBe(1);
        await shot(page, 'cpf-mismatch', error);

        await fill(page, cpf);
        await check(page, 429);
        await expect(error).toHaveText(t.blocked);
        await shot(page, 'cpf-blocked', error);
        await page.context().close();
      });

      test('CPF check from the profile: not available, CPF in use, then verified', async ({ browser, request }) => {
        const api = new Api(request);
        const owner = await newPerson(api, 'Dona');
        const taken = randomCpf();
        expect((await api.verifyCpf(owner, taken)).status).toBe(200);
        const user = await newPerson(api, 'Perfil');
        const cpf = await person(api);
        const page = await open(browser, user);
        await page.goto('/dashboard/profile');
        await page.getByTestId('profile-verify-cpf').click();
        const error = page.getByTestId('cpf-form-error');

        for (const mode of ['DOWN', 'NO_BIRTH_DATE'] as const) {
          await api.registry(cpf, mode, PERSON);
          await fill(page, cpf);
          await check(page, 503);
          await expect(error).toHaveText(t.service);
        }
        await shot(page, 'cpf-service-down', error);
        await api.registry(taken, 'OK', PERSON);
        await fill(page, taken);
        await check(page, 409);
        await expect(error).toHaveText(t.unavailable);
        await shot(page, 'cpf-in-use', error);

        await api.registry(cpf, 'OK', PERSON);
        await fill(page, cpf);
        await check(page, 200);
        await expect(page.getByTestId('cpf-form-cpf')).toHaveCount(0);
        const name = page.getByTestId('profile-cpf-name');
        await expect(name).toContainText('Maria A*** S***');
        expect(await page.locator('body').innerText()).not.toContain('Aparecida');
        await shot(page, 'profile-verified', name);
        await page.context().close();
      });

      test('sign-up: no CPF field for customers; a provider is checked before there is an account', async ({ browser, request }) => {
        const api = new Api(request);
        const id = uniq();
        const signup = { name: `Prestadora ${id.slice(-4)}`, email: `web.${id}@local.gritaria.test`, phone: randomBrMobile().slice(3) };
        const cpf = await person(api);
        const page = await open(browser);
        await page.goto('/create-account');
        await expect(page.getByPlaceholder('(11) 99999-9999')).toBeVisible();
        await expect(page.getByTestId('cpf-form-cpf')).toHaveCount(0);
        await expect(page.getByPlaceholder('000.000.000-00')).toHaveCount(0);
        await shot(page, 'signup-customer');

        await page.getByText(t.provider).first().click();
        await fill(page, cpf, { name: 'Maria Aparecida Pereira' });
        await shot(page, 'signup-provider', page.getByTestId('cpf-form-cpf'));
        await page.getByText(t.category, { exact: true }).click();
        await page.getByPlaceholder(/seu nome completo|full name/i).fill(signup.name);
        await page.getByPlaceholder(/voce@email\.com|you@email\.com/i).fill(signup.email);
        await page.getByPlaceholder('(11) 99999-9999').fill(signup.phone);
        await page.getByPlaceholder(/mín\. 8 caracteres|min\. 8 characters/i).fill(PASSWORD);
        await page.getByPlaceholder(/repita a senha|repeat password/i).fill(PASSWORD);
        const submit = page.getByText(t.create, { exact: true }).last();
        await submit.click();
        await expect(page.getByTestId('cpf-form-error')).toHaveText(t.mismatch);
        await shot(page, 'signup-provider-mismatch', page.getByTestId('cpf-form-error'));
        expect(new URL(page.url()).pathname).toBe('/create-account');
        expect(await api.status('POST', '/public/users/auth/login', { body: { email: signup.email, password: PASSWORD } }), 'no account').toBe(401);

        await page.getByTestId('cpf-form-legal-name').fill(PERSON.name);
        await submit.click();
        await page.waitForURL(/\/verify-email/);
        const session = await api.login(signup.email);
        expect(await api.call('GET', '/users/me', { token: session.token })).toMatchObject({ isProvider: true, cpfVerified: true, name: signup.name, displayName: signup.name });
        await page.context().close();
      });

      test('the safety page promises only what is checked', async ({ browser }) => {
        const page = await open(browser);
        await page.goto('/safety');
        await expect(page.getByText(t.safety)).toBeVisible();
        expect(await page.locator('body').innerText()).not.toMatch(/24\/7|multi-step|documentação|documentation|todos os profissionais|all providers|obrigatóri|mandatory/i);
        // The page scrolls inside itself, so a whole-page picture needs a window as tall as its content.
        const height = await page.getByText(t.safety).evaluate((el: any) => {
          let max = 0;
          for (let node = el; node; node = node.parentElement) max = Math.max(max, node.scrollHeight);
          return max;
        });
        await page.setViewportSize({ width, height: height + 100 });
        await shot(page, 'safety');
        await page.context().close();
      });

      test('a provider before an order, with one and after a cancel; marks on every profile', async ({ browser, request }) => {
        const api = new Api(request);
        const at = remotePoint();
        const customer = await newPerson(api, 'Compra');
        const cpf = await person(api);
        const verified = await newPerson(api, 'Conferida');
        expect((await api.verifyCpf(verified, cpf, { legalName: PERSON.name, birthDate: PERSON.birthDate })).status).toBe(200);
        const company = await newPerson(api, 'Empresa');
        await api.call('POST', '/users/me/verify-cnpj', { token: company.token, body: { cnpj: randomCnpj() } });
        const contactOnly = await newPerson(api, 'Contato');
        const page = await open(browser, customer);
        const privateData = new RegExp(`Aparecida|${verified.email}|${verified.phone.slice(-4)}|${cpf.slice(3, 6)}\\.${cpf.slice(6, 9)}`);

        // Marks on the public profile: a name that is on the page shows that it has loaded.
        const marks: [string, TestUser, boolean, boolean][] = [['cpf', verified, true, false], ['cnpj', company, false, true], ['contact-only', contactOnly, false, false]];
        for (const [what, provider, hasCpf, hasCnpj] of marks) {
          await api.makeProvider(provider, at, { unchecked: true });
          await page.goto(`/profile/${provider.userId}`);
          await expect(page.getByText(provider.name).first()).toBeVisible();
          await expect(page.getByTestId('badge-cpf-verified')).toHaveCount(hasCpf ? 1 : 0);
          await expect(page.getByTestId('badge-cnpj-active')).toHaveCount(hasCnpj ? 1 : 0);
          if (hasCpf) await expect(page.getByTestId('badge-cpf-verified')).toHaveText(t.cpfVerified);
          else await expect(page.getByText(VERIFIED_MARK), `${what}: no verified mark`).toHaveCount(0);
          if (hasCnpj) await expect(page.getByTestId('badge-cnpj-active')).toHaveText(t.cnpj);
          await shot(page, `profile-${what}`);
        }
        await page.goto(`/profile/${verified.userId}`);
        await expect(page.getByText(verified.name).first()).toBeVisible();
        expect(await page.locator('body').innerText(), 'public profile').not.toMatch(privateData);

        // Before an order: the quote shows no contact, document or legal name.
        const shout = await api.createShout(customer, at);
        await api.call('POST', `/shouts/${shout.id}/invite`, { token: customer.token, body: { providerId: verified.userId }, expect: [204] });
        const quote = await api.call('POST', `/shouts/${shout.id}/quotes`, { token: verified.token, body: { price: 200, message: 'Posso ir.' }, expect: [201] });
        await page.goto(`/dashboard/shouts/${shout.id}`);
        await expect(page.getByRole('button', { name: /^(aceitar orçamento|accept quote)$/i }).first()).toBeVisible();
        expect(await page.locator('body').innerText(), 'quote before an order').not.toMatch(privateData);
        await shot(page, 'quote-before-order', page.getByRole('button', { name: /^(aceitar orçamento|accept quote)$/i }).first());

        // With an order: name, legal name, masked document, phone and email.
        await api.call('PUT', `/quotes/${quote.id}/accept`, { token: customer.token });
        const order = await Api.eventually('the order', async () =>
          (await api.call<any[]>('GET', '/task-orders', { token: customer.token })).find((o) => o.shoutId === shout.id));
        const details = async (orderId: string) => {
          await page.goto(`/dashboard/task-orders/${orderId}`);
          await page.getByText(t.details).first().click();
        };
        await details(order.id);
        await expect(page.getByText(PERSON.name)).toBeVisible();
        await expect(page.getByText(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`)).toBeVisible();
        await expect(page.getByText(verified.email)).toBeVisible();
        await expect(page.getByTestId('badge-cpf-verified')).toBeVisible();
        const text = await page.locator('body').innerText();
        expect(text).not.toContain(formatCpf(cpf));
        expect(text).not.toMatch(/04\/03\/1990|03\/04\/1990|1990-03-04/);
        await shot(page, 'order-provider-cpf', page.getByText(verified.email));

        for (const [what, provider] of [['cnpj', company], ['contact-only', contactOnly]] as const) {
          // A provider needs a checked CPF or CNPJ to quote (SH-WEBFIX3). An order of a provider with neither is one from
          // before that rule: quote with a CNPJ, then remove it.
          if (what === 'contact-only') await api.call('POST', '/users/me/verify-cnpj', { token: provider.token, body: { cnpj: randomCnpj() } });
          const other = await api.orderFor(customer, provider, (await api.createShout(customer, at)).id);
          if (what === 'contact-only') withoutCnpj(provider.userId);
          await details(other.id);
          await expect(page.getByText(provider.email)).toBeVisible();
          await expect(page.getByText(VERIFIED_MARK), `${what}: no verified mark`).toHaveCount(0);
          if (what === 'cnpj') {
            await expect(page.getByTestId('badge-cnpj-active')).toHaveText(t.cnpj);
            await expect(page.getByText(t.unverified)).toHaveCount(0);
          } else {
            await expect(page.getByText(t.unverified)).toBeVisible();
          }
          await shot(page, `order-provider-${what}`, page.getByText(provider.email));
        }

        // After a cancel they are gone, on the order and on the quote.
        await api.call('PUT', `/task-orders/${order.id}/cancel`, { token: customer.token, body: { reason: 'No longer needed' } });
        for (const path of [`/dashboard/task-orders/${order.id}`, `/dashboard/shouts/${shout.id}`]) {
          await page.goto(path);
          await expect(page.getByText(shout.title).first()).toBeVisible();
          const toggle = page.getByText(t.details);
          if (await toggle.count()) await toggle.first().click();
          await page.waitForLoadState('networkidle');
          expect(await page.locator('body').innerText(), path).not.toMatch(privateData);
          await shot(page, path.includes('task-orders') ? 'order-cancelled' : 'quote-after-cancel');
        }
        await page.context().close();
      });
    });
  }
}

/** Takes the checked CNPJ away again, as for a provider whose order is older than the CPF-or-CNPJ rule. */
function withoutCnpj(userId: string): void {
  if (!/^[\w-]+$/.test(userId)) throw new Error('unexpected id');
  execFileSync('docker', ['exec', `shouts-local-pg-${process.env.SHOUTS_PG_PORT || '5432'}`, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'root', '-d', 'shouts_manager', '-c',
    `UPDATE users SET cnpj = NULL, cnpj_legal_name = NULL, cnpj_trade_name = NULL, cnpj_verified_at = NULL WHERE id = '${userId}'`]);
}
