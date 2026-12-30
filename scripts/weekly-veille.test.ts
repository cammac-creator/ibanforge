import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { conversionSection, getJSON, statsSection, weekly } from './weekly-veille.js';
import type { BusinessSummary } from './weekly-veille.js';

type Row = Parameters<typeof weekly>[0][number];

/** Flat synthetic week; this repo is public and carries no real figure. */
function days(counts: number[], startDay = 1): Row[] {
  return counts.map((total, i) => ({
    date: `2026-03-${String(startDay + i).padStart(2, '0')}`,
    iban_validate: 0,
    iban_batch: 0,
    bic_lookup: 0,
    revenue_usdc: 0,
    revenue_attempted_usdc: 0,
    total_requests: total,
    s2xx: total,
    s4xx: 0,
    s5xx: 0,
  }));
}

describe('the comparison window', () => {
  // The defect this file exists for: /stats/history used to return 8 rows, so
  // slice(-14,-7) left ONE day standing in for a week and a flat week was
  // published as a jump of several hundred percent.
  it('refuses to print a delta when the previous window is a single day', () => {
    const w = weekly(days(Array(8).fill(1000)));
    expect(w.comparable).toBe(false);
    expect(w.reqDelta).toContain('fenêtre incomplète');
    expect(w.reqDelta).toContain('1/7');
    expect(w.reqDelta).not.toMatch(/%/);
  });

  it('does not let a short window inflate the number either', () => {
    // 7 days at 1000 against a single day at 1000 would read as +600%.
    const w = weekly(days(Array(8).fill(1000)));
    expect(w.req).toBe(7000);
    expect(w.reqDelta).not.toContain('600');
  });

  it('compares seven against seven once the history is long enough', () => {
    const w = weekly([...days(Array(7).fill(1000), 1), ...days(Array(7).fill(2000), 8)]);
    expect(w.comparable).toBe(true);
    expect(w.req).toBe(14000);
    expect(w.reqDelta).toBe('+100%');
  });

  it('reports a real drop as a drop', () => {
    const w = weekly([...days(Array(7).fill(2000), 1), ...days(Array(7).fill(1000), 8)]);
    expect(w.reqDelta).toBe('-50%');
  });

  it('says how many days it actually summed', () => {
    expect(weekly(days(Array(14).fill(10))).days).toBe(7);
  });
});

const emptyStats = { total_requests: 0, requests_today: 0, requests_by_path: [] };

describe('the revenue line', () => {
  it('never implies an amount is external when the split is not configured', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), null, {
      total_received_usdc: 0.226,
      internal_payers_configured: false,
    });
    expect(out).toContain('part de nos tests non départagée');
  });

  it('separates our own test settlements when the split is configured', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), null, {
      total_received_usdc: 0.2,
      internal_payers_configured: true,
      received_internal_usdc: 0.08,
      received_external_usdc: 0.12,
    });
    expect(out).toContain('de nos propres tests');
    expect(out).toContain('externe réel : $0.120');
  });

  it('says the on-chain figure is missing rather than printing nothing', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), null, null);
    expect(out).toContain('on-chain non mesuré');
  });
});

const summary = {
  window_days: 7,
  credits: {
    sold_credits: 6000,
    sold_usd: 25,
    sold_usd_is_estimate: false,
    sold_usd_deduced_accounts: 0,
    consumed_credits: 300,
    consumption_pct: 5,
    paying_accounts: 2,
    idle_accounts: 1,
    accounts: [
      {
        key_prefix: 'ifk_a',
        domain: 'alpha.example.net',
        sold: 5000,
        consumed: 298,
        pct: 6,
        usd: 21,
        amount_source: 'measured',
      },
      {
        key_prefix: 'ifk_b',
        domain: 'beta.example.net',
        sold: 1000,
        consumed: 2,
        pct: 0.2,
        usd: 4,
        amount_source: 'measured',
      },
    ],
    accounts_omitted: 0,
  },
  keys: { total: 20, external: 14, never_called: 4, active_this_month: 5, at_cap_this_month: 1 },
  steady_unpaid: [
    {
      key_prefix: 'ifk_s',
      domain: 'gamma.example.net',
      months_active: 4,
      used_this_month: 44,
      used_all_time: 210,
    },
  ],
  steady_unpaid_omitted: 0,
  clients: { distinct: 2, active_days: 3, top_share_pct: 88 },
  traffic: {
    total: 1000,
    payment_required: 300,
    errors: 42,
    error_pct: 4.2,
    discovery: 310,
    discovery_pct: 31,
  },
} satisfies BusinessSummary;

