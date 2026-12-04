import { describe, expect, it } from 'vitest';
import { projectQuota, projectSheet, resetCondition, type ProjectionInput } from './account-projection';
import { sheetFromOverviewKey, sheetFromReport, type KeyReportPayload } from './account-overview';

/** Fixtures inventées (dépôt public) : aucune clé, aucun client, aucun chiffre réel. */
const utc = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h);
const iso = (ms: number) => new Date(ms).toISOString();

/** Un mois civil de 31 jours (décembre), lu au `now` donné. */
function december(over: Partial<ProjectionInput> & { now: number }): ProjectionInput {
  return {
    used: 100,
    limit: 200,
    creditsRemaining: null,
    periodStart: iso(utc(2026, 12, 1)),
    resetsAt: iso(utc(2027, 1, 1)),
    ...over,
  };
}

describe('projectQuota : ce qui ne s\'affiche jamais', () => {
  it('rythme nul : aucun usage dans la période', () => {
    expect(projectQuota(december({ used: 0, now: utc(2026, 12, 11) }))).toBeNull();
  });

  it('période de moins de deux jours entiers : rien', () => {
    expect(projectQuota(december({ now: utc(2026, 12, 2, 23) }))).toBeNull();
    // Deux jours entiers : la prévision apparaît.
    expect(projectQuota(december({ now: utc(2026, 12, 3) }))).not.toBeNull();
  });

  it('allocation déjà atteinte ou dépassée : pas de prévision', () => {
    expect(projectQuota(december({ used: 200, now: utc(2026, 12, 11) }))).toBeNull();
    expect(projectQuota(december({ used: 260, now: utc(2026, 12, 11) }))).toBeNull();
  });

  it('pas d\'allocation mensuelle : crédits seuls, assiette de vie, plafond absent', () => {
    expect(projectQuota(december({ limit: null, now: utc(2026, 12, 11) }))).toBeNull();
    expect(projectQuota(december({ limit: 0, now: utc(2026, 12, 11) }))).toBeNull();
    expect(projectQuota(december({ lifetime: true, now: utc(2026, 12, 11) }))).toBeNull();
  });

  it('dates illisibles, absentes ou lecture hors période : rien', () => {
    expect(projectQuota(december({ periodStart: null, now: utc(2026, 12, 11) }))).toBeNull();
    expect(projectQuota(december({ resetsAt: 'bientôt', now: utc(2026, 12, 11) }))).toBeNull();
    expect(projectQuota(december({ now: utc(2027, 1, 2) }))).toBeNull();
    expect(projectQuota(december({ now: utc(2026, 11, 20) }))).toBeNull();
  });

  it('moins d\'un appel par jour en moyenne : rien (« environ 0 appel » ne dit rien)', () => {
    expect(projectQuota(december({ used: 3, limit: 25, now: utc(2026, 12, 11) }))).toBeNull();
  });
});

