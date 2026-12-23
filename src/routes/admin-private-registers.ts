/**
 * Lire l'âge des cinq registres privés, en remplacer un, revenir en arrière, sans session SSH.
 *
 *   GET  /v1/admin/private-registers
 *   PUT  /v1/admin/private-registers/:country[?accept_loss=N][&repair=1[&unchecked=1]]   corps : le fichier
 *   POST /v1/admin/private-registers/:country/restore
 *
 * Clé complète seulement : aucune clé à portée ne nomme ces routes, donc toutes
 * reçoivent 403 (src/lib/admin-auth.ts). Les règles du remplacement sont dans
 * src/lib/private-registers.ts.
 */
import { Hono, type Context } from 'hono';
import { authorizeAdmin } from '../lib/admin-auth.js';
import {
  isPrivateRegisterCountry,
  PRIVATE_REGISTER_COUNTRIES,
  privateRegisterStatus,
  replacePrivateRegister,
  restorePreviousRegister,
  type ReplaceRefusal,
  type ReplaceResult,
} from '../lib/private-registers.js';

export const adminPrivateRegisters = new Hono();

const STATUS_OF: Record<ReplaceRefusal, 400 | 409> = {
  invalid_register: 400,
  future_date: 400,
  not_configured: 409,
  served_unreadable: 409,
  nothing_to_compare: 409,
  older_edition: 409,
  codes_lost: 409,
  no_previous: 409,
};

function answer(c: Context, country: string, result: ReplaceResult): Response {
  c.header('Cache-Control', 'private, no-store');
  if (!result.ok) {
    const { reason, lost, older } = result;
    return c.json({ error: reason, lost, older }, STATUS_OF[reason]);
  }
  return c.json({ ...result, country });
}

adminPrivateRegisters.get('/v1/admin/private-registers', (c) => {
  if (!authorizeAdmin(c)) return c.json({ error: 'unauthorized' }, 401);
  c.header('Cache-Control', 'private, no-store');
  return c.json({
    registers: Object.fromEntries(
      PRIVATE_REGISTER_COUNTRIES.map((country) => [country, privateRegisterStatus(country)]),
    ),
  });
});

adminPrivateRegisters.put('/v1/admin/private-registers/:country', async (c) => {
  if (!authorizeAdmin(c)) return c.json({ error: 'unauthorized' }, 401);
  c.header('Cache-Control', 'private, no-store');
  const country = c.req.param('country');
  if (!isPrivateRegisterCountry(country)) return c.json({ error: 'unknown_register' }, 404);

  const rawLoss = c.req.query('accept_loss') ?? '0';
  if (!/^\d{1,3}$/.test(rawLoss)) return c.json({ error: 'invalid_accept_loss' }, 400);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }

  const repair = c.req.query('repair') === '1';
  const unchecked = c.req.query('unchecked') === '1';
  return answer(
    c,
    country,
    replacePrivateRegister(country, body, { acceptLoss: Number(rawLoss), repair, unchecked }),
  );
});

adminPrivateRegisters.post('/v1/admin/private-registers/:country/restore', (c) => {
  if (!authorizeAdmin(c)) return c.json({ error: 'unauthorized' }, 401);
  const country = c.req.param('country');
  if (!isPrivateRegisterCountry(country)) return c.json({ error: 'unknown_register' }, 404);
  return answer(c, country, restorePreviousRegister(country));
});
