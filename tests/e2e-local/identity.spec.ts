import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { Api, PASSWORD, randomBrMobile, randomCnpj, randomCpf, REGISTRY_PERSON, remotePoint, Session, TestUser, uniq } from './api';

/**
 * SH-IDVERIFY through the API: a CPF is verified only with the right full legal name and birth date, the limits hold,
 * sign-up can't go around the check, and people see each other's details only while they have an order.
 * The registry is the local fake (REGISTRY_PERSON for every CPF, scripted per CPF); all CPFs are generated.
 * The pages are in identity-web.spec, the sign-up share in identity-signup-share.spec.
 */

const MISMATCH = { status: 422, body: { error: 'CpfMismatch' } };
const TOO_MANY = { status: 429, body: { error: 'TooManyAttempts' } };
const UNAVAILABLE = { status: 503, body: { error: 'CpfServiceError' } };
const WRONG_NAME = { ...REGISTRY_PERSON, legalName: 'Maria Aparecida Pereira' };
const WRONG_DATE = { ...REGISTRY_PERSON, birthDate: '1990-01-02' };

const me = (api: Api, s: Session) => api.call('GET', '/users/me', { token: s.token });

/** A provider sign-up body as the new clients send it. */
function providerSignup(cpf: string, extra: object = {}) {
  const id = uniq();
  return {
    name: `Prestadora ${id.slice(-4)}`, email: `prestadora.${id}@local.gritaria.test`, phone: randomBrMobile().slice(3),
    password: PASSWORD, locale: 'pt-BR', goal: 'PROVIDER', cpf, cpfLegalName: REGISTRY_PERSON.legalName, birthDate: REGISTRY_PERSON.birthDate, ...extra,
  };
}

const signUp = (api: Api, body: object) => api.send('POST', '/public/users', { body });

/** No account: nobody can sign in, and the same email and phone can still sign up. */
async function expectNoAccount(api: Api, signup: { name: string; email: string; phone: string }): Promise<void> {
  expect(await api.status('POST', '/public/users/auth/login', { body: { email: signup.email, password: PASSWORD } })).toBe(401);
  await api.register({ name: signup.name, email: signup.email, phone: signup.phone });
}