describe('projectQuota : le rythme et la date', () => {
  it('allocation atteinte avant la remise à zéro : rythme, jour UTC, même mois', () => {
    // 10 jours écoulés, 100 unités : 10 par jour, 100 restantes : 10 jours de plus.
    const p = projectQuota(december({ now: utc(2026, 12, 11) }));
    expect(p).toEqual({
      kind: 'reach',
      perDay: 10,
      reach: { day: 21, sameMonth: true, iso: '2026-12-21' },
      then: 'refused',
    });
  });

  it('atteinte après la remise à zéro : « tient jusqu\'à la fin »', () => {
    // 10 par jour, 100 restantes sur 200 mais lues au 5 : 100 sur 4 j = 25/j, atteint le 8.
    // Cas contraire : 20 unités en 10 jours = 2/j, 180 restantes : 90 jours.
    expect(projectQuota(december({ used: 20, now: utc(2026, 12, 11) }))).toEqual({
      kind: 'steady',
      perDay: 2,
    });
  });

  it('atteinte au plus tôt à la remise à zéro : pas atteinte avant elle', () => {
    // Au 21 décembre, 20 jours écoulés et 400 unités : 20 par jour.
    const now = utc(2026, 12, 21);
    // 200 restantes = 10 jours : le 31 à 00:00, avant le 1er janvier : atteinte.
    expect(projectQuota(december({ used: 400, limit: 600, now }))?.kind).toBe('reach');
    // 400 restantes = 20 jours : le 10 janvier, après la remise à zéro : tient.
    expect(projectQuota(december({ used: 400, limit: 800, now }))?.kind).toBe('steady');
    // 220 restantes = 11 jours : exactement le 1er janvier à 00:00 : pas avant.
    expect(projectQuota(december({ used: 400, limit: 620, now }))?.kind).toBe('steady');
  });

  it('mois de 28 jours : la période de février se lit sur ses 28 jours', () => {
    // Début le 1er février 2027, fin le 1er mars : 14 jours écoulés, 140 unités = 10/j.
    const input: ProjectionInput = {
      used: 140,
      limit: 300,
      creditsRemaining: null,
      periodStart: iso(utc(2027, 2, 1)),
      resetsAt: iso(utc(2027, 3, 1)),
      now: utc(2027, 2, 15),
    };
    // 160 restantes à 10/j = 16 jours : le 3 mars, après la remise à zéro du 1er.
    expect(projectQuota(input)?.kind).toBe('steady');
    // Avec 240 d'allocation : 100 restantes = 10 j : le 25 février.
    expect(projectQuota({ ...input, limit: 240 })).toEqual({
      kind: 'reach',
      perDay: 10,
      reach: { day: 25, sameMonth: true, iso: '2027-02-25' },
      then: 'refused',
    });
  });

  it('mois de 30 et de 31 jours : même calcul, la fin vient de l\'API', () => {
    const base = { used: 150, creditsRemaining: null, now: utc(2026, 11, 16) };
    // Novembre (30 jours), 15 jours écoulés, 10/j. Limite 400 : 250 restantes = 25 j : le 11 décembre, après le 1er.
    expect(
      projectQuota({ ...base, limit: 400, periodStart: iso(utc(2026, 11, 1)), resetsAt: iso(utc(2026, 12, 1)) })?.kind,
    ).toBe('steady');
    // Limite 300 : 150 restantes = 15 j : le 1er décembre à 00:00, pas avant : steady.
    expect(
      projectQuota({ ...base, limit: 300, periodStart: iso(utc(2026, 11, 1)), resetsAt: iso(utc(2026, 12, 1)) })?.kind,
    ).toBe('steady');
    // Limite 290 : 140 restantes = 14 j : le 30 novembre : atteinte avant la remise à zéro.
    expect(
      projectQuota({ ...base, limit: 290, periodStart: iso(utc(2026, 11, 1)), resetsAt: iso(utc(2026, 12, 1)) }),
    ).toMatchObject({ kind: 'reach', reach: { day: 30, iso: '2026-11-30' } });
    // Décembre (31 jours) : la même consommation, la fin est le 1er janvier.
    expect(
      projectQuota({ ...base, now: utc(2026, 12, 16), limit: 300, periodStart: iso(utc(2026, 12, 1)), resetsAt: iso(utc(2027, 1, 1)) }),
    ).toMatchObject({ kind: 'reach', reach: { day: 31, iso: '2026-12-31' } });
  });

  it('anniversaire en fin de mois : un abonnement ancré au 31, période du 31 au 28 février', () => {
    // Début le 31 janvier à 00:00 Zurich (30 janvier 23:00 UTC), fin le 28 février 00:00 Zurich (27, 23:00 UTC).
    const periodStart = '2027-01-30T23:00:00.000Z';
    const resetsAt = '2027-02-27T23:00:00.000Z';
    // Lu le 10 février à midi UTC : 10,54 jours écoulés, 105 unités : environ 10 par jour.
    const now = Date.parse('2027-02-10T12:00:00.000Z');
    const p = projectQuota({ used: 105, limit: 200, creditsRemaining: null, periodStart, resetsAt, now });
    expect(p).toMatchObject({ kind: 'reach', perDay: 10, then: 'refused' });
    // Atteinte vers le 20 février, même mois que la lecture.
    expect(p && p.kind === 'reach' && p.reach).toMatchObject({ sameMonth: true });
    expect(p && p.kind === 'reach' && p.reach.day).toBeGreaterThanOrEqual(19);
    expect(p && p.kind === 'reach' && p.reach.day).toBeLessThanOrEqual(21);
  });

  it('date dans le mois suivant : jour complet (pas de quantième ambigu)', () => {
    // Période ancrée du 15 décembre au 15 janvier ; lue le 28 décembre.
    const p = projectQuota({
      used: 130,
      limit: 200,
      creditsRemaining: null,
      periodStart: iso(utc(2026, 12, 15)),
      resetsAt: iso(utc(2027, 1, 15)),
      now: utc(2026, 12, 28),
    });
    // 13 jours, 10/j, 70 restantes : 7 jours : le 4 janvier.
    expect(p).toMatchObject({ kind: 'reach', reach: { day: 4, sameMonth: false, iso: '2027-01-04' } });
  });
});

