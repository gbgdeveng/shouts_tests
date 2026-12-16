import { expect, test } from '@playwright/test';
import { Api, API_URL, PASSWORD, uniq } from './api';

/** SH-WEBFIX3: the day and time of the job. An unreadable or past one never posts the shout without it. */

const SHOTS = process.env.WEBFIX_SHOTS;
const YEAR = new Date().getFullYear() + 1;
const TEXT = {
  PTBR: { locale: 'pt-BR', next: 'Próximo →', more: 'Mais opções', name: 'Marcar dia e hora do serviço', error: /ainda não passaram/, day: `20/02/${YEAR}`, label: 'Dia do serviço', count: /^\d+ Gritos/i },
  ENUS: { locale: 'en-US', next: 'Next →', more: 'More options', name: 'Set a day and time for the job', error: /from now on/, day: `02/20/${YEAR}`, label: 'Day of the job', count: /^\d+ Shouts/i },
};

for (const [lang, width] of [['PTBR', 390], ['ENUS', 1280]] as ['PTBR' | 'ENUS', number][]) {
  test(`day and time of the job, ${lang} at ${width} px`, async ({ browser, request }) => {
    test.setTimeout(180_000);
    const t = TEXT[lang];
    const api = new Api(request);
    const customer = await api.newUser('Agenda', { locale: t.locale });
    await api.verifyPhone(customer);
    const context = await browser.newContext({ locale: t.locale, timezoneId: 'America/Sao_Paulo', viewport: { width, height: 900 } });
    await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const shot = async (name: string) => {
      if (!SHOTS) return;
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${SHOTS}/${name}-${lang}-${width}.png` });
    };
    await page.goto('/login');
    await page.getByPlaceholder(/@/).fill(customer.email);
    await page.getByPlaceholder('••••••••').fill(PASSWORD);
    await page.getByText(/^(login|entrar)$/i).last().click();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 60_000 }).toMatch(/^\/dashboard/);

    const posts: any[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url() === `${API_URL}/shouts`) posts.push(r.postDataJSON()); });
    await page.goto('/dashboard/shouts/create');
    const title = `Pia ${uniq().slice(-6)}`;
    await page.getByTestId('create-shout-intent').getByRole('textbox').fill(title);
    await page.getByText(t.next).click();
    await page.getByTestId('basics-location').fill('01310-100');
    await page.getByTestId('basics-location').blur();
    const form = page.getByTestId('create-shout-form');
    await expect(async () => { // a place just found is shown first and needs a second press
      if (!(await form.isVisible())) await page.getByText(t.next).last().click({ timeout: 2000 });
      await expect(form).toBeVisible({ timeout: 4000 });
    }).toPass({ timeout: 40_000 });
    await page.getByText(t.more).click();
    await page.getByText(t.name, { exact: true }).last().click();

    for (const [day, time] of [['', ''], ['01012020', '1430'], [`3102${YEAR}`, '1430'], [t.day, '']]) {
      await page.getByTestId('job-day').fill(day);
      await page.getByTestId('job-time').fill(time);
      await page.getByTestId('post-shout').click();
      await expect(page.getByTestId('job-time-error')).toHaveText(t.error, { timeout: 10_000 });
    }
    await expect(page.getByTestId('job-time-error')).toBeInViewport();
    await shot('job-time-refused');
    expect(posts).toHaveLength(0);

    await page.getByTestId('job-time').fill('1430');
    await page.getByTestId('post-shout').click();
    await page.waitForURL(/\/dashboard\/shouts$/);
    expect(posts).toHaveLength(1);
    expect(posts[0].scheduledFor).toBe(Date.parse(`${YEAR}-02-20T14:30:00-03:00`));

    const [shout] = (await api.call<any[]>('GET', '/shouts', { token: customer.token })).filter((s) => s.scheduledFor === posts[0].scheduledFor);
    await page.goto(`/dashboard/shouts/${shout.id}`);
    await expect(page.getByText(t.label)).toBeVisible();
    await expect(page.getByText(/20.*14:30|20.*2:30/).first()).toBeVisible();
    await shot('job-time-shown');
    await context.close();
  });
}
