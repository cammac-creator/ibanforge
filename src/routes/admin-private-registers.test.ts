import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EE_BIC_PAGE,
  EE_BIC_SOURCE,
  EE_CREDIT_PAGE,
  EE_KINDS,
  EE_PAYMENT_PAGE,
  EE_SOURCE,
} from '../lib/ee-register.js';
import { GR_PUBLICATION, GR_SOURCE } from '../lib/gr-register.js';
import { LU_PUBLICATION, LU_SOURCE, lookupLuCode } from '../lib/lu-register.js';
import { RS_PUBLICATION, RS_SOURCE } from '../lib/rs-register.js';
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

const greek = (edition: string, read_on: string) => ({
  schema: 1,
  source: GR_SOURCE,
  publication: GR_PUBLICATION,
  edition,
  read_on,
  sha256: 'b'.repeat(64),
  entries: Array.from({ length: 25 }, (_, i) => ({
    code: String(i + 100),
    name: `Alpha Bank ${i}`,
    street: null,
    post_code: null,
    town: null,
  })),
});

const serbian = (published: string, read_on: string) => ({
  schema: 1,
  source: RS_SOURCE,
  publication: RS_PUBLICATION,
  published,
  read_on,
  entries: [
    { code: '101', name: 'ALPHA BANKA', bic: 'ALPHRSBGXXX', registration_number: '00000000' },
  ],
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
    expect(await res.json()).toMatchObject({ error: 'older_edition', older: ['published'] });
  });

  it('refuse un recul de l’édition grecque même lue aujourd’hui, et du jour de lecture serbe', async () => {
    const gr = join(dir, 'gr-register.json');
    vi.stubEnv('GR_REGISTER_PATH', gr);
    // Première pose : la variable nomme un fichier qui n'existe pas encore.
    const first = await put(greek('2026 Q2', '2026-10-07'), '', 'gr');
    expect(await first.json()).toMatchObject({ changed: true, compared_with: 'nothing' });
    const back = await put(greek('2026 Q1', '2026-12-23'), '', 'gr');
    expect(await back.json()).toMatchObject({ error: 'older_edition', older: ['edition'] });
    expect((await put(greek('2026 Q3', '2026-12-23'), '', 'gr')).status).toBe(200);

    vi.stubEnv('RS_REGISTER_PATH', join(dir, 'rs-register.json'));
    expect((await put(serbian('2026-10-31', '2026-12-23'), '', 'rs')).status).toBe(200);
    const read = await put(serbian('2026-10-31', '2026-12-01'), '', 'rs');
    expect(await read.json()).toMatchObject({ error: 'older_edition', older: ['read_on'] });
  });

  it('refuse une date future, qui bloquerait toutes les vraies éditions', async () => {
    const res = await put(file('2999-01-01', ['001', '002']));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'future_date' });
    vi.stubEnv('GR_REGISTER_PATH', join(dir, 'gr-register.json'));
    const gr = await put(greek('2099 Q4', '2026-12-23'), '', 'gr');
    expect(await gr.json()).toMatchObject({ error: 'future_date' });
  });

  it('refuse le recul d’une seule des deux pages estoniennes', async () => {
    vi.stubEnv('EE_REGISTER_PATH', join(dir, 'ee-register.json'));
    const estonian = (credit: string, payment: string) => ({
      schema: 1,
      source: EE_SOURCE,
      pages: {
        credit_institutions: { url: EE_CREDIT_PAGE, edited: credit },
        payment_institutions: { url: EE_PAYMENT_PAGE, edited: payment },
      },
      bic_source: { name: EE_BIC_SOURCE, url: EE_BIC_PAGE },
      read_on: '2026-12-23',
      entries: [{ code: '01', name: 'Alpha Pank', kind: EE_KINDS[0], bic: null }],
    });
    expect((await put(estonian('2025-08-25', '2026-09-09'), '', 'ee')).status).toBe(200);
    const res = await put(estonian('2025-08-25', '2026-01-01'), '', 'ee');
    expect(await res.json()).toMatchObject({
      error: 'older_edition',
      older: ['page:payment_institutions'],
    });
  });

  it('signale un nom ou un BIC changé, à codes égaux', async () => {
    const next = file('2026-12-15', ['001', '002']);
    next.entries[1].name = 'Banque Beta';
    expect(await (await put(next)).json()).toMatchObject({
      changed: true,
      added: [],
      lost: [],
      modified: ['002'],
    });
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

  it('un fichier servi illisible ne lève aucune protection', async () => {
    await put(file('2026-12-15', ['001', '002', '003'])); // .previous = l'édition d'août, 001 et 002
    writeFileSync(path, '{ tronqué');
    const next = file('2026-12-16', ['001', '002']);
    expect(await (await put(next)).json()).toMatchObject({ error: 'served_unreadable' });
    expect(readFileSync(path, 'utf8')).toBe('{ tronqué');
    // Réparer compare à la copie précédente : un code perdu ou un recul restent refusés.
    const lost = await put(file('2026-12-16', ['001']), '?repair=1');
    expect(await lost.json()).toMatchObject({ error: 'codes_lost', lost: ['002'] });
    const older = await put(file('2026-01-01', ['001', '002']), '?repair=1');
    expect(await older.json()).toMatchObject({ error: 'older_edition' });
    const repaired = await put(next, '?repair=1');
    expect(await repaired.json()).toMatchObject({ changed: true, compared_with: 'previous' });
    expect(readFileSync(`${path}.rejected`, 'utf8')).toBe('{ tronqué');
    expect(JSON.parse(readFileSync(`${path}.previous`, 'utf8')).published).toBe('2026-08-18');
  });

  // Le compte root écrit malgré les droits : l'essai n'aurait rien prouvé.
  it.skipIf(process.getuid?.() === 0)(
    'une écriture impossible laisse le fichier servi et sa copie intacts',
    async () => {
      await put(file('2026-12-15', ['001', '002', '003']));
      const served = readFileSync(path, 'utf8');
      const previous = readFileSync(`${path}.previous`, 'utf8');
      chmodSync(dir, 0o500);
      try {
        expect((await put(file('2026-12-16', ['001', '002', '003', '004']))).status).toBe(500);
      } finally {
        chmodSync(dir, 0o700);
      }
      expect(readFileSync(path, 'utf8')).toBe(served);
      expect(readFileSync(`${path}.previous`, 'utf8')).toBe(previous);
      expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    },
  );

  it('sans copie précédente lisible, réparer se dit en toutes lettres', async () => {
    writeFileSync(path, Buffer.from([0x7b, 0xff, 0xfe]));
    const next = file('2026-12-16', ['001']);
    const res = await put(next, '?repair=1');
    expect(await res.json()).toMatchObject({ error: 'nothing_to_compare' });
    const done = await put(next, '?repair=1&unchecked=1');
    expect(await done.json()).toMatchObject({ changed: true, compared_with: 'nothing' });
    // Le rebut est gardé à l'octet près, pour comprendre ce qui l'a abîmé.
    expect([...readFileSync(`${path}.rejected`)]).toEqual([0x7b, 0xff, 0xfe]);
  });

  it('efface les voisins qu’un arrêt aurait laissés', async () => {
    writeFileSync(`${path}.abandon.tmp`, 'à moitié');
    await put(file('2026-12-15', ['001', '002']));
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('revient à l’édition précédente, et peut refaire l’aller', async () => {
    const restore = (secret = SECRET) =>
      app.request('/v1/admin/private-registers/lu/restore', {
        method: 'POST',
        headers: { 'X-Admin-Secret': secret },
      });
    expect(await (await restore()).json()).toMatchObject({ error: 'no_previous' });
    await put(file('2026-12-15', ['001', '002', '003']));
    expect((await restore('faux')).status).toBe(401);
    expect(await (await restore()).json()).toMatchObject({ date: '2026-08-18', lost: ['003'] });
    expect(lookupLuCode('003')).toBeNull();
    expect(await (await restore()).json()).toMatchObject({ date: '2026-12-15', added: ['003'] });
    // Un fichier servi illisible part au rebut, il n'écrase pas la copie précédente.
    writeFileSync(path, '{ tronqué');
    expect(await (await restore()).json()).toMatchObject({ date: '2026-08-18', changed: true });
    expect(readFileSync(`${path}.rejected`, 'utf8')).toBe('{ tronqué');
    // Servi et précédente identiques : rien à changer, et la réponse le dit.
    expect(await (await restore()).json()).toMatchObject({ changed: false });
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
