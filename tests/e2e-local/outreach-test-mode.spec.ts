import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { API_URL, Api, north, placeId, randomBrMobile, remotePoint, TWILIO_BASE_URL, twilioSignature } from './api';

/**
 * SH-OUTREACHTEST: with OUTREACH_TEST_RECIPIENT set, every outreach SMS goes to that phone. Needs a backend started
 * in that mode with the Twilio sender pointed at this spec's fake Twilio (README, "Outreach test mode"), so it is
 * skipped in a normal run.
 */
const TEST_PHONE = process.env.OUTREACH_TEST_RECIPIENT || '';
const FAKE_TWILIO_PORT = Number(process.env.FAKE_TWILIO_PORT || 8099);

test.skip(!TEST_PHONE, 'OUTREACH_TEST_RECIPIENT is not set');

let server: Server;
const sent: { sid: string; to: string; body: string }[] = [];

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const form = new URLSearchParams(raw);
      const sid = `SMfake${Date.now()}${sent.length}`;
      sent.push({ sid, to: form.get('To') ?? '', body: form.get('Body') ?? '' });
      res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ sid }));
    });
  });
  await new Promise<void>((resolve) => { server.listen(FAKE_TWILIO_PORT, '127.0.0.1', resolve); });
});

test.afterAll(async () => { await new Promise((resolve) => { server.close(resolve); }); });

test('outreach test mode: only the test phone is texted; its opt-out and bounces spare the prospects', async ({ request }) => {
  const api = new Api(request);
  const at = remotePoint();
  const phones = [randomBrMobile(), randomBrMobile()];
  const prospect = (phone: string, km: number) => ({
    googlePlaceId: placeId(), businessName: `Encanador Teste ${km}`, phoneE164: phone, googleTypes: ['plumber'],
    lat: north(at, km).lat, lng: north(at, km).lng, addressLabel: 'E2E',
  });
  const twilio = async (path: 'inbound' | 'status', form: Record<string, string>) => {
    const res = await request.post(`${API_URL}/public/outreach/twilio/${path}`, {
      form, headers: { 'X-Twilio-Signature': twilioSignature(`${TWILIO_BASE_URL}/public/outreach/twilio/${path}`, form) },
    });
    expect(res.ok(), `${path}: ${res.status()}`).toBe(true);
  };
  const invites = (shoutId: string) => sent.filter((m) => m.body.includes(`/p/shouts/${shoutId}?i=`));
  const confirmations = () => sent.filter((m) => m.body.startsWith('Você não receberá mais mensagens'));

  const customer = await api.newUser('Customer');
  const shout = await api.createShout(customer, at);
  const ingest = await api.internal('POST', '/internal/prospective-providers/ingest', [prospect(phones[0], 2), prospect(phones[1], 3)]);
  expect(ingest.body.ingested).toBe(2);
  await Api.eventually('both prospects\' SMS', async () => invites(shout.id).length === 2);

  await test.step('the invite prefills the test phone, not the prospect\'s', async () => {
    const token = invites(shout.id)[0].body.match(/[?&]i=([0-9a-f-]{36})/)?.[1];
    const click = await request.post(`${API_URL}/public/outreach/${token}/click`);
    expect(click.status()).toBe(200);
    const invite = await click.text();
    expect(invite).toContain(TEST_PHONE);
    for (const phone of phones) expect(invite).not.toContain(phone);
  });

  await test.step('SAIR from the test phone is confirmed every time', async () => {
    for (const n of [1, 2]) {
      await twilio('inbound', { From: TEST_PHONE, Body: 'SAIR', MessageSid: `SMin${Date.now()}` });
      await Api.eventually(`confirmation ${n}`, async () => confirmations().length === n);
    }
  });

  await test.step('a permanent failure on the test phone', async () => {
    await twilio('status', { MessageSid: invites(shout.id)[1].sid, MessageStatus: 'failed', ErrorCode: '21211' });
  });

  await test.step('the prospects are not suppressed and the test phone still gets SMS', async () => {
    const again = await api.internal('POST', '/internal/prospective-providers/ingest', phones.map((p, i) => prospect(p, i + 2)));
    expect(again.body.ingested, 'suppressed numbers would be skipped').toBe(2);

    const at2 = remotePoint();
    const next = await api.createShout(await api.newUser('Customer'), at2);
    const fresh = { ...prospect(randomBrMobile(), 2), lat: north(at2, 2).lat, lng: north(at2, 2).lng };
    phones.push(fresh.phoneE164);
    await api.internal('POST', '/internal/prospective-providers/ingest', [fresh]);
    await Api.eventually('an SMS after the test opt-out', async () => invites(next.id).length === 1);
  });

  expect([...new Set(sent.map((m) => m.to))], 'Twilio only ever saw the test phone').toEqual([TEST_PHONE]);
});
