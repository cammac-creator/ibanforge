/**
 * Le message à l'exploitant pour une clé qui paie par ses CRÉDITS (30.11.2026).
 *
 * Une clé gratuite qui a acheté un pack (« free+pack ») annonçait « crédits
 * achetés… N sur 200 » comme un plafond payé presque atteint, alors que 200
 * est le gratuit du mois et que ses crédits prennent le relais sans coupure.
 * Désormais : rien tant qu'il reste des crédits, un texte juste quand il n'en
 * reste plus, et un message quand les crédits eux-mêmes tombent à 10 %.
 *
 * Relais et canal de l'exploitant simulés : rien ne sort. Fixtures inventées
 * (dépôt public) : alpha.example.net.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const relay = vi.fn(
  async (_mail: { to: string; subject: string; text: string; html?: string }) => true,
);
vi.mock('./mail-transport.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    isRelayConfigured: () => true,
    sendViaRelay: (mail: { to: string; subject: string; text: string; html?: string }) =>
      relay(mail),
  };
});
const operator = vi.fn(async (_kind: string, _text: string) => true);
vi.mock('./admin-alerts.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, adminEventAlertSent: (kind: string, text: string) => operator(kind, text) };
});

const { maybeSendQuotaWarning, maybeSendCreditsWarning } = await import('./quota-notice.js');
const { generateApiKey, generateOemKey, validateApiKey, PRO_MONTHLY_LIMIT } =
  await import('./api-keys.js');
const { getStatsDB } = await import('./db.js');

const RUN = Date.now();
let seq = 0;
const DOMAIN = 'alpha.example.net';
const address = (label: string) => `${label}-${RUN}-${++seq}@${DOMAIN}`;

function age(keyHash: string): void {
  getStatsDB()
    .prepare("UPDATE api_keys SET created_at = datetime('now', '-3 days') WHERE key_hash = ?")
    .run(keyHash);
}

/** Un pack payé sur la lignée de la clé (une clé neuve est sa propre lignée). */
function buyPack(keyHash: string, prefix: string): void {
  getStatsDB()
    .prepare(
      `INSERT INTO key_purchases (payment_ref, rail, kind, outcome, lineage_hash, key_hash, key_prefix, credits)
       VALUES (?, 'card', 'pack', 'credited', ?, ?, ?, 1000)`,
    )
    .run(`cs_${RUN}_pack_${++seq}`, keyHash, keyHash, prefix);
}

function freeKey(email: string, withPack: boolean): { keyHash: string; prefix: string } {
  const made = generateApiKey(email)!;
  const { keyHash } = validateApiKey(made.api_key);
  age(keyHash);
  if (withPack) buyPack(keyHash, made.key_prefix);
  return { keyHash, prefix: made.key_prefix };
}

function proKey(email: string): string {
  const made = generateOemKey(email, PRO_MONTHLY_LIMIT, `cs_${RUN}_${++seq}`, `sub_${RUN}_${seq}`);
  const { keyHash } = validateApiKey(made.api_key!);
  age(keyHash);
  return keyHash;
}

const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  relay.mockClear();
  operator.mockClear();
});

describe('allocation gratuite d’une clé qui a acheté des crédits', () => {
  it('tant qu’il reste des crédits : aucun message, rien ne s’arrête', async () => {
    const holder = address('pack-left');
    const { keyHash } = freeKey(holder, true);
    await maybeSendQuotaWarning({
      keyHash,
      email: holder,
      keyPrefix: 'ifk_mixte000',
      used: 170,
      limit: 200,
      month: '2035-01',
      creditsRemaining: 640,
      crossed: [90],
    });
    expect(operator).not.toHaveBeenCalled();
  });

  it('crédits épuisés : un texte qui dit « gratuites » et « plus de crédits », jamais « crédits achetés… plafond »', async () => {
    const holder = address('pack-empty');
    const { keyHash } = freeKey(holder, true);
    await maybeSendQuotaWarning({
      keyHash,
      email: holder,
      keyPrefix: 'ifk_mixte001',
      used: 170,
      limit: 200,
      month: '2035-02',
      crossed: [90],
    });
    expect(operator).toHaveBeenCalledTimes(1);
    const [kind, text] = operator.mock.calls[0];
    expect(kind).toBe('quota:paying-key');
    expect(text).toContain('ifk_mixte001');
    expect(text).toContain('170 sur 200 requêtes gratuites');
    expect(text).toContain("n'a plus de crédits");
    expect(text).not.toContain('approche de son plafond');
    expect(text).not.toContain('@');
    expect(text).not.toContain(DOMAIN);
  });
});

