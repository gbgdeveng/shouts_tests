import { APIRequestContext, expect } from '@playwright/test';

export const API_URL = process.env.API_URL || `http://localhost:${process.env.SHOUTS_API_PORT || '8080'}`;
/** The local profile's internal key (shouts_manager %dev internal.ingest.api-key). Not a secret. */
export const INTERNAL_KEY = process.env.LOCAL_INTERNAL_API_KEY || 'dev-internal-key';
export const PASSWORD = 'LocalPass123!';

/** A random CPF with valid check digits (the local backend's fake CPF API "finds" any valid one). */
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

export interface Session {
  userId: string;
  token: string;
}

/** Thin JSON client over the backend; every call asserts the expected status. */
export class Api {
  constructor(private readonly request: APIRequestContext) {}

  async call<T = any>(method: string, path: string, opts: { token?: string; body?: unknown; expect?: number[] } = {}): Promise<T> {
    const res = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      data: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const expected = opts.expect ?? [200, 201, 204];
    const text = await res.text();
    expect(expected, `${method} ${path} -> ${res.status()} ${text.slice(0, 300)}`).toContain(res.status());
    return (text && (text.startsWith('{') || text.startsWith('[')) ? JSON.parse(text) : text) as T;
  }

  async register(user: { name: string; email: string; phone: string; cpf: string }): Promise<void> {
    await this.call('POST', '/public/users', { body: { ...user, password: PASSWORD, locale: 'pt-BR' }, expect: [201] });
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
