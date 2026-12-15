import { expect, test } from '@playwright/test';
import { API_URL, Api, north, randomBrMobile, TWILIO_BASE_URL, twilioSignature } from './api';

/** The provider_scraper fake Places server that `make local` starts (shouts_manager scripts/local-stack.sh). */
const FAKE_PLACES_URL = process.env.SHOUTS_FAKE_PLACES_URL || `http://localhost:${process.env.SHOUTS_FAKE_PLACES_PORT || '8090'}`;

/** Where the local fake geocoder puts the synthetic city of CEP 00<digits> (shouts_manager LocalFakeExternalApis). */
function syntheticCity(digits: string) {
  const n = Number(digits);
  return { lat: -6.0 - (n % 1000) / 125.0, lng: -46.0 - (Math.floor(n / 1000) % 1000) / 125.0 };
}

/** "+5511912345678" as Google formats it ("+55 11 91234-5678"); the scraper normalizes it back to E.164. */
const googlePhone = (e164: string) => `+55 ${e164.slice(3, 5)} ${e164.slice(5, 10)}-${e164.slice(10)}`;

/**
 * SH-SCRAPEFLOW: registration-driven, queue-based scraping end to end, with the real provider_scraper worker
 * against the fake Places server (no Google, no AWS). A user's CEP puts its synthetic city in the coverage queue;
 * the dispatcher claims it and sends scrape.discover over SQS (ElasticMQ); the worker the backend launched discovers
 * IDs, the backend plans the fetch, the worker reports the businesses over scrape-events; each prospect is tagged
 * asynchronously and only then matched with the open shout, which sends the outreach SMS (local outbox). A
 * permanently closed business is dropped. A whole-message opt-out reply suppresses the number with one confirmation.
 * An ops dry run of the covered city discovers again for free and plans nothing to buy (known IDs are fresh).
 */
test('scrape flow: registration -> queued area -> SQS job -> tagged prospect -> matched SMS; opt-out; ops dry run', async ({ request }) => {
  const api = new Api(request);
  const digits = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
  const city = `Cidade Local ${digits}`;
  const cityKey = `to:cidade local ${digits}`;
  const center = syntheticCity(digits);
  const near = north(center, 0.5);
  const stamp = Date.now() % 1e6;
  const plumberPhone = randomBrMobile();
  const closedPhone = randomBrMobile();
  const plumber = {
    id: `e2e-scrape-plumber-${digits}-${stamp}`, displayName: { text: `Encanador Scrape ${digits}` },
    formattedAddress: `Rua Local, ${city} - TO`, location: { latitude: near.lat, longitude: near.lng },
    types: ['plumber', 'point_of_interest', 'establishment'], primaryType: 'plumber', businessStatus: 'OPERATIONAL',
    internationalPhoneNumber: googlePhone(plumberPhone),
  };
  const closed = {
    ...plumber, id: `e2e-scrape-closed-${digits}-${stamp}`, displayName: { text: `Encanador Fechado ${digits}` },
    businessStatus: 'CLOSED_PERMANENTLY', internationalPhoneNumber: googlePhone(closedPhone),
  };

  await test.step('seed the fake Places server with two businesses in the synthetic city', async () => {
    const seeded = await request.post(`${FAKE_PLACES_URL}/__places`, { data: { places: [plumber, closed] } })
      .catch((e) => { throw new Error(`fake Places at ${FAKE_PLACES_URL} (is make local running with ../provider_scraper?): ${e}`); });
    expect(seeded.status()).toBe(200);
  });

  const c = await api.newUser('Customer');
  const shout = await api.createShout(c, near);

  await test.step('ops API: key required, unknown area 404', async () => {
    const res = await request.post(`${API_URL}/internal/scrape/jobs`, { data: { cityKey } });
    expect(res.status()).toBe(401);
    expect((await api.internal('POST', '/internal/scrape/jobs', { cityKey })).status, 'no registrations yet: unknown area').toBe(404);
  });

  await test.step('a resident registers there: the area is queued and scraped on its own', async () => {
    const u = await api.newUser('Resident');
    const me = await api.call('PUT', '/users/location', { token: u.token, body: { cep: `00${digits}` } });
    expect(me.geolocation?.city ?? me.city, JSON.stringify(me)).toBe(city);
  });

  const smsFor = async (phone: string) =>
    (await api.outbox(phone)).filter((m) => m.channel === 'sms');
  await test.step('the scraped plumber is tagged, matched with the open shout and gets the outreach SMS', async () => {
    const sms = await Api.eventually('the outreach SMS to the scraped plumber', async () =>
      (await smsFor(plumberPhone)).find((m) => m.body.includes(`/p/shouts/${shout.id}?i=`)), 90_000);
    expect(sms.body).toMatch(/[?&]i=[0-9a-f-]{36}/);
    expect(await smsFor(closedPhone), 'a permanently closed business is dropped').toHaveLength(0);
  });

  await test.step('a whole-message opt-out reply suppresses the number with exactly one confirmation', async () => {
    const url = `${TWILIO_BASE_URL}/public/outreach/twilio/inbound`;
    const reply = async (body: string) => {
      const form = { From: plumberPhone, Body: body, MessageSid: `SM${Date.now()}${Math.floor(Math.random() * 1e6)}` };
      const res = await request.post(`${API_URL}/public/outreach/twilio/inbound`, {
        form, headers: { 'X-Twilio-Signature': twilioSignature(url, form) },
      });
      expect(res.status()).toBe(200);
    };
    const before = (await smsFor(plumberPhone)).length;
    await reply('  Não ');
    await Api.eventually('the opt-out confirmation', async () => (await smsFor(plumberPhone)).length === before + 1 || undefined);
    await reply('SAIR');
    await new Promise((r) => setTimeout(r, 3_000));
    expect((await smsFor(plumberPhone)).length, 'only one confirmation per number').toBe(before + 1);
  });

  await test.step('ops dry run of the covered city: free discovery, nothing to buy', async () => {
    const created = await Api.eventually('the area to be idle again', async () => {
      const r = await api.internal('POST', '/internal/scrape/jobs', { cityKey, dryRun: true });
      if (r.status === 409) return undefined; // the registration job is still finishing
      return r;
    });
    expect(created.status, JSON.stringify(created.body)).toBe(202);
    expect(created.body.dryRun).toBe(true);
    const job = await Api.eventually('the dry run to be PLANNED', async () => {
      const r = await api.internal('GET', `/internal/scrape/jobs/${created.body.jobId}`);
      expect(r.status).toBe(200);
      expect(r.body.status, JSON.stringify(r.body)).not.toBe('FAILED');
      return r.body.status === 'PLANNED' ? r.body : undefined;
    }, 60_000);
    expect(job.discovery.placeIds, JSON.stringify(job)).toBeGreaterThanOrEqual(1);
    expect(job.calls.textSearchEnterprise + job.calls.placeDetailsEnterprise, 'a dry run never buys data').toBe(0);
    expect(Number(job.costUsd)).toBe(0);
    expect(job.prospectsIngested).toBe(0);
  });
});
