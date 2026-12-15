// SH-WEBFIX3 item 12: the public landing pages state only what the platform knows.
import { test, expect, Page } from '@playwright/test';

const SHOTS = process.env.WEBFIX_SHOTS;
const PAGES = { customer: '/', provider: '/', become: '/become-provider', how: '/how-it-works' } as const;
const SAMPLES = /Carlos R\.|Luana S\.|Marcos P\.|Torneira vazando|Leaking faucet|Assemble wardrobe|R\$ ?45\b|2[.,]6 ?(K|mil)|1[.,]2 ?(K|mil)\b/;
// No payments and no checks of every provider exist; nobody knows how many people take part.
const UNTRUE = /suas abilidades|criptografadas|is encrypted|verificad|verified|certifi|background|antecedentes|garantid|payout|pagamento|paid|milhares|thousands|50\+/i;
const CLAIMED_NUMBERS = /R\$|~\d|\d[.,]\d|\b(LIVE|AO VIVO)\b/;

async function empty(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await page.route('**/public/stats*', (r) => r.fulfill(json({ activeNationwide: 0, waitingLocally: 1, totalProviders: 0, totalCompleted: 0, avgResponseMinutes: null, avgRating: null })));
  await page.route('**/public/provider-stats', (r) => r.fulfill(json({ totalProviders: 0, averageRating: 0, totalReviews: 0, completedToday: 0 })));
  await page.route('**/public/landing/jobs*', (r) => r.fulfill(json([])));
  await page.route('**/public/reviews/featured*', (r) => r.fulfill(json([])));
}

for (const state of ['empty', 'down', 'real'] as const) {
  for (const lang of ['PTBR', 'ENUS'] as const) {
    for (const width of [1280, 390]) {
      test(`landing pages, ${state}, ${lang}, ${width}px`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        await context.addInitScript((l) => localStorage.setItem('shouts_locale', l), lang);
        const page = await context.newPage();
        if (state === 'empty') await empty(page);
        if (state === 'down') await page.route(/\/public\/(stats|provider-stats|landing|reviews)/, (r) => r.fulfill({ status: 500, body: '' }));
        for (const [name, url] of Object.entries(PAGES)) {
          await page.goto(url);
          if (name === 'provider') await page.getByText(lang === 'PTBR' ? 'Posso Ajudar' : 'I Can Help').first().click();
          await page.waitForTimeout(state === 'down' ? 2500 : 900);
          const text = await page.locator('body').innerText();
          expect(text, name).not.toMatch(SAMPLES);
          expect(text, name).not.toMatch(UNTRUE);
          if (state !== 'real') expect(text, name).not.toMatch(CLAIMED_NUMBERS);
          if (state !== 'real') expect(text, `${name} points at reviews nobody wrote`).not.toMatch(/^(Avaliações de clientes|Customer reviews)$/m);
          const overflow = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth');
          expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
          const cutOff = await page.evaluate(`[...document.querySelectorAll('[tabindex="0"], a, button, input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > window.innerWidth + 1 || r.left < -1); }).map((e) => e.innerText || e.placeholder)`);
          expect(cutOff, `${name} has controls past the edge`).toEqual([]);
          if (SHOTS && state !== 'down') {
            // The page scrolls inside a div: grow the viewport to see all of it.
            const height = (await page.evaluate(`Math.max(...[...document.querySelectorAll('div')].map((d) => d.scrollHeight))`)) as number;
            await page.setViewportSize({ width, height: Math.min(height, 9000) });
            await page.waitForTimeout(400);
            await page.screenshot({ path: `${SHOTS}/${name}-${state}-${lang === 'PTBR' ? 'pt' : 'en'}-${width}.png` });
            await page.setViewportSize({ width, height: 900 });
          }
        }
        await context.close();
      });
    }
  }
}