describe('projectQuota : ce qui arrive ensuite', () => {
  it('abonnement + pack : les crédits prennent le relais', () => {
    const p = projectQuota(december({ creditsRemaining: 5000, now: utc(2026, 12, 11) }));
    expect(p).toMatchObject({ kind: 'reach', then: 'credits' });
  });

  it('crédits épuisés (solde nul) : refus, comme sans pack', () => {
    const p = projectQuota(december({ creditsRemaining: 0, now: utc(2026, 12, 11) }));
    expect(p).toMatchObject({ kind: 'reach', then: 'refused' });
  });

  it('allocation sur mesure : la même règle, sur son propre plafond', () => {
    const p = projectQuota(december({ used: 3000, limit: 10_000, now: utc(2026, 12, 11) }));
    // 300 par jour, 7000 restants : 23,3 jours : le 3 janvier, après la remise à zéro.
    expect(p).toEqual({ kind: 'steady', perDay: 300 });
    const q = projectQuota(december({ used: 6000, limit: 10_000, now: utc(2026, 12, 11) }));
    // 600 par jour, 4000 restants : 6,7 jours : le 17 décembre.
    expect(q).toMatchObject({ kind: 'reach', perDay: 600, reach: { day: 17 } });
  });
});

describe('resetCondition : jamais de remise à zéro sans condition quand un abonnement peut finir', () => {
  it('abonnement, ancré ou encore au mois civil : phrase de l\'abonnement', () => {
    expect(resetCondition(['pro'], 'subscription')).toBe('subscription');
    expect(resetCondition(['pro'], 'calendar')).toBe('subscription');
    expect(resetCondition(['editor', 'pack'], 'calendar')).toBe('subscription');
    // Un pack ne change rien à une clé abonnée.
    expect(resetCondition(['pro', 'pack'], 'subscription')).toBe('subscription');
    // Une clé collée dont la période est ancrée sur l'abonnement le dit, sans formule.
    expect(resetCondition(null, 'subscription')).toBe('subscription');
  });

  it('formule inconnue ou clé collée sans formule : tournure neutre', () => {
    expect(resetCondition(null, 'calendar')).toBe('unknown');
    expect(resetCondition([], 'calendar')).toBe('unknown');
    expect(resetCondition(['inconnue'], 'calendar')).toBe('unknown');
  });

  it('clé gratuite ou sur mesure, mois civil : sans condition (custom n\'est jamais un abonné vivant)', () => {
    expect(resetCondition(['free'], 'calendar')).toBe('none');
    expect(resetCondition(['free', 'pack'], 'calendar')).toBe('none');
    expect(resetCondition(['custom'], 'calendar')).toBe('none');
  });
});

