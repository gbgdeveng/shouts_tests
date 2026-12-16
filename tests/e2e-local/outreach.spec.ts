import { expect, test } from '@playwright/test';
import { API_URL, Api, north, placeId, randomBrMobile, remotePoint, TWILIO_BASE_URL, twilioSignature } from './api';

/**
 * SH-E2EPLUS 3 (SH-DISPATCH D3/D4): a scraped prospect near a new shout gets an SMS (local outbox) with a token
 * link; the landing page shows the invite; signing up with the token and creating a provider profile claims it
 * (the shout lands in the new provider's assignments). A signed inbound STOP suppresses another prospect's number,
 * and re-ingesting that number is skipped. The prospects are ingested after the shout, so they reach it through
 * prospect-side matching once tagged.
 */
test('prospect outreach: SMS -> landing -> claim; STOP suppresses; re-ingest skips', async ({ request, page }) => {
  const api = new Api(request);
  const at = remotePoint();
  const phoneA = randomBrMobile();
  const phoneB = randomBrMobile();
  const business = (n: string) => `Encanador E2E ${n} ${Date.now() % 100000}`;
  const prospect = (name: string, phone: string, km: number) => ({
    googlePlaceId: placeId(), businessName: name, phoneE164: phone, googleTypes: ['plumber'],
    lat: north(at, km).lat, lng: north(at, km).lng, addressLabel: 'E2E',
  });
  const nameA = business('A');

  // The shout comes first: ingested prospects are tagged asynchronously and then matched with the newest open shouts
  // nearby (SH-SCRAPEFLOW prospect-side matching), so this run's shout wins over any other open shout within 30 km.
  const c = await api.newUser('Customer');
  const shout = await api.createShout(c, at);

  const ingest = await api.internal('POST', '/internal/prospective-providers/ingest', [
    prospect(nameA, phoneA, 2), prospect(business('B'), phoneB, 3),
  ]);
  expect(ingest.status).toBe(200);
  expect(ingest.body.ingested).toBe(2);

  const smsTo = async (phone: string) =>
    (await api.outbox(phone)).find((m) => m.channel === 'sms' && m.body.includes(`/p/shouts/${shout.id}?i=`));
  const smsA = await Api.eventually('the outreach SMS to prospect A', () => smsTo(phoneA));
  await Api.eventually('the outreach SMS to prospect B', () => smsTo(phoneB));
  const token = smsA.body.match(/[?&]i=([0-9a-f-]{36})/)?.[1];
  expect(token, smsA.body).toBeTruthy();

  await test.step('landing page reports the click and offers signup with the token', async () => {
    const click = page.waitForResponse((r) => r.url().includes(`/public/outreach/${token}/click`) && r.request().method() === 'POST', { timeout: 90_000 });
    await page.goto(`/p/shouts/${shout.id}?i=${token}`);
    const res = await click;
    expect(res.status()).toBe(200);
    expect((await res.json()).businessName).toBe(nameA);
    // An open shout shows its preview and the signup CTA (the business name only shows once the shout closed).
    await expect(page.getByText(shout.title).first()).toBeVisible({ timeout: 60_000 });
    // The card's CTA follows its subtitle (the header and footer have their own "Cadastrar").
    await page.getByText(/cadastre-se grátis|sign up free/i).first()
      .locator('xpath=following::*[normalize-space()="Cadastrar" or normalize-space()="Sign up"][1]').click();
    await expect.poll(() => page.url(), { timeout: 30_000 }).toContain(`i=${token}`);
  });

  await test.step('claim: sign up with the token, become a provider', async () => {
    const claimant = await api.newUser('Claimant', { inviteToken: token });
    await api.makeProvider(claimant, at);
    await Api.eventually('the invited shout is in the claimant\'s assignments', async () => {
      const list: any[] = await api.call('GET', '/shouts/recommended/mine', { token: claimant.token });
      return list.some((x) => (x.shoutId ?? x.id ?? x.shout?.id) === shout.id);
    });
    // SH-WEBFIX3: the stricter quote rules let an invited business answer, also when the shout isn't public.
    await api.call('POST', `/shouts/${shout.id}/quotes`, { token: claimant.token, body: { price: 180 }, expect: [201] });
  });

  await test.step('STOP from prospect B (signed Twilio webhook) suppresses the number', async () => {
    const url = `${TWILIO_BASE_URL}/public/outreach/twilio/inbound`;
    const form = { From: phoneB, Body: 'STOP', MessageSid: `SM${Date.now()}` };
    const forged = await request.post(`${API_URL}/public/outreach/twilio/inbound`, {
      form, headers: { 'X-Twilio-Signature': 'bad' },
    });
    expect(forged.status(), 'unsigned callbacks are rejected').toBe(403);
    const ok = await request.post(`${API_URL}/public/outreach/twilio/inbound`, {
      form, headers: { 'X-Twilio-Signature': twilioSignature(url, form) },
    });
    expect(ok.status()).toBe(200);

    const again = await api.internal('POST', '/internal/prospective-providers/ingest', [prospect(business('B2'), phoneB, 3)]);
    expect(again.status).toBe(200);
    expect(again.body.ingested, 'a suppressed number is not re-ingested').toBe(0);
  });
});
