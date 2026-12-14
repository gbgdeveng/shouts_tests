import { expect, test } from '@playwright/test';
import { Api, remotePoint, TestUser } from './api';

/**
 * SH-E2EPLUS 1 + 2: chat between customer and provider, and the SH-NOTIFY rows and emails for the order
 * lifecycle, in both locales (customer en-US, provider pt-BR). Email for these types is opt-in, so both users
 * turn the EMAIL channel on first. Disputes have rows but no email template.
 */
test.describe.configure({ mode: 'serial' });

let api: Api;
let c: TestUser;
let p: TestUser;
let shout: { id: string; title: string };

const subjectsTo = async (email: string) => (await api.outbox(email)).filter((m) => m.channel === 'email').map((m) => m.subject);

test.beforeAll(async ({ playwright }) => {
  // A context of our own: the built-in `request` fixture can't outlive beforeAll.
  api = new Api(await playwright.request.newContext());
  const at = remotePoint();
  c = await api.newUser('Customer', { locale: 'en-US' });
  p = await api.newUser('Provider', { locale: 'pt-BR' });
  await api.makeProvider(p, at);
  for (const u of [c, p]) {
    await api.call('PUT', '/notifications/preferences', { token: u.token, body: [{ channel: 'EMAIL', enabled: true }] });
  }
  shout = await api.createShout(c, at);
  await Api.eventually('the shout is recommended to the provider', async () => {
    const list: any[] = await api.call('GET', '/shouts/recommended/mine', { token: p.token });
    return list.some((x) => (x.shoutId ?? x.id ?? x.shout?.id) === shout.id);
  });
});

test('chat: messages both ways, unread counts, NEW_MESSAGE rows with relatedChatId', async () => {
  const chat = await api.call('POST', '/chats', { token: c.token, body: { shoutId: shout.id, participantId: p.userId } });
  const chatId: string = chat.id;

  const sent = await api.call('POST', `/chats/${chatId}/messages`, { token: c.token, body: { body: 'Olá, pode vir amanhã?' } });

  // Delivered to the provider within the web's 5 s polling interval.
  const t0 = Date.now();
  await Api.eventually('the provider sees the message', async () => {
    const msgs: any[] = await api.call('GET', `/chats/${chatId}/messages`, { token: p.token });
    return msgs.some((m) => m.id === sent.id);
  }, 5_000);
  test.info().annotations.push({ type: 'chat delivery ms', description: String(Date.now() - t0) });

  const unread = async (u: TestUser) => {
    const threads: any[] = await api.call('GET', '/chats', { token: u.token });
    return threads.find((t) => t.id === chatId)?.unreadCount;
  };
  expect(await unread(p)).toBeGreaterThanOrEqual(1);
  await api.call('PATCH', `/chats/${chatId}/read`, { token: p.token, body: { lastMessageId: sent.id } });
  expect(await unread(p)).toBe(0);

  const reply = await api.call('POST', `/chats/${chatId}/messages`, { token: p.token, body: { body: 'Posso sim, às 9h.' } });
  await Api.eventually('the customer sees the reply', async () => {
    const msgs: any[] = await api.call('GET', `/chats/${chatId}/messages`, { token: c.token });
    return msgs.some((m) => m.id === reply.id);
  }, 5_000);
  expect(await unread(c)).toBeGreaterThanOrEqual(1);

  for (const u of [p, c]) {
    const n = await api.notification(u, 'NEW_MESSAGE', (x) => x.relatedChatId === chatId);
    expect(n.relatedChatId).toBe(chatId);
  }
});

test('order lifecycle: interest, completion, cancel, dispute rows + localized emails', async () => {
  // PROVIDER_INTERESTED -> customer (en)
  await api.call('POST', `/shouts/${shout.id}/interest`, { token: p.token });
  await api.notification(c, 'PROVIDER_INTERESTED', (n) => n.relatedShoutId === shout.id);
  await Api.eventually('interest email (en)', async () =>
    (await subjectsTo(c.email)).includes('A professional is interested in your request – Gritaria'));

  // Order A: completion requested -> customer (en), completed -> provider (pt-BR)
  const a = await api.orderFor(c, p, shout.id);
  await api.call('PUT', `/task-orders/${a.id}/request-completion`, { token: p.token });
  await api.notification(c, 'COMPLETION_REQUESTED', (n) => n.relatedTaskOrderId === a.id);
  await Api.eventually('completion-requested email (en)', async () =>
    (await subjectsTo(c.email)).includes('Confirm the job is complete – Gritaria'));
  await api.call('PUT', `/task-orders/${a.id}/confirm-completion`, { token: c.token });
  await api.notification(p, 'ORDER_COMPLETED', (n) => n.relatedTaskOrderId === a.id);
  await Api.eventually('order-completed email (pt-BR)', async () =>
    (await subjectsTo(p.email)).includes('Serviço concluído – Gritaria'));

  // Order B: dispute -> provider, resolve -> customer, then cancel by provider -> customer (en)
  const shoutB = await api.createShout(c, remotePoint());
  const b = await api.orderFor(c, p, shoutB.id);
  await api.call('POST', `/task-orders/${b.id}/dispute`, { token: c.token, body: { reason: 'NO_SHOW', description: 'Não apareceu.' }, expect: [201] });
  await api.notification(p, 'ORDER_DISPUTED', (n) => n.relatedTaskOrderId === b.id);
  await api.call('PUT', `/task-orders/${b.id}/dispute/resolve`, { token: p.token });
  await api.notification(c, 'ORDER_DISPUTE_RESOLVED', (n) => n.relatedTaskOrderId === b.id);
  await api.call('PUT', `/task-orders/${b.id}/cancel`, { token: p.token, body: { reason: 'OTHER' } });
  await api.notification(c, 'ORDER_CANCELLED', (n) => n.relatedTaskOrderId === b.id);
  await Api.eventually('order-cancelled email (en)', async () =>
    (await subjectsTo(c.email)).includes('Job cancelled – Gritaria'));

  // Locale isolation: the en-US customer got no pt-BR copy and vice versa.
  expect((await subjectsTo(c.email)).filter((s) => /Serviço|profissional tem interesse/.test(s))).toEqual([]);
  expect((await subjectsTo(p.email)).filter((s) => /Job (completed|cancelled)/.test(s))).toEqual([]);
});