describe('un abonnement qui porte aussi des crédits', () => {
  it('le message dit que les crédits prennent le relais', async () => {
    const holder = address('pro-pack');
    const k = proKey(holder);
    await maybeSendQuotaWarning({
      keyHash: k,
      email: holder,
      keyPrefix: 'ifk_pro00001',
      used: 9000,
      limit: PRO_MONTHLY_LIMIT,
      month: '2035-03',
      creditsRemaining: 500,
      crossed: [90],
    });
    expect(operator).toHaveBeenCalledTimes(1);
    const text = operator.mock.calls[0][1];
    expect(text).toContain('abonnement Pro');
    expect(text).toContain('ses 500 crédits achetés prennent le relais');
  });

  it('sans crédits : le texte d’un abonnement reste celui d’avant', async () => {
    const holder = address('pro-plain');
    const k = proKey(holder);
    await maybeSendQuotaWarning({
      keyHash: k,
      email: holder,
      keyPrefix: 'ifk_pro00002',
      used: 9000,
      limit: PRO_MONTHLY_LIMIT,
      month: '2035-04',
      crossed: [90],
    });
    const text = operator.mock.calls[0][1];
    expect(text).toContain(
      'Une clé payante approche de son plafond : ifk_pro00002 (abonnement Pro)',
    );
    expect(text).not.toContain('relais');
  });
});

describe('les crédits eux-mêmes tombent à 10 %', () => {
  it('un message à l’exploitant, une fois par recharge, avec l’allocation qui reste', async () => {
    const holder = address('credits-low');
    const { keyHash, prefix } = freeKey(holder, true);
    const call = () =>
      maybeSendCreditsWarning({
        keyHash,
        email: holder,
        keyPrefix: prefix,
        remaining: 100,
        total: 1000,
        allowance: 200,
      });
    await call();
    await settle();
    await call();
    expect(operator).toHaveBeenCalledTimes(1);
    const [kind, text] = operator.mock.calls[0];
    expect(kind).toBe('quota:paying-credits');
    expect(text).toContain(`${prefix} n'a plus que 100 crédits sur 1000`);
    expect(text).toContain('la remise à zéro de son allocation de 200 requêtes');
    expect(text).not.toContain('@');
  });

  it('même quand le client n’est pas joignable par mail', async () => {
    const made = generateApiKey(null)!;
    buyPack(made.key_hash, made.key_prefix);
    const outcome = await maybeSendCreditsWarning({
      keyHash: made.key_hash,
      email: 'credits-buyer',
      keyPrefix: made.key_prefix,
      remaining: 50,
      total: 500,
    });
    expect(outcome).toBe('no_contact');
    expect(operator).toHaveBeenCalledTimes(1);
    expect(operator.mock.calls[0][1]).toContain(
      "À zéro, ses appels sont refusés jusqu'à une recharge.",
    );
  });

  it('des crédits donnés, sans achat : pas de message à l’exploitant', async () => {
    const holder = address('credits-gift');
    const { keyHash, prefix } = freeKey(holder, false);
    await maybeSendCreditsWarning({
      keyHash,
      email: holder,
      keyPrefix: prefix,
      remaining: 10,
      total: 100,
    });
    expect(operator).not.toHaveBeenCalled();
  });

  it('un message tu rend le verrou : un rejeu du même franchissement le renvoie', async () => {
    const holder = address('credits-muted');
    const { keyHash, prefix } = freeKey(holder, true);
    operator.mockResolvedValueOnce(false);
    const call = () =>
      maybeSendCreditsWarning({
        keyHash,
        email: holder,
        keyPrefix: prefix,
        remaining: 90,
        total: 900,
      });
    await call();
    await settle();
    await call();
    expect(operator).toHaveBeenCalledTimes(2);
  });
});

describe('une allocation accordée une fois (no_recredit), sur une clé qui a acheté', () => {
  it('ni l’allocation ni les crédits ne promettent de remise à zéro', async () => {
    const holder = address('once');
    const { keyHash, prefix } = freeKey(holder, true);
    getStatsDB().prepare('UPDATE api_keys SET no_recredit = 1 WHERE key_hash = ?').run(keyHash);
    await maybeSendQuotaWarning({
      keyHash,
      email: holder,
      keyPrefix: prefix,
      used: 23,
      limit: 25,
      month: '2035-05',
      crossed: [90],
    });
    expect(operator).toHaveBeenCalledTimes(1);
    const first = operator.mock.calls[0][1];
    expect(first).toContain('23 sur 25 requêtes accordées une fois');
    expect(first).not.toContain('remise à zéro');

    await maybeSendCreditsWarning({
      keyHash,
      email: holder,
      keyPrefix: prefix,
      remaining: 30,
      total: 300,
      allowance: 25,
      noRecredit: true,
    });
    expect(operator).toHaveBeenCalledTimes(2);
    const second = operator.mock.calls[1][1];
    expect(second).toContain('ne se renouvelle pas');
    expect(second).not.toContain('remise à zéro');
  });
});
