import { createHmac, randomUUID } from 'node:crypto';
import { APIRequestContext, expect } from '@playwright/test';

export const API_URL = process.env.API_URL || `http://localhost:${process.env.SHOUTS_API_PORT || '8080'}`;
/** The local profile's internal key (shouts_manager %dev internal.ingest.api-key). Not a secret. */
export const INTERNAL_KEY = process.env.LOCAL_INTERNAL_API_KEY || 'dev-internal-key';
export const PASSWORD = 'LocalPass123!';

/** Who the local fake registry says every CPF belongs to, unless `registry()` scripts that CPF (SH-IDVERIFY REQ-8). */
export const REGISTRY_PERSON = { legalName: 'Maria Aparecida de Souza', birthDate: '1990-01-01' };
export type RegistryMode = 'OK' | 'NOT_FOUND' | 'NO_NAME' | 'NO_BIRTH_DATE' | 'DOWN' | 'KEY_REFUSED' | 'NO_CREDITS';

/** A generated CPF with valid check digits, nobody's on purpose. It only ever goes to the local fake registry. */
export function randomCpf(): string {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  for (const n of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += d[i] * (n + 1 - i);
    const r = (sum * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  const cpf = d.join('');
  return new Set(cpf).size === 1 ? randomCpf() : cpf;
}

export function formatCpf(cpf: string): string {
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

/** A generated CNPJ with valid check digits (the fake CNPJ registry answers "active company" for any). */
export function randomCnpj(): string {
  const d = [...Array.from({ length: 8 }, () => Math.floor(Math.random() * 10)), 0, 0, 0, 1];
  for (const weights of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const rest = weights.reduce((sum, w, i) => sum + w * d[i], 0) % 11;
    d.push(rest < 2 ? 0 : 11 - rest);
  }
  return d.join('');
}

export interface Session {
  userId: string;
  token: string;
}

/** Thin JSON client over the backend; every call asserts the expected status. */
export class Api {
  constructor(private readonly request: APIRequestContext) {}

  async call<T = any>(
    method: string,
    path: string,
    opts: { token?: string; body?: unknown; expect?: number[]; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.headers ?? {}),
      },
      data: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const expected = opts.expect ?? [200, 201, 204];
    const text = await res.text();
    expect(expected, `${method} ${path} -> ${res.status()} ${text.slice(0, 300)}`).toContain(res.status());
    return (text && (text.startsWith('{') || text.startsWith('[')) ? JSON.parse(text) : text) as T;
  }

  async register(user: { name: string; email: string; phone: string; locale?: string; inviteToken?: string }): Promise<void> {
    await this.call('POST', '/public/users', { body: { locale: 'pt-BR', ...user, password: PASSWORD }, expect: [201] });
  }

  /** Status and parsed body of a call, for answers a test compares itself. */
  async send<T = any>(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      data: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    return { status: res.status(), body: (text && /^[[{]/.test(text) ? JSON.parse(text) : text) as T };
  }

  /** Scripts the fake registry for one CPF. Never clears the others: somebody else may be using the same stack. */
  async registry(cpf: string, mode: RegistryMode, person: { name?: string; birthDate?: string } = {}): Promise<void> {
    await this.call('POST', '/local/fake/cpf/control', { body: { cpf, mode, ...person }, expect: [204] });
  }

  /** How often the backend asked the registry about this CPF. */
  async registryCalls(cpf: string): Promise<number> {
    return (await this.call<Record<string, number>>('GET', '/local/fake/cpf/control'))[cpf] ?? 0;
  }

  /** The signed-in CPF check, by default with the details the fake registry has. */
  async verifyCpf(s: Session, cpf: string, typed: { legalName?: string; birthDate?: string } = REGISTRY_PERSON): Promise<{ status: number; body: any }> {
    return this.send('POST', '/users/me/verify-cpf', { token: s.token, body: { cpf, ...typed } });
  }

  /** An internal (/internal/*) call with the local internal key; returns status and parsed body. */
  async internal<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY },
      data: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status(), body: (text && /^[[{]/.test(text) ? JSON.parse(text) : text) as T };
  }

  /** The raw status of an unauthenticated or cross-user call (no assertion). */
  async status(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<number> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      data: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    return res.status();
  }

  /** Registers, verifies the email through the outbox link, logs in. */
  async newUser(label: string, opts: { locale?: string; inviteToken?: string } = {}): Promise<TestUser> {
    const id = uniq();
    const user = {
      name: `${label} ${id.slice(-4)}`,
      email: `${label.toLowerCase().replace(/\W+/g, '.')}.${id}@local.gritaria.test`,
      phone: randomBrMobile().slice(3), // national format, as the web form sends it
      locale: opts.locale ?? 'pt-BR',
      ...(opts.inviteToken ? { inviteToken: opts.inviteToken } : {}),
    };
    await this.register(user);
    const token = await Api.eventually(`the verification email for ${user.email}`, async () => {
      const mail = (await this.outbox(user.email)).find((m) => /verify-email\?token=/.test(m.body));
      return mail?.body.match(/verify-email\?token=([\w-]+)/)?.[1];
    });
    await this.call('GET', `/public/users/auth/email/verify?token=${token}`);
    const session = await this.login(user.email);
    return { ...user, ...session };
  }

  /** Verifies the phone with the code from the outbox; the web app sends unverified users to /verify-phone. */
  async verifyPhone(u: TestUser): Promise<void> {
    const digits = u.phone.replace(/\D/g, '');
    await this.call('POST', '/users/auth/phone/send-code', { token: u.token });
    const code = await Api.eventually('the SMS code', async () =>
      (await this.outbox()).find((m) => m.channel === 'sms' && m.to.replace(/\D/g, '').endsWith(digits))?.body.match(/\b(\d{6})\b/)?.[1]);
    await this.call('POST', '/users/auth/phone/verify', { token: u.token, body: { code } });
  }

  /** Turns a user into an available provider with one tag and a service area. */
  async makeProvider(u: Session, at: LatLng, opts: { radiusKm?: number; tag?: string; unchecked?: boolean } = {}): Promise<void> {
    // Nobody finds a provider without a checked CPF or CNPJ, and they can't quote (SH-WEBFIX3).
    const own = await this.call('GET', '/users/me', { token: u.token });
    if (!opts.unchecked && !own.cpfVerified && !own.cnpjVerified) expect((await this.verifyCpf(u, randomCpf())).status, 'CPF check').toBe(200);
    await this.call('PUT', '/users', { token: u.token, body: { isProvider: true } });
    await this.call('PUT', '/users/me/provider-profile', {
      token: u.token,
      body: {
        fantasyName: 'Prestador E2E', availabilityStatus: 'AVAILABLE',
        serviceCenterLat: at.lat, serviceCenterLng: at.lng, serviceRadiusKm: opts.radiusKm ?? 30,
      },
    });
    await this.call('POST', '/users/me/provider-profile/tags', { token: u.token, body: { tagName: opts.tag ?? 'Plumbing' } });
  }

  /** Creates a shout tagged by the (AI-free) enrichment; "plumbing" in the text yields the Plumbing tag. */
  async createShout(c: Session, at: LatLng, title = `Vazamento ${uniq().slice(-6)}`): Promise<{ id: string; title: string }> {
    const description = 'Preciso de plumbing para consertar um vazamento na pia da cozinha.';
    const enriched = await this.call('POST', '/shouts/enrich', { token: c.token, body: { title, description, locale: 'pt-BR' } });
    const tagIds: string[] = [...enriched.suggestedTags.selected, ...enriched.suggestedTags.optional].map((t: any) => t.id);
    expect(tagIds.length, 'enrichment proposed at least one tag').toBeGreaterThan(0);
    const shout = await this.call('POST', '/shouts', {
      token: c.token,
      body: { title, description, tagIds, locationLat: at.lat, locationLng: at.lng, locationLabel: 'E2E', budgetMin: 100, budgetMax: 300 },
      expect: [201],
    });
    return { id: shout.id, title };
  }

  /** Invite -> quote -> accept: returns the task order. */
  async orderFor(c: Session, p: Session, shoutId: string): Promise<{ id: string; quoteId: string }> {
    await this.call('POST', `/shouts/${shoutId}/invite`, { token: c.token, body: { providerId: p.userId }, expect: [204] });
    const quote = await this.call('POST', `/shouts/${shoutId}/quotes`, { token: p.token, body: { price: 200, message: 'Posso ir amanhã.' }, expect: [201] });
    await this.call('PUT', `/quotes/${quote.id}/accept`, { token: c.token });
    const order = await Api.eventually('a task order for the shout', async () => {
      const orders: any[] = await this.call('GET', '/task-orders', { token: c.token });
      return orders.find((o) => o.shoutId === shoutId);
    });
    return { id: order.id, quoteId: quote.id };
  }

  async notifications(s: Session): Promise<any[]> {
    const r = await this.call('GET', '/notifications', { token: s.token });
    return Array.isArray(r) ? r : (r.items ?? r.notifications ?? []);
  }

  /** Polls until the user has a notification row of `type` (optionally matching `pred`). */
  async notification(s: Session, type: string, pred: (n: any) => boolean = () => true): Promise<any> {
    return Api.eventually(`a ${type} notification`, async () =>
      (await this.notifications(s)).find((n) => n.type === type && pred(n)));
  }

  async login(email: string): Promise<Session> {
    const r = await this.call('POST', '/public/users/auth/login', { body: { email, password: PASSWORD }, expect: [200] });
    return { userId: r.session.userId, token: r.accessToken };
  }

  /** Emails/SMS the local backend "sent" to this address, newest first (GET /internal/local/outbox). */
  async outbox(to?: string): Promise<{ channel: string; to: string; subject: string; body: string }[]> {
    const res = await this.request.get(`${API_URL}/internal/local/outbox`, {
      params: to ? { to } : {}, headers: { 'X-Internal-Api-Key': INTERNAL_KEY },
    });
    expect(res.status(), 'local outbox (is the backend running in profile `local`?)').toBe(200);
    return res.json();
  }

  async notificationTypes(s: Session): Promise<string[]> {
    const r = await this.call('GET', '/notifications', { token: s.token });
    const items: any[] = Array.isArray(r) ? r : (r.items ?? r.notifications ?? []);
    return items.map((n) => n.type);
  }

  /** Polls `fn` until it returns a truthy value (local events are delivered asynchronously). */
  static async eventually<T>(what: string, fn: () => Promise<T | undefined | null | false>, timeoutMs = 15_000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const v = await fn();
      if (v) return v as T;
      if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export interface LatLng { lat: number; lng: number }
export interface TestUser extends Session { name: string; email: string; phone: string; locale: string }

/** A short unique id for names, emails and place ids. */
export function uniq(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1e4).toString().padStart(4, '0')}`;
}

/** A random Brazilian mobile in E.164 (+55 11 9xxxx-xxxx). */
export function randomBrMobile(): string {
  return `+55119${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;
}

/**
 * A random point in a wide, unseeded box of central Brazil (5-15 S, 45-55 W) (no local seed data there), so each run's matching,
 * prospect fallback and escalation see only what that run created.
 */
export function remotePoint(): LatLng {
  return { lat: -5 - Math.random() * 10, lng: -45 - Math.random() * 10 };
}

/** `p` moved `km` north (1 degree of latitude ~ 111.2 km). */
export function north(p: LatLng, km: number): LatLng {
  return { lat: p.lat + km / 111.2, lng: p.lng };
}

/** A unique Google place id for the fake scraper source. */
export function placeId(): string {
  return `e2e-place-${randomUUID()}`;
}

/** The local profile's Twilio auth token (shouts_manager %local.twilio.auth-token). Not a secret. */
export const LOCAL_TWILIO_TOKEN = process.env.LOCAL_TWILIO_AUTH_TOKEN || 'local-twilio-auth-token';
/** What the backend computes signatures over (%local.twilio.webhook-base-url = http://localhost:<port>). */
export const TWILIO_BASE_URL = process.env.TWILIO_WEBHOOK_BASE_URL || API_URL;

/** X-Twilio-Signature: base64(HMAC-SHA1(token, url + each param name+value, sorted by name)). */
export function twilioSignature(url: string, params: Record<string, string>, token = LOCAL_TWILIO_TOKEN): string {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return createHmac('sha1', token).update(data, 'utf8').digest('base64');
}
