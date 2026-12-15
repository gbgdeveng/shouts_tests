import { expect, test } from '@playwright/test';
import { Api, LatLng, north, placeId, randomBrMobile } from './api';

/**
 * SH-E2EPLUS 4 (SH-ESCALATE): a shout nobody answered is escalated by the job (run on demand locally with its
 * clock moved forward). Wave 2 widens every radius by 1.5x: a provider 13 km away with a 10 km area, and a prospect
 * 40 km away (beyond the 30 km first pass, inside 45 km), are only reached by the second wave. Each stage runs once.
 */

// Amazonas, 2-8 S 58-68 W, used by no other spec. A new prospect is also texted for any older open shout within 30 km,
// and then no longer for this one: on a long-lived database the shouts left open in the shared area broke 1 run in 5.
const ownArea = (): LatLng => ({ lat: -2 - Math.random() * 6, lng: -58 - Math.random() * 10 });

let cancelShout: (() => Promise<unknown>) | undefined;
test.afterEach(async () => {
  await cancelShout?.();
  cancelShout = undefined;
});

test('escalation: wave 2 reaches a wider radius once; the final stage follows', async ({ request }) => {
  const api = new Api(request);
  const at = ownArea();
  const runJob = async (advanceMinutes: number) => {
    const r = await api.internal('POST', `/internal/local/jobs/escalation?advanceMinutes=${advanceMinutes}`);
    expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(200);
    return (r.body.waves as any[]).filter((w) => w.shoutId === shout.id);
  };

  const p = await api.newUser('Provider');
  await api.makeProvider(p, north(at, 13), { radiusKm: 10 });
  const prospectPhone = randomBrMobile();
  const far = north(at, 40);
  const ingest = await api.internal('POST', '/internal/prospective-providers/ingest', [{
    googlePlaceId: placeId(), businessName: `Encanador Longe ${Date.now() % 100000}`, phoneE164: prospectPhone,
    googleTypes: ['plumber'], lat: far.lat, lng: far.lng,
  }]);
  expect(ingest.body.ingested).toBe(1);

  const c = await api.newUser('Customer');
  const shout = await api.createShout(c, at);
  cancelShout = () => api.call('PATCH', `/shouts/${shout.id}`, { token: c.token, body: { status: 'CANCELLED' } });

  // First pass (matching on create): nobody in range. Give the in-process handler time to finish.
  await new Promise((r) => setTimeout(r, 3_000));
  const recommended = async () => ((await api.call('GET', '/shouts/recommended/mine', { token: p.token })) as any[])
    .some((x) => (x.shoutId ?? x.id ?? x.shout?.id) === shout.id);
  expect(await recommended(), 'the 13 km provider is outside the first pass').toBe(false);
  expect((await api.outbox(prospectPhone)).length, 'the 40 km prospect is outside the first pass').toBe(0);

  const wave2 = await runJob(31);
  expect(wave2).toHaveLength(1);
  expect(wave2[0].stage).toBe('WAVE_2');
  // At least ours: another run's provider or prospect can sit inside this shout's wider radius too.
  expect(wave2[0].providersMatched).toBeGreaterThanOrEqual(1);
  expect(wave2[0].prospectsContacted).toBeGreaterThanOrEqual(1);
  expect(await recommended()).toBe(true);
  await api.notification(p, 'NEW_SHOUT_MATCH', (n) => n.relatedShoutId === shout.id);
  expect((await api.outbox(prospectPhone)).some((m) => m.body.includes(`/p/shouts/${shout.id}?i=`))).toBe(true);

  expect(await runJob(31), 'wave 2 runs once per shout').toHaveLength(0);

  const final = await runJob(121);
  expect(final).toHaveLength(1);
  expect(final[0].stage).toBe('FINAL');
});
