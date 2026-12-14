import { expect, test } from '@playwright/test';
import { Api, placeId, randomBrMobile } from './api';

/**
 * SH-E2EPLUS 5 (SH-COVERAGE): a user in a city nobody covers queues a coverage request; a fake scraper worker
 * claims it, "scrapes" (ingests one prospect) and completes it. The local fake geocoder makes each 00xxxxxx CEP its
 * own synthetic city ("Cidade Local <6 digits>", TO), so every run starts uncovered. Other queued cities the worker
 * claims on the way are completed too (local data only).
 */
test('coverage: uncovered city -> queued -> worker claim/complete with a fake source', async ({ request }) => {
  const api = new Api(request);
  const digits = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
  const city = `Cidade Local ${digits}`;
  const workerId = `e2e-fake-worker-${Date.now()}`;

  const u = await api.newUser('Resident');
  const me = await api.call('PUT', '/users/location', { token: u.token, body: { cep: `00${digits}` } });
  expect(me.geolocation?.city ?? me.city, JSON.stringify(me)).toBe(city);

  const claimed = await Api.eventually(`a claim for ${city}`, async () => {
    for (let i = 0; i < 50; i++) {
      const r = await api.internal('POST', '/internal/coverage/claim', { workerId });
      if (r.status === 204) return undefined; // queue empty: our request isn't there yet
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      if (r.body.city === city) return r.body;
      await api.internal('POST', '/internal/coverage/complete', {
        cityKey: r.body.cityKey, workerId, attempt: r.body.attempt, status: 'DONE', prospectsFound: 0,
      });
    }
    return undefined;
  }, 20_000);
  expect(claimed.uf).toBe('TO');
  expect(claimed.attempt).toBe(1);

  const ingest = await api.internal('POST', '/internal/prospective-providers/ingest', [{
    googlePlaceId: placeId(), businessName: `Encanador ${city}`, phoneE164: randomBrMobile(),
    googleTypes: ['plumber'], lat: claimed.centerLat, lng: claimed.centerLng,
  }]);
  expect(ingest.body.ingested).toBe(1);

  const done = { cityKey: claimed.cityKey, workerId, attempt: claimed.attempt, status: 'DONE', prospectsFound: 1 };
  const complete = await api.internal('POST', '/internal/coverage/complete', done);
  expect(complete.status).toBe(200);
  expect(complete.body.status).toBe('DONE');
  expect((await api.internal('POST', '/internal/coverage/complete', done)).status, 'not claimed any more').toBe(409);

  // A covered city isn't queued again: another resident there doesn't put it back in the queue.
  const neighbour = await api.newUser('Neighbour');
  await api.call('PUT', '/users/location', { token: neighbour.token, body: { cep: `00${digits}` } });
  const dry = await api.internal('POST', '/internal/coverage/claim', { workerId, dryRun: true });
  if (dry.status === 200) expect(dry.body.city).not.toBe(city);
});
