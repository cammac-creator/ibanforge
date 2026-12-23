/**
 * Lire l'âge des cinq registres privés et en remplacer un, sans session SSH.
 *
 *   GET /v1/admin/private-registers
 *   PUT /v1/admin/private-registers/:country[?accept_loss=N]   corps : le fichier
 *
 * Clé complète seulement : aucune clé à portée ne nomme ces routes, donc toutes
 * reçoivent 403 (src/lib/admin-auth.ts). Les règles du remplacement sont dans
 * src/lib/private-registers.ts.
 */
import { Hono } from 'hono';
import { authorizeAdmin } from '../lib/admin-auth.js';
import {
  isPrivateRegisterCountry,
  PRIVATE_REGISTER_COUNTRIES,
  privateRegisterStatus,
  replacePrivateRegister,
  type ReplaceRefusal,
} from '../lib/private-registers.js';

export const adminPrivateRegisters = new Hono();

const STATUS_OF: Record<ReplaceRefusal, 400 | 409> = {
  invalid_register: 400,
  not_configured: 409,
  older_edition: 409,
  codes_lost: 409,
};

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

  const result = replacePrivateRegister(country, body, Number(rawLoss));
  if (!result.ok) {
    const { reason, lost, served_date } = result;
    return c.json({ error: reason, lost, served_date }, STATUS_OF[reason]);
  }
  const { changed, date, codes, added, lost, sha256 } = result;
  return c.json({ country, changed, date, codes, added, lost, sha256 });
});
