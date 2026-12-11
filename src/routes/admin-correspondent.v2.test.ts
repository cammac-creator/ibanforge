import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { resetScopedCeilings, SCOPED_ADMIN_KEYS } from '../lib/admin-auth.js';
import { CARD_KEYS } from '../lib/correspondent.js';
import { CLIENT_V2_EXTRA_KEYS } from '../lib/correspondent-v2.js';
import { closeAll, getStatsDB } from '../lib/db.js';

/**
 * `POST /v1/admin/correspondent`, version 2 (11.12.2026) : l'en-tête
 * `X-Card-Version: 2` la demande ; sans lui, la version 1 reste servie à
 * l'identique (le bureau la relit fermée). Mêmes jeton, erreurs et plafond.
 * Données INVENTÉES : gamma.example.net. Seules les formes sont vérifiées ici,
 * sans dépendre de l'heure : les valeurs le sont dans `correspondent-v2.test.ts`.
 */
const PFX = 'ifk_cv2route';
const CLIENT = 'buyer@gamma.example.net';
const BUREAU = 'bureau-context-token-for-the-v2-tests-0123456789';
const ENV_NAMES = ['ADMIN_SECRET', ...Object.keys(SCOPED_ADMIN_KEYS)];
const before: Record<string, string | undefined> = {};
const V1_CLIENT_KEYS = [
  'status',
  'paid',
  'packs',
  'subscriber',
  'credits_remaining',
  'credits_total',
  'monthly_limit',
  'calls_90d',
  'first_call_at',
  'last_active_month',
  'created_at',
  'source',
];

let app: ReturnType<typeof buildApp>;
let ip = 0;

function ask(
  body: string,
  extra: Record<string, string> = {},
  token: string | null = BUREAU,
): Promise<Response> {
  ip += 1;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-forwarded-for': `198.51.100.${(ip % 250) + 1}`,
    ...extra,
  };
  if (token !== null) headers['X-Admin-Secret'] = token;
  return Promise.resolve(app.request('/v1/admin/correspondent', { method: 'POST', headers, body }));
}

const email = (address: string) => JSON.stringify({ email: address });

beforeAll(() => {
  for (const name of ENV_NAMES) {
    before[name] = process.env[name];
    delete process.env[name];
  }
  process.env.ADMIN_SECRET = 'full-admin-secret-for-the-v2-tests-0123456789';
  process.env.BUREAU_CONTEXT_TOKEN = BUREAU;
  app = buildApp();
  getStatsDB()
    .prepare(
      `INSERT INTO api_keys (key_hash, key_prefix, email, created_at, active, monthly_limit, tier)
       VALUES (?, ?, ?, datetime('now', '-20 days'), 1, 200, 'email')`,
    )
    .run(`${PFX}_k`, `${PFX}_k`, CLIENT);
});

afterAll(() => {
  getStatsDB().prepare(`DELETE FROM api_keys WHERE key_prefix LIKE '${PFX}%'`).run();
  for (const name of ENV_NAMES) {
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
  }
  closeAll();
});

beforeEach(() => resetScopedCeilings());

describe('the version of the card', () => {
  it('X-Card-Version: 2 serves version 2, its client block grown in order', async () => {
    const res = await ask(email(CLIENT), { 'X-Card-Version': '2' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const card = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(card)).toEqual([...CARD_KEYS]);
    expect(card.version).toBe(2);
    expect(card.kind).toBe('client');
    expect(Object.keys(card.client as object)).toEqual([
      ...V1_CLIENT_KEYS,
      ...CLIENT_V2_EXTRA_KEYS,
    ]);
  });

  it('without the header, or with another value, version 1 exactly as before', async () => {
    const variants: Array<Record<string, string>> = [
      {},
      { 'X-Card-Version': '3' },
      { 'X-Card-Version': '1' },
    ];
    for (const extra of variants) {
      const res = await ask(email(CLIENT), extra);
      expect(res.status).toBe(200);
      const card = (await res.json()) as Record<string, unknown>;
      expect(Object.keys(card)).toEqual([...CARD_KEYS]);
      expect(card.version).toBe(1);
      expect(Object.keys(card.client as object)).toEqual(V1_CLIENT_KEYS);
    }
  });

  it('an unknown address in version 2: unknown, every block null', async () => {
    const res = await ask(email('nobody@gamma.example.net'), { 'X-Card-Version': '2' });
    expect(await res.json()).toEqual({
      version: 2,
      kind: 'unknown',
      internal: false,
      company: null,
      country: null,
      client: null,
      prospect: null,
      institution: null,
    });
  });

  it('the same errors: a version in the body is still a bad body, no token still a 401', async () => {
    const bad = await ask(JSON.stringify({ email: CLIENT, version: 2 }), {
      'X-Card-Version': '2',
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: 'invalid_body',
      message: 'Expected a JSON object with a single "email" string.',
    });
    const anon = await ask(email(CLIENT), { 'X-Card-Version': '2' }, null);
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: 'unauthorized' });
  });
});