describe('the conversion block', () => {
  it('leads with what was sold against what was consumed', () => {
    const out = conversionSection(summary);
    // The thousands separator is whatever fr-CH gives this ICU build; the
    // figures are what matter.
    expect(out).toMatch(/Crédits vendus : 6.?000 \(\$25\)/);
    expect(out).toContain('consommés : 300 (5%)');
    expect(out).toContain('1 pack(s) jamais ouvert(s)');
  });

  it('names the steady unpaid user the daily radar cannot see', () => {
    const out = conversionSection(summary);
    expect(out).toContain('gamma.example.net');
    expect(out).toContain("4 mois d'affilée");
  });

  it('identifies accounts by prefix and domain, never by address', () => {
    expect(conversionSection(summary)).not.toContain('@');
  });

  it('says so plainly when the endpoint is down', () => {
    expect(conversionSection(null)).toContain('indisponible');
  });

  it('reports a daily radar that has gone silent', () => {
    // A stopped scheduler reads exactly like a quiet week. It must not.
    const out = conversionSection({
      ...summary,
      radar: { last_run_at: '2026-03-01T00:00:00Z', hours_since: 300, stale: true },
    });
    expect(out).toContain('Radar quotidien MUET');
    expect(out).toContain('300 h');
  });

  it('stays quiet about the radar while it is running', () => {
    const out = conversionSection({
      ...summary,
      radar: { last_run_at: '2026-03-01T00:00:00Z', hours_since: 12, stale: false },
    });
    expect(out).not.toContain('MUET');
  });
});

describe('the traffic block', () => {
  it('keeps 402 out of the error line and names it for what it is', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), summary, null);
    expect(out).toContain('Erreurs hors 402 : 4.2%');
    expect(out).toContain('402 émis : 300');
  });

  it('shows how concentrated the week was', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), summary, null);
    expect(out).toContain('Clients authentifiés : 2 sur 3 jour(s) actif(s)');
    expect(out).toContain('88% des appels par un seul');
  });

  it('does not attribute billed operations to the authenticated-client count', () => {
    // Billed operations come from the daily stats and count units; the client
    // figures come from the request log and count calls. Putting them on one
    // line would claim those clients made those operations.
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), summary, null);
    const paidLine = out.split('\n').find((l) => l.includes('Appels payants'));
    expect(paidLine).toBeDefined();
    expect(paidLine).not.toContain('client');
  });

  it('separates catalog reads from real API traffic', () => {
    const out = statsSection(emptyStats, weekly(days(Array(14).fill(10))), summary, null);
    expect(out).toContain('Découverte (catalogues, MCP) : 31%');
  });
});

// Décision du 11.11.2026 : plus aucune dépense Anthropic dans la veille. Si la clé
// revenait, un épuisement de crédits redeviendrait un run vert qui ne mesure rien.
describe('veille sans clé payante', () => {
  it('ni le script ni le workflow ne lisent ANTHROPIC_API_KEY', () => {
    const script = readFileSync(new URL('./weekly-veille.ts', import.meta.url), 'utf8');
    const workflow = readFileSync(
      new URL('../.github/workflows/weekly-veille.yml', import.meta.url),
      'utf8',
    );
    expect(script).not.toMatch(/ANTHROPIC_API_KEY|api\.anthropic\.com/);
    expect(workflow).not.toMatch(/ANTHROPIC_API_KEY/);
  });

  it('la mesure reco-IA, payante, ne tourne plus seule', () => {
    const reco = readFileSync(
      new URL('../.github/workflows/weekly-reco-baseline.yml', import.meta.url),
      'utf8',
    );
    expect(reco).not.toMatch(/^\s*schedule:/m);
  });
});

describe('une lecture lente ne prive plus de rapport', () => {
  const answer = (status: number): Response => new Response('{"ok":true}', { status });

  it('rejoue une fois après un échec', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(answer(200));
    expect(await getJSON('/stats', 1000, 1, f)).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('abandonne au second échec, avec la route et le statut', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const f = vi.fn().mockImplementation(async () => answer(502));
    await expect(getJSON('/stats', 1000, 1, f)).rejects.toThrow('GET /stats → HTTP 502');
    expect(f).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
