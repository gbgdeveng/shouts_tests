import { expect, test } from '@playwright/test';
import { Api, LatLng, north, placeId, randomBrMobile } from './api';

/**
 * SH-SCRAPESCALE: texts to prospects wait for the send window. Locally the window is open until a test closes it (for
 * 12 hours); the job that sends held texts runs on demand with its clock moved forward.
 */

// Mato Grosso / Rondonia, 10-14 S 56-64 W, used by no other spec: an older open shout nearby would be texted for too.
const ownArea = (): LatLng => ({ lat: -10 - Math.random() * 4, lng: -56 - Math.random() * 8 });
const OPENING = 12 * 60;

const cleanups: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

test('a shout at night: nobody is texted until the window opens, then everybody who fits, once', async ({ request }) => {
  const api = new Api(request);
  const at = ownArea();
  const sendWindow = async (closed: boolean) =>
    expect((await api.internal('POST', `/internal/local/jobs/send-window?closed=${closed}`)).status).toBe(204);
  const job = async (name: string, advanceMinutes: number) => {
    const r = await api.internal('POST', `/internal/local/jobs/${name}?advanceMinutes=${advanceMinutes}`);
    expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(200);
    return (r.body.steps ?? r.body.waves) as any[];
  };
  const plumber = async (km: number) => {
    const phone = randomBrMobile();
    const where = north(at, km);
    const r = await api.internal('POST', '/internal/prospective-providers/ingest', [{
      googlePlaceId: placeId(), businessName: `Encanador Noite ${Date.now() % 100000}`, phoneE164: phone,
      googleTypes: ['plumber'], lat: where.lat, lng: where.lng,
    }]);
    expect(r.body.ingested).toBe(1);
    return phone;
  };
  const textsFor = async (phone: string, shoutId: string) =>
    (await api.outbox(phone)).filter((m) => m.body.includes(`/p/shouts/${shoutId}?i=`)).length;

  cleanups.push(() => sendWindow(false));
  await sendWindow(true);

  const before = await plumber(3);
  const customer = await api.newUser('Customer');
  const cancel = (id: string) => api.call('PATCH', `/shouts/${id}`, { token: customer.token, body: { status: 'CANCELLED' } });
  const shout = await api.createShout(customer, at);
  cleanups.push(() => cancel(shout.id));
  const cancelled = await api.createShout(customer, at);
  // A business that gets its tags during the night, when the shout already exists.
  const after = await plumber(5);
  await new Promise((r) => setTimeout(r, 4_000));

  // The second wave is due for the registered providers; the texts still wait.
  const waves = (await job('escalation', 31)).filter((w) => w.shoutId === shout.id);
  expect(waves).toEqual([expect.objectContaining({ stage: 'WAVE_2', prospectsContacted: 0 })]);
  expect(await job('held-outreach', 0)).toEqual([]);
  expect(await textsFor(before, shout.id) + await textsFor(after, shout.id), 'nobody is texted at night').toBe(0);

  await cancel(cancelled.id);
  await sendWindow(false);
  const opening = await job('held-outreach', OPENING + 1);
  const steps = (id: string) => opening.filter((s) => s.shoutId === id);
  expect(steps(shout.id)).toEqual([expect.objectContaining({ step: 'FIRST', contacted: 2, outcome: 'sent' })]);
  expect(steps(cancelled.id).map((s) => s.contacted), 'a shout cancelled overnight').not.toContain(2);
  expect(await textsFor(before, shout.id)).toBe(1);
  expect(await textsFor(after, shout.id)).toBe(1);
  expect(await textsFor(before, cancelled.id) + await textsFor(after, cancelled.id)).toBe(0);

  // The wave follows 30 minutes of open window later and texts nobody twice.
  const wave = (await job('held-outreach', OPENING + 31)).filter((s) => s.shoutId === shout.id);
  expect(wave).toEqual([expect.objectContaining({ step: 'WAVE_2', contacted: 0 })]);
  expect(await textsFor(before, shout.id)).toBe(1);
});
