import { expect, test } from '@playwright/test';
import { Api, PASSWORD, randomBrMobile, randomCnpj, randomCpf, remotePoint, uniq } from './api';

// SH-WEBFIX3: a provider needs a checked CPF or CNPJ to be found, to quote and to show interest.
const DOCUMENT = { status: 409, body: { error: 'ProviderDocumentRequired' } };

for (const document of ['CPF', 'CNPJ'] as const) {
  test(`a customer who becomes a provider is found and can quote only after a ${document} check`, async ({ request }) => {
    const api = new Api(request);
    const at = remotePoint();
    const [customer, provider] = [await api.newUser('Cliente'), await api.newUser('Novato')];
    await api.makeProvider(provider, at, { unchecked: true });
    const shout = await api.createShout(customer, at);
    const found = async () => {
      const box = `swLat=${at.lat - 0.05}&swLng=${at.lng - 0.05}&neLat=${at.lat + 0.05}&neLng=${at.lng + 0.05}`;
      const lists: any[][] = [
        await api.call('GET', `/public/search/providers?query=${encodeURIComponent(provider.name)}`),
        await api.call('GET', `/public/search/providers/viewport?${box}`),
        await api.call('GET', `/public/providers/highlighted?lat=${at.lat}&lng=${at.lng}&limit=20`),
      ];
      return lists.map((list) => list.some((p) => (p.userId ?? p.id) === provider.userId));
    };
    const quote = () => api.send('POST', `/shouts/${shout.id}/quotes`, { token: provider.token, body: { price: 80 } });
    const interest = () => api.send('POST', `/shouts/${shout.id}/interest`, { token: provider.token });

    expect(await found(), 'search, map, highlighted').toEqual([false, false, false]);
    expect(await quote()).toMatchObject(DOCUMENT);
    expect(await interest()).toMatchObject(DOCUMENT);
    await api.call('GET', '/users/me/provider-profile', { token: provider.token });

    if (document === 'CPF') expect((await api.verifyCpf(provider, randomCpf())).status).toBe(200);
    else await api.call('POST', '/users/me/verify-cnpj', { token: provider.token, body: { cnpj: randomCnpj() } });

    expect(await found(), 'search, map, highlighted').toEqual([true, true, true]);
    expect((await interest()).status).toBe(200);
    expect((await quote()).status).toBe(201);
  });
}

test('a CNPJ given at sign-up: a new provider can quote right away, a customer who only typed one cannot', async ({ request }) => {
  const api = new Api(request);
  const at = remotePoint();
  const shout = await api.createShout(await api.newUser('Cliente'), at);
  for (const [goal, checked] of [['PROVIDER', true], ['CUSTOMER', false]] as const) {
    await test.step(goal, async () => {
      const id = uniq();
      const email = `cnpj.${id}@e2e.gritaria.test`;
      const created = await api.send('POST', '/public/users', {
        body: { name: `Empresa ${id.slice(-5)}`, email, phone: randomBrMobile(), password: PASSWORD, goal, cnpj: randomCnpj() },
      });
      expect(created).toMatchObject({ status: 201, body: { cnpjVerified: checked, cpfVerified: false } });
      const session = await api.login(email);
      await api.makeProvider(session, at, { unchecked: true });
      const quote = await api.send('POST', `/shouts/${shout.id}/quotes`, { token: session.token, body: { price: 80 } });
      if (checked) expect(quote.status).toBe(201);
      else expect(quote).toMatchObject(DOCUMENT);
    });
  }
});
