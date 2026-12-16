import { expect, test } from '@playwright/test';
import { Api, formatCpf, PASSWORD, randomCpf, REGISTRY_PERSON } from './api';

/** SH-WEBFIX3: people can change their name on the web until their CPF is checked. */

const SHOTS = process.env.WEBFIX_SHOTS;
const TEXT = {
  PTBR: { locale: 'pt-BR', save: 'Salvar', saved: 'Nome salvo', required: 'Este campo é obrigatório', locked: 'O nome não pode ser alterado depois da verificação do CPF.', stays: /Depois da verificação do CPF, ele não pode mais ser alterado/ },
  ENUS: { locale: 'en-US', save: 'Save', saved: 'Name saved', required: 'This field is required', locked: "The name can't be changed after the CPF check.", stays: /After the CPF check it can no longer be changed/ },
};

for (const [lang, t] of Object.entries(TEXT)) {
  for (const width of [1280, 390]) {
    test(`own name, ${lang} at ${width} px`, async ({ browser, request }) => {
      const api = new Api(request);
      const user = await api.newUser('Nome', { locale: t.locale });
      await api.verifyPhone(user);
      const cpf = randomCpf();
      const context = await browser.newContext({ locale: t.locale, viewport: { width, height: 900 } });
      await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      await page.goto('/login');
      await page.getByPlaceholder(/@/).fill(user.email);
      await page.getByPlaceholder('••••••••').fill(PASSWORD);
      await page.getByText(/^(login|entrar)$/i).last().click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);

      await page.goto('/dashboard/profile');
      const input = page.getByTestId('profile-name-input');
      const save = input.locator('xpath=..').getByText(t.save, { exact: true });
      await expect(input).toHaveValue(user.name);
      await input.fill('   ');
      await save.click();
      await expect(page.getByText(t.required)).toBeVisible();

      const name = `Íris d'Ávila ${width}`;
      await input.fill(`  Íris   d'Ávila ${width} `);
      await save.click();
      await expect(page.getByText(t.saved)).toBeVisible();
      await expect(input).toHaveValue(name);
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible(); // the profile's head, without a reload
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/name-editable-${lang}-${width}.png` });
      await page.reload();
      await expect(input).toHaveValue(name);

      // The form for the CPF asks for the name others see and says that it stays.
      const shown = `Íris Social ${width}`;
      await page.getByTestId('profile-verify-cpf').click();
      await expect(page.getByTestId('cpf-form-display-name')).toHaveValue(name);
      await expect(page.getByText(t.stays)).toBeVisible();
      await page.getByTestId('cpf-form-cpf').fill(formatCpf(cpf));
      await page.getByTestId('cpf-form-legal-name').fill(REGISTRY_PERSON.legalName);
      await page.getByTestId('cpf-form-birth-date').fill('01/01/1990');
      await page.getByTestId('cpf-form-display-name').fill('Íris Verificada ✓');
      await page.getByTestId('cpf-form-submit').click();
      await expect(page.getByTestId('cpf-form-display-name-error')).toBeVisible();
      if (SHOTS) await page.waitForTimeout(800); // the form fades in
      expect(await api.registryCalls(cpf), 'a refused name uses up no check').toBe(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cpf-form-name-refused-${lang}-${width}.png` });
      await page.getByTestId('cpf-form-display-name').fill(shown);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/cpf-form-name-${lang}-${width}.png` });
      await page.getByTestId('cpf-form-submit').click();

      await expect(page.getByTestId('profile-name-locked')).toHaveText(name);
      await expect(page.getByText(t.locked).first()).toBeVisible();
      await expect(input).toHaveCount(0);
      await page.waitForTimeout(600);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/name-locked-${lang}-${width}.png` });
      expect(await api.call('GET', '/users/me', { token: user.token })).toMatchObject({ name, displayName: shown, cpfVerified: true });
      const renamed = await api.send('PUT', '/users', { token: user.token, body: { id: user.userId, name: 'Outro Nome' } });
      expect([renamed.status, renamed.body.error]).toEqual([409, 'NameLocked']);
      await context.close();
    });
  }
}