test.describe('CPF check', () => {
  test('success: the mark is set, the registry name is masked and the own name stays', async ({ request }) => {
    const api = new Api(request);
    const user = await api.newUser('Confere');
    const cpf = randomCpf();
    expect(await me(api, user)).toMatchObject({ cpfVerified: false, cnpjVerified: false });

    // Case, accents, spaces and particles don't matter (REQ-3).
    const ok = await api.verifyCpf(user, cpf, { ...REGISTRY_PERSON, legalName: '  maria  APARECÍDA souza ' });
    expect(ok.status).toBe(200);
    for (const own of [ok.body, await me(api, user)]) {
      expect(own).toMatchObject({ cpfVerified: true, cnpjVerified: false, cpfName: 'Maria A*** S***', name: user.name, effectiveName: user.name });
      expect(own.cpfVerifiedAt).toBeGreaterThan(0);
      expect(own.cpfDateOfBirth ?? null).toBeNull();
      expect(own.cpfGender ?? null).toBeNull();
      expect(JSON.stringify(own)).not.toMatch(/aparec|1990-01-01/i);
    }
    // Already verified wins over everything else, also over an old app's body.
    expect(await api.verifyCpf(user, randomCpf())).toMatchObject({ status: 409, body: { error: 'AlreadyVerified' } });
    expect(await api.verifyCpf(user, cpf, {})).toMatchObject({ status: 409, body: { error: 'AlreadyVerified' } });
    expect(await api.registryCalls(cpf)).toBe(1);
  });

  test('a mismatch says the same whatever is wrong, and the fifth failed try blocks for the day', async ({ request }) => {
    const api = new Api(request);
    const user = await api.newUser('Erra');
    const cpf = randomCpf();
    const unknown = randomCpf();
    await api.registry(unknown, 'NOT_FOUND');

    const answers = [
      await api.verifyCpf(user, cpf, WRONG_NAME),
      await api.verifyCpf(user, cpf, WRONG_DATE),
      await api.verifyCpf(user, unknown),
      await api.verifyCpf(user, cpf, { ...REGISTRY_PERSON, legalName: 'Maria A. de Souza' }),
      await api.verifyCpf(user, cpf, { legalName: 'Aparecida Maria de Souza', birthDate: '1991-01-01' }),
    ];
    expect(answers[0]).toMatchObject(MISMATCH);
    for (const answer of answers) expect(answer, 'same answer for name, date and unknown CPF').toEqual(answers[0]);
    expect(JSON.stringify(answers[0])).not.toMatch(/maria|souza|1990|\d{11}/i);

    // Now everything is right, but the tries are used up, for any CPF. The registry isn't asked again.
    const before = await api.registryCalls(cpf);
    const other = randomCpf();
    expect(await api.verifyCpf(user, cpf)).toMatchObject(TOO_MANY);
    expect(await api.verifyCpf(user, other)).toMatchObject(TOO_MANY);
    expect(await api.registryCalls(cpf)).toBe(before);
    expect(await api.registryCalls(other)).toBe(0);
    expect((await me(api, user)).cpfVerified).toBe(false);

    // The block is this account's: the CPF's owner isn't locked out by five tries.
    expect((await api.verifyCpf(await api.newUser('Dona'), cpf)).status).toBe(200);
  });

  test('ten failed tries block a CPF over accounts and sign-ups, also after an account is deleted', async ({ request }) => {
    const api = new Api(request);
    const cpf = randomCpf();
    const [first, second] = [await api.newUser('Tenta'), await api.newUser('Insiste')];
    for (let i = 0; i < 4; i++) expect(await api.verifyCpf(first, cpf, WRONG_DATE)).toMatchObject(MISMATCH);
    for (let i = 0; i < 4; i++) expect(await api.verifyCpf(second, cpf, WRONG_NAME)).toMatchObject(MISMATCH);
    for (let i = 0; i < 2; i++) expect(await signUp(api, providerSignup(cpf, { birthDate: WRONG_DATE.birthDate }))).toMatchObject(MISMATCH);
    await api.call('POST', '/users/me/delete', { token: first.token, body: { password: PASSWORD }, expect: [204] });

    expect(await api.verifyCpf(await api.newUser('Terceira'), cpf)).toMatchObject(TOO_MANY);
    const signup = providerSignup(cpf);
    expect(await signUp(api, signup)).toMatchObject(TOO_MANY);
    await expectNoAccount(api, signup);
    expect(await api.registryCalls(cpf)).toBe(10);
  });

  test('a registry that is down or has an incomplete record uses no try', async ({ request }) => {
    const api = new Api(request);
    const user = await api.newUser('Espera');
    const cpf = randomCpf();
    // Two rounds of five: more than the five tries a mismatch would have.
    const bodies: unknown[] = [];
    for (let round = 0; round < 2; round++) {
      for (const mode of ['DOWN', 'KEY_REFUSED', 'NO_CREDITS', 'NO_NAME', 'NO_BIRTH_DATE'] as const) {
        await api.registry(cpf, mode);
        const answer = await api.verifyCpf(user, cpf);
        expect(answer, mode).toMatchObject(UNAVAILABLE);
        bodies.push(answer.body);
      }
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size, 'the reason stays in the log').toBe(1);
    expect((await me(api, user)).cpfVerified).toBe(false);
    await api.registry(cpf, 'OK');
    expect((await api.verifyCpf(user, cpf)).status).toBe(200);
  });

  test('an old app without name and date is told to update; invalid input costs nothing', async ({ request }) => {
    const api = new Api(request);
    const user = await api.newUser('Antiga');
    const cpf = randomCpf();
    const update = { status: 422, body: { error: 'AppUpdateRequired' } };
    for (let i = 0; i < 3; i++) {
      expect(await api.verifyCpf(user, cpf, {})).toMatchObject(update);
      expect(await api.verifyCpf(user, cpf, { legalName: REGISTRY_PERSON.legalName })).toMatchObject(update);
      expect(await api.verifyCpf(user, cpf, { ...REGISTRY_PERSON, legalName: '  ' })).toMatchObject(update);
    }
    expect(await api.verifyCpf(user, '12345678900', {}), 'update comes before the check digits').toMatchObject(update);
    expect(await api.verifyCpf(user, '12345678900')).toMatchObject({ status: 422, body: { error: 'InvalidCpf' } });
    for (const birthDate of ['01/01/1990', '1990-02-30', `${new Date().getFullYear() + 1}-01-01`]) {
      expect(await api.verifyCpf(user, cpf, { ...REGISTRY_PERSON, birthDate }), birthDate).toMatchObject({ status: 422, body: { error: 'InvalidBirthDate' } });
    }
    expect(await api.registryCalls(cpf)).toBe(0);
    expect((await api.verifyCpf(user, cpf)).status, 'no try was used').toBe(200);
  });

  test('a CPF verifies one account; only a full match learns that it is taken', async ({ request }) => {
    const api = new Api(request);
    const cpf = randomCpf();
    const [owner, second] = [await api.newUser('Primeira'), await api.newUser('Segunda')];
    expect((await api.verifyCpf(owner, cpf)).status).toBe(200);

    expect(await api.verifyCpf(second, cpf, WRONG_DATE)).toMatchObject(MISMATCH);
    expect(await api.verifyCpf(second, cpf)).toMatchObject({ status: 409, body: { error: 'CpfUnavailable' } });
    expect((await me(api, second)).cpfVerified).toBe(false);

    await api.call('POST', '/users/me/delete', { token: owner.token, body: { password: PASSWORD }, expect: [204] });
    expect((await api.verifyCpf(second, cpf)).status, 'free again once the account is deleted').toBe(200);
  });
});

