import { expect, test } from '@playwright/test';
import { Api, PASSWORD } from './api';

/** SH-WEBFIX3: people can change their name on the web until their CPF is checked. */

const SHOTS = process.env.WEBFIX_SHOTS;
const TEXT = {
  PTBR: { locale: 'pt-BR', save: 'Salvar', saved: 'Nome salvo', required: 'Este campo é obrigatório', locked: 'O nome não pode ser alterado depois da verificação do CPF.' },
  ENUS: { locale: 'en-US', save: 'Save', saved: 'Name saved', required: 'This field is required', locked: "The name can't be changed after the CPF check." },
};

for (const [lang, t] of Object.entries(TEXT)) {
  for (const width of [1280, 390]) {
    test(`own name, ${lang} at ${width} px`, async ({ browser, request }) => {
      const api = new Api(request);
      const user = await api.newUser('Nome', { locale: t.locale });
      await api.verifyPhone(user);
      const context = await browser.newContext({ locale: t.locale, viewport: { width, height: 900 } });
      await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
      const page = await context.newPage();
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

      // What the page shows once the backend says the CPF is checked.
      await page.route(/\/users\/(me|[^/?]+)(\?.*)?$/, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        return route.fulfill({ response, json: { ...(await response.json()), cpfVerified: true } });
      });
      await page.reload();
      await expect(page.getByTestId('profile-name-locked')).toHaveText(name);
      await expect(page.getByText(t.locked)).toBeVisible();
      await expect(input).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/name-locked-${lang}-${width}.png` });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
    });
  }
}
