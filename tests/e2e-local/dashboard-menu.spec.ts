import { Browser, expect, Page, test } from '@playwright/test';
import { Api, PASSWORD, TestUser } from './api';

/** SH-WEBFIX3: the dashboard of a new account, and Settings in the profile menu and the phone's bottom bar. */

const SHOTS = process.env.WEBFIX_SHOTS;
const TEXT = {
  PTBR: { locale: 'pt-BR', empty: 'Nenhuma atividade ainda', settings: 'Configurações' },
  ENUS: { locale: 'en-US', empty: 'No activity yet', settings: 'Settings' },
};

async function signedIn(browser: Browser, user: TestUser, lang: string, locale: string, width: number, dark: boolean): Promise<Page> {
  const context = await browser.newContext({ locale, viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light' });
  await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.goto('/login');
  await page.getByPlaceholder(/@/).fill(user.email);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByText(/^(login|entrar)$/i).last().click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);
  return page;
}

for (const [lang, t] of Object.entries(TEXT)) {
  for (const width of [1280, 390]) {
    test(`empty dashboard and settings, ${lang} at ${width} px`, async ({ browser, request }) => {
      const api = new Api(request);
      const user = await api.newUser('Vazia', { locale: t.locale });
      await api.verifyPhone(user);
      const dark = lang === 'ENUS';
      const page = await signedIn(browser, user, lang, t.locale, width, dark);
      const shot = async (name: string) => {
        if (!SHOTS) return;
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${SHOTS}/${name}-${lang}-${width}.png` });
      };

      await page.goto('/dashboard');
      const empty = page.getByText(t.empty, { exact: true }).first();
      await expect(empty).toBeVisible();
      const size = await empty.evaluate((el) => parseFloat((globalThis as any).getComputedStyle(el).fontSize));
      expect(size, 'a sentence is not a headline number').toBeLessThanOrEqual(16);
      await expect(page.getByText(/\+\d+ (este mês|this month)/), 'no invented trend').toHaveCount(0);
      await shot('dashboard-empty');

      if (width === 390) {
        await page.getByText(t.settings, { exact: true }).last().click(); // the bottom bar
        await page.waitForURL('**/dashboard/platform-settings');
        await page.goto('/dashboard');
      } else {
        await expect(page.getByText(t.settings, { exact: true }), 'not in the sidebar').toHaveCount(0);
      }

      const button = page.getByTestId('user-menu-button');
      await button.click();
      await shot('user-menu');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('user-menu')).toHaveCount(0);
      await button.press('Enter');
      await page.keyboard.press('Tab'); // from My profile to Settings
      await page.keyboard.press('Enter');
      await page.waitForURL('**/dashboard/platform-settings');
      await expect(page.getByTestId('user-menu')).toHaveCount(0);
      await shot('settings');

      await page.goto('/');
      if (width === 390) {
        await page.getByTestId('mobile-menu-button').click();
        await page.getByTestId('mobile-menu-settings').click();
      } else {
        await button.click();
        await shot('user-menu-public');
        await page.getByTestId('user-menu-settings').click();
      }
      await page.waitForURL('**/dashboard/platform-settings');

      for (const [name, path] of [['shouts', '/dashboard/shouts'], ['messages', '/dashboard/messages'], ['work', '/dashboard/work']]) {
        await page.goto(path);
        await shot(`empty-${name}`);
      }
      await page.context().close();
    });
  }
}
