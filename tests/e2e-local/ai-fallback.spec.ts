import { expect, test } from '@playwright/test';
import { API_URL, Api } from './api';

/**
 * SH-E2EPLUS 6 (SH-AI): the local profile's primary AI provider (ai-service) points at a fake that is down (503).
 * Tag proposal and shout enrichment still yield catalog tags through the keyword fallback, and the health output
 * shows the non-AI path was taken.
 */
test('AI fallback: provider down -> keyword tags', async ({ request }) => {
  const api = new Api(request);
  const aiHealth = async () => {
    const res = await request.get(`${API_URL}/q/health/live`);
    const body = await res.json();
    return (body.checks as any[]).find((c) => c.name === 'ai')?.data ?? {};
  };
  const nonAi = (d: any) => Number(d['tags.non_ai'] ?? 0);
  const before = nonAi(await aiHealth());

  const u = await api.newUser('Customer');
  const text = `Preciso de plumbing urgente ${Date.now()}`; // unique text: no cached answer
  const proposal = await api.call('POST', '/tags/propose', { token: u.token, body: { text, locale: 'pt-BR' } });
  const names = [...proposal.highConfidence, ...proposal.extra].map((t: any) => `${t.name} ${t.normalizedName ?? ''}`.toLowerCase());
  expect(names.some((n) => n.includes('plumb') || n.includes('encan')), JSON.stringify(proposal)).toBe(true);

  const enriched = await api.call('POST', '/shouts/enrich', {
    token: u.token, body: { title: `Pia vazando ${Date.now()}`, description: 'Preciso de plumbing na cozinha.', locale: 'pt-BR' },
  });
  expect([...enriched.suggestedTags.selected, ...enriched.suggestedTags.optional].length).toBeGreaterThan(0);

  const after = await aiHealth();
  expect(nonAi(after), JSON.stringify(after)).toBeGreaterThan(before);
  expect(Object.keys(after).some((k) => k.startsWith('ai-service')), 'the ai-service provider was tried').toBe(true);
});