describe('projectSheet : depuis la fiche de la vue d\'ensemble', () => {
  const key = (over: Record<string, unknown>) => ({
    key_prefix: 'ifk_aaaa1111',
    plan: 'free',
    allowance: { basis: 'monthly', limit: 200, used: 100, remaining: 100 },
    credits: null,
    subscription: null,
    calls_this_month: 100,
    last_call_at: '2026-12-10T10:00:00Z',
    alerts: [],
    resets_at: iso(utc(2027, 1, 1)),
    period_start: iso(utc(2026, 12, 1)),
    resets_on: '2027-01-01',
    renewal_day: null,
    resets_basis: 'calendar',
    alert_settings: null,
    address_proven: true,
    actions: { topup: null, subscribe_pro: null, manage_subscription: null },
    ...over,
  });
  const now = utc(2026, 12, 11);

  it('clé gratuite : rythme et date, remise à zéro sans condition', () => {
    const sheet = sheetFromOverviewKey(key({}), '2026-12');
    expect(sheet && projectSheet(sheet, now)).toMatchObject({
      kind: 'reach',
      perDay: 10,
      then: 'refused',
      condition: 'none',
    });
  });

  it('Pro : conditionnelle ; Pro + pack : les crédits prennent le relais', () => {
    const pro = sheetFromOverviewKey(
      key({ plan: 'pro', allowance: { basis: 'monthly', limit: 10_000, used: 5000, remaining: 5000 } }),
      '2026-12',
    );
    expect(pro && projectSheet(pro, now)).toMatchObject({ kind: 'reach', then: 'refused', condition: 'subscription' });
    const mixed = sheetFromOverviewKey(
      key({
        plan: 'pro+pack',
        allowance: { basis: 'monthly', limit: 10_000, used: 5000, remaining: 5000 },
        credits: { remaining: 900, purchased_total: 1000 },
      }),
      '2026-12',
    );
    expect(mixed && projectSheet(mixed, now)).toMatchObject({ kind: 'reach', then: 'credits' });
  });

  it('pack seul, assiette de vie, sans début de période : rien', () => {
    const pack = sheetFromOverviewKey(
      key({ plan: 'pack', allowance: null, credits: { remaining: 400, purchased_total: 500 } }),
      '2026-12',
    );
    expect(pack && projectSheet(pack, now)).toBeNull();
    const life = sheetFromOverviewKey(
      key({ allowance: { basis: 'lifetime', limit: 200, used: 100, remaining: 100 }, resets_at: null, period_start: null }),
      '2026-12',
    );
    expect(life && projectSheet(life, now)).toBeNull();
    const old = sheetFromOverviewKey(key({ period_start: undefined }), '2026-12');
    expect(old && projectSheet(old, now)).toBeNull();
  });

  it('clé collée : la formule n\'est pas servie, la condition est neutre ; ancrée, celle de l\'abonnement', () => {
    const payload = (over: Record<string, unknown>) =>
      ({
        key_prefix: 'ifk_bbbb2222',
        usage: {
          used: 100,
          limit: 200,
          remaining: 100,
          month: '2026-12',
          basis: 'monthly',
          period_start: iso(utc(2026, 12, 1)),
          resets_at: iso(utc(2027, 1, 1)),
          resets_on: '2027-01-01',
          period_basis: 'calendar',
          ...over,
        },
        report: {},
      }) as unknown as KeyReportPayload;
    const calendar = sheetFromReport(payload({}));
    expect(calendar && projectSheet(calendar, now)).toMatchObject({ kind: 'reach', condition: 'unknown' });
    const anchored = sheetFromReport(payload({ period_basis: 'subscription', renewal_day: 1 }));
    expect(anchored && projectSheet(anchored, now)).toMatchObject({ kind: 'reach', condition: 'subscription' });
  });
});
