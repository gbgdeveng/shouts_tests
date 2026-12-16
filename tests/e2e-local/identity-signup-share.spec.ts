import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { Api, PASSWORD, randomBrMobile, randomCpf, REGISTRY_PERSON, uniq } from './api';

/**
 * SH-IDVERIFY D10: when sign-ups have used their share of the paid registry calls, only CPF sign-ups wait.
 * Needs a backend started with a small share, so it's skipped unless CPF_SIGNUP_SHARE_E2E says which (see README).
 */
const SHARE = Number(process.env.CPF_SIGNUP_SHARE_E2E || 0);
const LOG = process.env.SHOUTS_BACKEND_LOG || '../shouts_manager/.local/backend.log';

test('a used-up sign-up share delays CPF sign-ups only', async ({ request }) => {
  test.skip(!SHARE, 'the backend needs CPF_LIMITS_SIGNUP_CALLS; set CPF_SIGNUP_SHARE_E2E to the same number');
  const api = new Api(request);
  const signUp = (extra: object) => {
    const id = uniq();
    const body = { name: `Cota ${id.slice(-4)}`, email: `cota.${id}@local.gritaria.test`, phone: randomBrMobile().slice(3), password: PASSWORD, locale: 'pt-BR', ...extra };
    return api.send('POST', '/public/users', { body }).then((answer) => ({ ...answer, email: body.email }));
  };
  const asProvider = () => signUp({ goal: 'PROVIDER', cpf: randomCpf(), cpfLegalName: REGISTRY_PERSON.legalName, birthDate: REGISTRY_PERSON.birthDate });

  // Sign-ups of the last 24 hours count too, so the share may be used up from the start.
  let refused = await asProvider();
  for (let i = 0; i < SHARE && refused.status === 201; i++) refused = await asProvider();
  for (const answer of [refused, await asProvider()]) {
    expect(answer).toMatchObject({ status: 503, body: { error: 'CpfServiceError' } });
    expect(await api.status('POST', '/public/users/auth/login', { body: { email: answer.email, password: PASSWORD } }), 'no account').toBe(401);
  }

  expect((await signUp({ goal: 'CUSTOMER' })).status, 'a customer signs up').toBe(201);
  const signedIn = await api.newUser('Logada');
  expect((await api.verifyCpf(signedIn, randomCpf())).status, 'a signed-in check works').toBe(200);

  const alarms = readFileSync(LOG, 'utf8').split('\n').filter((line) => line.includes('ALARM cpf-signup-share'));
  expect(alarms, 'one alarm line since the backend started').toHaveLength(1);
});