test.describe('sign-up', () => {
  test('a provider signs up with CPF, name and birth date and is verified', async ({ request }) => {
    const api = new Api(request);
    const signup = providerSignup(randomCpf());
    const created = await signUp(api, signup);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ name: signup.name, isProvider: true, cpfVerified: true, cpfName: 'Maria A*** S***' });
    const session = await api.login(signup.email);
    expect(await me(api, session)).toMatchObject({ isProvider: true, cpfVerified: true });
  });

  test('every refused provider sign-up leaves no account', async ({ request }) => {
    const api = new Api(request);
    const refused = async (signup: ReturnType<typeof providerSignup>, answer: { status: number; body: object }, why: string) => {
      expect(await signUp(api, signup), why).toMatchObject(answer);
      await expectNoAccount(api, signup);
    };
    const cpf = randomCpf();
    await refused(providerSignup(cpf, { cpfLegalName: WRONG_NAME.legalName }), MISMATCH, 'wrong name');
    await refused(providerSignup(cpf, { birthDate: WRONG_DATE.birthDate }), MISMATCH, 'wrong date');
    const untouched = randomCpf();
    const old = providerSignup(untouched, { cpfLegalName: undefined, birthDate: undefined });
    await refused(old, { status: 422, body: { error: 'AppUpdateRequired' } }, 'old app');
    expect(await api.registryCalls(untouched)).toBe(0);
    const down = randomCpf();
    await api.registry(down, 'DOWN');
    await refused(providerSignup(down), UNAVAILABLE, 'registry down');

    const taken = randomCpf();
    expect((await signUp(api, providerSignup(taken))).status).toBe(201);
    await refused(providerSignup(taken), { status: 409, body: { error: 'CpfUnavailable' } }, 'CPF on another account');
  });

  test('an email or phone that is taken is refused before the registry is asked', async ({ request }) => {
    const api = new Api(request);
    const existing = await api.newUser('Existente');
    const cpf = randomCpf();
    for (const taken of [{ email: existing.email }, { phone: existing.phone }]) {
      const answer = await signUp(api, providerSignup(cpf, taken));
      expect(answer.status).toBe(409);
      expect(JSON.stringify(answer.body)).not.toMatch(/Cpf/);
    }
    expect(await api.registryCalls(cpf)).toBe(0);
  });

  test('a customer needs no CPF, and one that an old app sends is neither checked nor kept', async ({ request }) => {
    const api = new Api(request);
    const plain = await api.newUser('Cliente');
    expect(await me(api, plain)).toMatchObject({ isProvider: false, cpfVerified: false });

    const cpf = randomCpf();
    const old = { ...providerSignup(cpf), goal: 'CUSTOMER', cpfLegalName: undefined, birthDate: undefined };
    const created = await signUp(api, old);
    expect(created.status).toBe(201);
    expect(created.body.cpf ?? null).toBeNull();
    expect(created.body.cpfVerified).toBe(false);
    expect(await api.registryCalls(cpf)).toBe(0);
  });
});

test('the public lookups tell nothing about a person', async ({ request }) => {
  const api = new Api(request);
  const cpf = randomCpf();
  expect(await api.send('GET', `/public/cpf-lookup/${cpf}`)).toEqual({ status: 200, body: { status: 'OK' } });
  const wrong = cpf.slice(0, 10) + ((Number(cpf[10]) + 1) % 10);
  expect(await api.send('GET', `/public/cpf-lookup/${wrong}`)).toEqual({ status: 400, body: { status: 'INVALID' } });
  expect(await api.registryCalls(cpf)).toBe(0);
  // A company is public data: the lookup keeps its shape.
  expect(await api.send('GET', `/public/cnpj-lookup/${randomCnpj()}`)).toMatchObject({ status: 200, body: { status: 'OK', situation: expect.any(String) } });
});

