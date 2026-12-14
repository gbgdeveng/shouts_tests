import { test, expect } from '@playwright/test';
import { Api } from './api';

/**
 * SH-PUBFIX smoke: the anonymous public reads the web/mobile landing pages call. Both fixed routes
 * failed in prod: /public/categories/popular 404'd (JAX-RS root-path shadowing by CategoryApi) and
 * /public/providers/highlighted 500'd (H2-only `CAST(.. AS DOUBLE)` on Postgres).
 *
 * Runs against the local stack by default. To smoke another environment: API_URL=<base> and, when its
 * gateway needs one, SHOUTS_APP_KEY=<public app key> (sent as `x-api-key`, as the web client does; never commit it), e.g.
 *   API_URL=https://api.gritaria.com.br/sh SHOUTS_APP_KEY=... npx playwright test -c playwright.local.config.ts public-endpoints
 */
const headers: Record<string, string> = process.env.SHOUTS_APP_KEY ? { 'x-api-key': process.env.SHOUTS_APP_KEY } : {};

test.describe('public endpoints', () => {
  test('GET /public/categories/popular is routed (not shadowed) and returns a list', async ({ request }) => {
    const api = new Api(request);
    const list = await api.call<any[]>('GET', '/public/categories/popular?limit=6', { headers, expect: [200] });
    expect(Array.isArray(list)).toBe(true);
    expect(list.length).toBeLessThanOrEqual(6);
    for (const c of list) {
      expect(typeof c.name).toBe('string');
      expect(typeof c.shoutCount).toBe('number');
    }
  });

  for (const query of ['', '&lat=-23.55&lng=-46.63']) {
    test(`GET /public/providers/highlighted${query ? ' near a point' : ''} ranks on Postgres`, async ({ request }) => {
      const api = new Api(request);
      const list = await api.call<any[]>('GET', `/public/providers/highlighted?limit=8${query}`, { headers, expect: [200] });
      expect(Array.isArray(list)).toBe(true);
      expect(list.length).toBeLessThanOrEqual(8);
      for (const p of list) {
        expect(typeof p.userId).toBe('string');
        expect(typeof p.rating).toBe('number');
        expect(typeof p.reviewCount).toBe('number');
      }
      if (!process.env.SHOUTS_APP_KEY) {
        // The local seed has a provider with a service area around central São Paulo.
        expect(list.length, 'local seed provider is highlighted').toBeGreaterThan(0);
      }
    });
  }

  test('other anonymous public reads answer 200', async ({ request }) => {
    const api = new Api(request);
    for (const path of [
      '/public/categories/plumbing/schema',
      '/public/tags?locale=pt-BR',
      '/public/stats?lat=-23.55&lng=-46.63&radiusKm=10',
      '/public/stats/categories',
      '/public/provider-stats',
      '/public/landing/jobs',
      '/public/reviews/featured',
      '/public/search/providers/viewport?swLat=-24&swLng=-47&neLat=-23&neLng=-46',
      '/public/search/shouts/viewport?swLat=-24&swLng=-47&neLat=-23&neLng=-46',
    ]) {
      await api.call('GET', path, { headers, expect: [200] });
    }
  });
});
