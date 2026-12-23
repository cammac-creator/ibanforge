import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LU_PUBLICATION, LU_SOURCE, lookupLuCode } from '../lib/lu-register.js';
import { adminPrivateRegisters as app } from './admin-private-registers.js';

/** Des établissements inventés : aucune ligne d'un vrai registre n'entre dans ce dépôt. */
const file = (published: string, codes: string[]) => ({
  schema: 1,
  source: LU_SOURCE,
  publication: LU_PUBLICATION,
  published,
  sha256: 'a'.repeat(64),
  entries: codes.map((code) => ({ code, name: `Banque Alpha ${code}`, bic: 'ALPHLULLXXX' })),
});

const SECRET = 'secret-d-essai-registres';
let dir: string;
let path: string;

const put = (body: unknown, query = '', country = 'lu', secret = SECRET) =>
  app.request(`/v1/admin/private-registers/${country}${query}`, {
    method: 'PUT',
    headers: { 'X-Admin-Secret': secret, 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'registres-'));
  path = join(dir, 'lu-register.json');
  vi.stubEnv('ADMIN_SECRET', SECRET);
  vi.stubEnv('LU_REGISTER_PATH', path);
  vi.stubEnv('GR_REGISTER_PATH', '');
  writeFileSync(path, JSON.stringify(file('2026-08-18', ['001', '002'])));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('remplacer un registre privé', () => {
  it('pose une édition plus récente, garde l’ancienne, et la réponse la lit aussitôt', async () => {
    expect(lookupLuCode('003')).toBeNull();
    const res = await put(file('2026-12-15', ['001', '002', '003']));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      changed: true,
      date: '2026-12-15',
      codes: 3,
      added: ['003'],
      lost: [],
    });
    expect(lookupLuCode('003')?.source).toContain('published 2026-12-15');
    expect(JSON.parse(readFileSync(`${path}.previous`, 'utf8')).published).toBe('2026-08-18');
    // Aucun fichier de passage ne reste sur le volume.
    expect(readdirSync(dir).sort()).toEqual(['lu-register.json', 'lu-register.json.previous']);
  });

  it('rejoué à l’identique, ne réécrit rien', async () => {
    const next = file('2026-12-15', ['001', '002', '003']);
    await put(next);
    expect(await (await put(next)).json()).toMatchObject({ changed: false });
    expect(JSON.parse(readFileSync(`${path}.previous`, 'utf8')).published).toBe('2026-08-18');
  });

  it('refuse un code perdu, sauf si l’appel dit exactement combien', async () => {
    const shorter = file('2026-12-15', ['001']);
    const refused = await put(shorter);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: 'codes_lost', lost: ['002'] });
    expect((await put(shorter, '?accept_loss=2')).status).toBe(409);
    expect(lookupLuCode('002')).not.toBeNull();
    expect((await put(shorter, '?accept_loss=1')).status).toBe(200);
    expect(lookupLuCode('002')).toBeNull();
  });

  it('refuse une édition plus ancienne que celle qui est servie', async () => {
    const res = await put(file('2026-07-01', ['001', '002', '003']));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'older_edition', served_date: '2026-08-18' });
  });

  it('refuse un fichier hors du schéma, un corps illisible, un pays inconnu', async () => {
    expect((await put({ ...file('2026-12-15', ['001', '002']), source: 'Autre' })).status).toBe(
      400,
    );
    expect((await put('{')).status).toBe(400);
    expect((await put(file('2026-12-15', ['001', '002']), '?accept_loss=-1')).status).toBe(400);
    expect((await put(file('2026-12-15', ['001', '002']), '', 'fr')).status).toBe(404);
    expect((await put(file('2026-12-15', ['001', '002']), '', 'constructor')).status).toBe(404);
    expect(JSON.parse(readFileSync(path, 'utf8')).published).toBe('2026-08-18');
    expect(existsSync(`${path}.previous`)).toBe(false);
  });

  it('ne branche jamais un pays que sa variable ne nomme pas', async () => {
    const res = await put(file('2026-12-15', ['001']), '', 'gr');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'not_configured' });
  });

  it('répare un fichier servi illisible sans écraser la dernière copie bonne', async () => {
    writeFileSync(`${path}.previous`, 'dernière bonne');
    writeFileSync(path, '{ tronqué');
    expect((await put(file('2026-12-15', ['001', '002']))).status).toBe(200);
    expect(readFileSync(`${path}.previous`, 'utf8')).toBe('dernière bonne');
  });
});

describe('dire l’âge des registres, et à qui', () => {
  it('rend des comptes et des dates, jamais une ligne de registre', async () => {
    const res = await app.request('/v1/admin/private-registers', {
      headers: { 'X-Admin-Secret': SECRET },
    });
    const text = await res.text();
    expect(JSON.parse(text).registers.lu).toMatchObject({
      configured: true,
      readable: true,
      date: '2026-08-18',
      codes: 2,
    });
    expect(JSON.parse(text).registers.gr).toMatchObject({ configured: false });
    expect(text).not.toContain('Banque Alpha');
    expect(text).not.toContain(dir);
  });

  it('refuse sans le secret, en lecture comme en écriture', async () => {
    expect((await app.request('/v1/admin/private-registers')).status).toBe(401);
    expect((await put(file('2026-12-15', ['001', '002', '003']), '', 'lu', 'faux')).status).toBe(
      401,
    );
    expect(JSON.parse(readFileSync(path, 'utf8')).published).toBe('2026-08-18');
  });
});