/** The identity answer before an order: what the public profile shows, all other fields empty. */
function expectPublicIdentity(identity: any, user: TestUser): void {
  const { name, cpfVerified, cnpjVerified, identityType, ...rest } = identity;
  expect({ name, cpfVerified, cnpjVerified, identityType }).toEqual({ name: user.name, cpfVerified: true, cnpjVerified: false, identityType: 'CPF' });
  for (const [field, value] of Object.entries(rest)) expect(value ?? null, `${field} before an order`).toBeNull();
}

test('a customer sees a provider\'s contact and legal name only while they have an order', async ({ request }) => {
  const api = new Api(request);
  const at = remotePoint();
  const [customer, provider, stranger] = [await api.newUser('Compra'), await api.newUser('Presta'), await api.newUser('Curioso')];
  const cpf = randomCpf();
  expect((await api.verifyCpf(provider, cpf)).status).toBe(200);
  await api.makeProvider(provider, at);
  const masked = `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
  const privateData = new RegExp(`${cpf}|${provider.email}|${provider.phone.slice(-9)}|Aparecida|1990-01-01`);

  // An invited provider quotes: no order yet.
  const shout = await api.createShout(customer, at);
  await api.call('POST', `/shouts/${shout.id}/invite`, { token: customer.token, body: { providerId: provider.userId }, expect: [204] });
  const quote = await api.call('POST', `/shouts/${shout.id}/quotes`, { token: provider.token, body: { price: 200, message: 'Posso ir amanhã.' }, expect: [201] });
  const identityPath = `/quotes/${quote.id}/provider-identity`;
  const before = await api.call('GET', identityPath, { token: customer.token });
  expectPublicIdentity(before, provider);
  expect(before).not.toHaveProperty('dateOfBirth');
  expect(await api.status('GET', identityPath, { token: stranger.token })).toBe(403);
  for (const path of [`/users/${provider.userId}`, `/public/users/${provider.userId}/profile`]) {
    expect(JSON.stringify(await api.call('GET', path, { token: customer.token })), path).not.toMatch(privateData);
  }

  // With an order both people see each other, the document masked and never the birth date.
  await api.call('PUT', `/quotes/${quote.id}/accept`, { token: customer.token });
  const order = await Api.eventually('the order', async () =>
    (await api.call<any[]>('GET', '/task-orders', { token: customer.token })).find((o) => o.shoutId === shout.id));
  const counterparty = `/task-orders/${order.id}/counterparty-identity`;
  for (const path of [identityPath, counterparty]) {
    const identity = await api.call('GET', path, { token: customer.token });
    expect(identity, path).toMatchObject({
      name: provider.name, cpfVerified: true, cnpjVerified: false, identityType: 'CPF', email: provider.email,
      legalName: REGISTRY_PERSON.legalName, document: masked,
    });
    expect(identity.phone.replace(/\D/g, '')).toContain(provider.phone);
    expect(JSON.stringify(identity)).not.toMatch(new RegExp(`${cpf}|1990-01-01`));
    expect(identity).not.toHaveProperty('dateOfBirth');
  }
  // The customer never had a document checked: contact, but no legal name and no document.
  const buyer = await api.call('GET', counterparty, { token: provider.token });
  expect(buyer).toMatchObject({ name: customer.name, identityType: 'UNVERIFIED', cpfVerified: false, cnpjVerified: false, email: customer.email });
  expect(buyer.phone.replace(/\D/g, '')).toContain(customer.phone);
  expect([buyer.legalName ?? null, buyer.document ?? null]).toEqual([null, null]);
  expect(await api.status('GET', counterparty, { token: stranger.token })).toBe(403);

  // After a cancel the details are gone again.
  await api.call('PUT', `/task-orders/${order.id}/cancel`, { token: customer.token, body: { reason: 'No longer needed' } });
  expectPublicIdentity(await api.call('GET', identityPath, { token: customer.token }), provider);
  for (const token of [customer.token, provider.token]) expect(await api.status('GET', counterparty, { token })).toBe(403);
});

/** A CPF "verified" by the release before this one: no endpoint makes that any more, so it's written to the local database. */
function verifiedByOldRule(userId: string, cpf: string): void {
  if (!/^[\w-]+$/.test(userId) || !/^\d{11}$/.test(cpf)) throw new Error('unexpected id or CPF');
  execFileSync('docker', ['exec', `shouts-local-pg-${process.env.SHOUTS_PG_PORT || '5432'}`, 'psql', '-v', 'ON_ERROR_STOP=1', '-U', 'root', '-d', 'shouts_manager', '-c',
    `UPDATE users SET cpf = '${cpf}', cpf_name = 'Outra Pessoa', cpf_verified_at = 1765000000000, cpf_rule = NULL WHERE id = '${userId}'`]);
}

/** A completed order with a 5-star review. Two of them rank a provider above what other specs leave behind, without another badge. */
async function reviewedOrder(api: Api, customer: TestUser, provider: TestUser, at: { lat: number; lng: number }): Promise<{ id: string }> {
  const shout = await api.createShout(customer, at);
  const order = await api.orderFor(customer, provider, shout.id);
  await api.call('PUT', `/task-orders/${order.id}/request-completion`, { token: provider.token });
  await api.call('PUT', `/task-orders/${order.id}/confirm-completion`, { token: customer.token });
  await api.call('POST', '/reviews', { token: customer.token, body: { shoutId: shout.id, revieweeId: provider.userId, rating: 5, comment: 'Ótimo.' }, expect: [201] });
  return order;
}

test('marks: verified only with a CPF under the new rule, the same everywhere', async ({ request }) => {
  const api = new Api(request);
  const at = remotePoint();
  const customer = await api.newUser('Marca');
  const oldCpf = randomCpf();
  const people: { what: string; cpf: boolean; cnpj: boolean; prepare: (u: TestUser) => Promise<void> }[] = [
    { what: 'email and phone only', cpf: false, cnpj: false, prepare: (u) => api.verifyPhone(u) },
    { what: 'CPF', cpf: true, cnpj: false, prepare: async (u) => { expect((await api.verifyCpf(u, randomCpf())).status).toBe(200); } },
    { what: 'CNPJ only', cpf: false, cnpj: true, prepare: async (u) => { await api.call('POST', '/users/me/verify-cnpj', { token: u.token, body: { cnpj: randomCnpj() } }); } },
    { what: 'CPF by the old rule', cpf: false, cnpj: false, prepare: async (u) => verifiedByOldRule(u.userId, oldCpf) },
  ];
  for (const { what, cpf, cnpj, prepare } of people) {
    await test.step(what, async () => {
      const person = await api.newUser('Marcada');
      await prepare(person);
      await api.makeProvider(person, at, { unchecked: true });
      const findable = cpf || cnpj;
      const order = findable ? await reviewedOrder(api, customer, person, at) : null;
      if (findable) await reviewedOrder(api, customer, person, at);
      const marks = { cpfVerified: cpf, cnpjVerified: cnpj };
      const own = await me(api, person);
      expect(own, 'own record').toMatchObject(marks);
      expect((own.cpfVerifiedAt ?? null) !== null, 'own cpfVerifiedAt').toBe(cpf);
      const open = await api.call('GET', `/users/${person.userId}`, { token: customer.token });
      const profile = await api.call('GET', `/public/users/${person.userId}/profile`);
      expect(open, 'GET /users/{id}').toMatchObject(marks);
      expect(profile, 'public profile').toMatchObject(marks);
      for (const other of [open, profile]) {
        for (const field of ['cpf', 'cnpj', 'cpfName', 'cpfVerifiedAt', 'cnpjVerifiedAt', 'cnpjLegalName']) expect(other[field] ?? null, field).toBeNull();
      }
      const identity = order && await api.call('GET', `/task-orders/${order.id}/counterparty-identity`, { token: customer.token });
      if (identity) expect(identity, 'order').toMatchObject({ ...marks, identityType: cpf ? 'CPF' : cnpj ? 'CNPJ' : 'UNVERIFIED' });
      if (cnpj) expect(identity.document).toMatch(/^\*\*\.\d{3}\.\d{3}\/0001-\*\*$/);
      const providerProfile = await api.call('GET', '/users/me/provider-profile', { token: person.token });
      expect(providerProfile.verificationStatus ?? null, 'own provider profile').toBe(cpf ? 'VERIFIED' : null);
      const highlighted: any[] = await api.call('GET', `/public/providers/highlighted?lat=${at.lat}&lng=${at.lng}&limit=20`);
      const card = highlighted.find((p) => p.userId === person.userId);
      expect(!!card, 'among the highlighted providers').toBe(findable);
      expect(card?.badgeKey ?? null, 'badge').toBe(cpf ? 'VERIFIED' : null);
      if (what === 'CPF by the old rule') {
        expect((await api.verifyCpf(person, oldCpf)).status, 'can do the new check').toBe(200);
        expect(await me(api, person)).toMatchObject({ cpfVerified: true, cpfName: 'Maria A*** S***' });
      }
      // Their ratings would push the providers of later runs out of the highlighted list.
      await api.call('POST', '/users/me/delete', { token: person.token, body: { password: PASSWORD }, expect: [204] });
    });
  }
});
