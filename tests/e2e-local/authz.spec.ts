import { expect, test } from '@playwright/test';
import { Api, remotePoint } from './api';

/** SH-E2EPLUS 7: negative and authorization checks. */
test('authorization: anonymous 401, no cross-user edits (IDOR), no accepting your own quote', async ({ request }) => {
  const api = new Api(request);

  await test.step('anonymous calls are 401', async () => {
    for (const [method, path] of [['GET', '/users/me'], ['GET', '/notifications'], ['POST', '/shouts'], ['GET', '/chats'], ['GET', '/task-orders']]) {
      expect(await api.status(method, path, { body: method === 'POST' ? {} : undefined }), `${method} ${path}`).toBe(401);
    }
  });

  const at = remotePoint();
  const c = await api.newUser('Customer');
  const p = await api.newUser('Provider');
  const other = await api.newUser('Other');
  await api.makeProvider(p, at);

  await test.step('a user cannot edit another user\'s account', async () => {
    await api.call('PUT', '/users', { token: other.token, body: { id: c.userId, userId: c.userId, name: 'Hacked Name' }, expect: [200, 204, 400] });
    const victim = await api.call('GET', '/users/me', { token: c.token });
    expect(victim.name).toBe(c.name);
    for (const kind of ['avatar', 'banner']) {
      expect(await api.status('GET', `/users/${c.userId}/${kind}/upload-url?filename=a.jpg&contentType=image/jpeg`, { token: other.token }))
        .toBe(403);
    }
  });

  const shout = await api.createShout(c, at);
  await api.call('POST', `/shouts/${shout.id}/invite`, { token: c.token, body: { providerId: p.userId }, expect: [204] });
  const quote = await api.call('POST', `/shouts/${shout.id}/quotes`, { token: p.token, body: { price: 150, message: 'Oi' }, expect: [201] });

  await test.step('a provider cannot accept their own quote', async () => {
    const initial = (await api.call('GET', `/quotes/${quote.id}`, { token: c.token })).status;
    expect([400, 403, 404]).toContain(await api.status('PUT', `/quotes/${quote.id}/accept`, { token: p.token }));
    expect([400, 403, 404]).toContain(await api.status('PUT', `/quotes/${quote.id}/accept`, { token: other.token }));
    const q = await api.call('GET', `/quotes/${quote.id}`, { token: c.token });
    expect(q.status).toBe(initial);
    expect(q.status).not.toBe('ACCEPTED');
  });

  await test.step('outsiders cannot read the chat or touch the order', async () => {
    const chat = await api.call('POST', '/chats', { token: c.token, body: { shoutId: shout.id, participantId: p.userId } });
    expect(await api.status('GET', `/chats/${chat.id}/messages`, { token: other.token })).toBe(403);
    await api.call('PUT', `/quotes/${quote.id}/accept`, { token: c.token });
    const order = await Api.eventually('the task order', async () =>
      ((await api.call('GET', '/task-orders', { token: c.token })) as any[]).find((o) => o.shoutId === shout.id));
    expect([400, 403, 404]).toContain(await api.status('PUT', `/task-orders/${order.id}/cancel`, { token: other.token, body: {} }));
    expect([400, 403, 404]).toContain(await api.status('POST', `/task-orders/${order.id}/dispute`, { token: other.token, body: { reason: 'X' } }));
    const still = await api.call('GET', `/task-orders/${order.id}`, { token: c.token });
    expect(still.status).not.toBe('CANCELLED');
  });
});
