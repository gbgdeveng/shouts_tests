import { expect, test } from '@playwright/test';
import { Api, remotePoint } from './api';

// SH-WEBFIX3: every dispute sends one email to the operator, with ids and the reason only.
test('a dispute tells the operator by email, without names, contacts or the description', async ({ request }) => {
  const api = new Api(request);
  const at = remotePoint();
  const [customer, provider] = [await api.newUser('Reclama'), await api.newUser('Reclamado')];
  await api.makeProvider(provider, at);
  const shout = await api.createShout(customer, at);
  const order = await api.orderFor(customer, provider, shout.id);
  const dispute = await api.call('POST', `/task-orders/${order.id}/dispute`, {
    token: customer.token, body: { reason: 'Other', description: 'Ligue para 11 98888-7777' }, expect: [200, 201],
  });
  const mails = await Api.eventually('the dispute email', async () => {
    const found = (await api.outbox('disputes@local.gritaria.test')).filter((m) => m.body.includes(order.id));
    return found.length ? found : undefined;
  });
  expect(mails).toHaveLength(1);
  for (const id of [dispute.id, shout.id, customer.userId, 'Other']) expect(mails[0].body).toContain(id);
  expect(mails[0].body).not.toMatch(new RegExp(`98888|${customer.name}|${provider.name}|${customer.email}|${provider.email}|${shout.title}`));
});
