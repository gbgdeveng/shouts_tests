import { expect, test } from '@playwright/test';
import { Api, LatLng, north, placeId, randomBrMobile, remotePoint } from './api';

/**
 * SH-AITAGGING: scraped businesses are tagged by the real Claude provider against the backend's fake Messages API
 * (shouts_manager io.local.LocalFakeClaude). Three different businesses bring the same trade the catalog lacks; a
 * second AI check lets it go live with nobody involved, and a customer's request in Portuguese reaches them. While
 * the AI is down a prospect waits with nothing lost and is tagged once it is back. A tag can be retired.
 */

/** Letters only, so each run has its own trade ("toque abcdefgh"). */
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(98 + Math.floor(Math.random() * 20))).join('');

test.describe('AI tagging of scraped businesses', () => {
  const trade = `zz${letters(8)}`;
  const english = `${trade} tuning`;
  const portuguese = `Afinação de ${trade}`;
  let api: Api;

  const fake = (body: unknown) => api.internal('POST', '/local/fake/claude/control', body);
  const ingest = async (at: LatLng, name: string, phone: string, km = 2) => {
    const p = north(at, km);
    const r = await api.internal('POST', '/internal/prospective-providers/ingest', [{
      googlePlaceId: placeId(), businessName: name, phoneE164: phone, googleTypes: ['point_of_interest'],
      website: 'https://www.segredo.example/contato', lat: p.lat, lng: p.lng, addressLabel: 'Rua Secreta, 99',
    }]);
    expect(r.body.ingested).toBe(1);
  };
  const newTag = async () => {
    const r = await api.internal<any[]>('GET', '/internal/prospective/new-tags?limit=500');
    expect(r.status).toBe(200);
    return r.body.find((t) => t.name === english);
  };
  const smsAbout = async (phone: string, shoutId: string) =>
    (await api.outbox(phone)).find((m) => m.channel === 'sms' && m.body.includes(`/p/shouts/${shoutId}?i=`));

  test.beforeEach(({ request }) => { api = new Api(request); });
  test.afterEach(async () => { await fake({ down: false }); });

  test('a new trade goes live by itself, reaches customers, and can be retired', async () => {
    const at = remotePoint();
    const phones = [randomBrMobile(), randomBrMobile(), randomBrMobile()];
    await fake({ rules: [{
      contains: `|Oficina ${trade}`,
      newTag: { name: english, ptName: portuguese, group: 'events', parent: 'photography',
        customerWords: [portuguese, `conserto ${trade}`], confidence: 0.92 },
    }] });

    await test.step('two businesses are not enough: proposed, not matched', async () => {
      await ingest(at, `Oficina ${trade} Um`, phones[0]);
      await ingest(at, `Oficina ${trade} Dois`, phones[1]);
      const idea = await Api.eventually('the idea with two businesses', async () => {
        const t = await newTag();
        return t?.businesses === 2 ? t : undefined;
      });
      expect(idea.status).toBe('OPEN');
    });

    const tag = await test.step('the third one makes it a tag, with the reason on record', async () => {
      await ingest(at, `Oficina ${trade} Tres`, phones[2]);
      const t = await Api.eventually('the tag to go live', async () => {
        const x = await newTag();
        return x?.status === 'LIVE' ? x : undefined;
      });
      expect(t.parent).toBe('Photography');
      expect(t.audit.at(-1)).toMatchObject({ action: 'LIVE', distinctBusinesses: 3, by: 'claude' });
      return t;
    });

    await test.step('the AI never saw a phone, an address or a full URL', async () => {
      const { body } = await api.internal('GET', '/local/fake/claude/control');
      const mine = (body.userMessages as string[]).filter((m) => m.includes(trade));
      // Businesses share a message when they are claimed together, so count names, not messages.
      for (const n of ['Um', 'Dois', 'Tres']) expect(mine.some((m) => m.includes(`|Oficina ${trade} ${n}`))).toBe(true);
      expect(mine.filter((m) => m.includes('proposedTag')).length).toBeGreaterThanOrEqual(1);
      for (const m of mine) {
        for (const secret of [...phones, 'Secreta', '/contato', String(at.lat)]) expect(m).not.toContain(secret);
      }
    });

    const customer = await api.newUser('Customer');
    await test.step('a request in Portuguese gets the new tag and reaches the businesses', async () => {
      const title = `Preciso de ${portuguese}`;
      const enriched = await api.call('POST', '/shouts/enrich', { token: customer.token, body: { title, description: 'Para sábado.', locale: 'pt-BR' } });
      const suggested = [...enriched.suggestedTags.selected, ...enriched.suggestedTags.optional];
      expect(suggested.map((t: any) => t.id), JSON.stringify(suggested)).toContain(tag.tagId);
      const shout = await api.call('POST', '/shouts', { token: customer.token, expect: [201], body: {
        title, description: 'Para sábado.', tagIds: [tag.tagId], locationLat: at.lat, locationLng: at.lng, locationLabel: 'E2E', budgetMin: 100, budgetMax: 300,
      } });
      for (const phone of phones) await Api.eventually(`the outreach SMS to ${phone}`, () => smsAbout(phone, shout.id));
    });

    await test.step('signing up for the category does not hand the new tag out', async () => {
      const p = await api.newUser('Provider');
      await api.makeProvider(p, at);
      const profile = JSON.stringify(await api.call('GET', '/users/me/provider-profile', { token: p.token }));
      expect(profile).not.toContain(tag.tagId);
    });

    await test.step('retired: gone from the catalog, and an id a client still holds can be posted', async () => {
      expect((await api.internal('POST', '/internal/prospective/new-tags/retire', { tagId: tag.tagId })).status, 'a reason is required').toBe(400);
      const r = await api.internal('POST', '/internal/prospective/new-tags/retire', { tagId: tag.tagId, reason: 'e2e' });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body).toMatchObject({ prospects: 3, shouts: 1 });
      const proposal = await api.call('POST', '/tags/propose', { token: customer.token, body: { text: portuguese, locale: 'pt-BR' } });
      expect(JSON.stringify(proposal)).not.toContain(tag.tagId);
      await api.call('POST', '/shouts', { token: customer.token, expect: [201], body: {
        title: 'Rascunho antigo', description: 'x', tagIds: [tag.tagId], locationLat: at.lat, locationLng: at.lng, locationLabel: 'E2E', budgetMin: 100, budgetMax: 300,
      } });
      expect((await newTag()).status).toBe('RETIRED');
    });
  });

  test('AI down: the prospect waits, and is tagged and matched once it is back', async () => {
    const at = remotePoint();
    const phone = randomBrMobile();
    const customer = await api.newUser('Customer');
    const shout = await api.createShout(customer, at);
    const aiTagging = async () => (await api.internal('GET', '/internal/prospective/stats?days=1')).body.aiTagging;

    await fake({ down: true });
    await ingest(at, `Encanador ${trade}`, phone);
    const waiting = await Api.eventually('the prospect to be waiting for the AI', async () => {
      const s = await aiTagging();
      return s.waitingByReason.PROVIDER_ERROR || s.waitingByReason.CIRCUIT_OPEN ? s : undefined;
    });
    expect(waiting.mode).toBe('AI');
    await new Promise((r) => setTimeout(r, 5_000));
    expect(await smsAbout(phone, shout.id), 'nothing is sent to an untagged prospect').toBeUndefined();

    await fake({ down: false });
    await Api.eventually('the outreach SMS after recovery', () => smsAbout(phone, shout.id), 30_000);
  });
});
