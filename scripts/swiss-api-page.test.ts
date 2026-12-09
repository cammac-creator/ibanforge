/**
 * La page « IBAN-API Schweiz » montre une réponse réelle de l'API sur l'IBAN
 * d'exemple de la démonstration publique (un ancien code Credit Suisse fusionné
 * dans UBS). Le site ne peut pas importer le code de l'API (règle 4
 * d'`AGENTS.md`) : la réponse tient dans un fichier JSON à côté de la page, et
 * c'est ici, côté API, qu'on la compare à ce que l'API calcule vraiment.
 *
 * Seuls les champs stables sont comparés : les dates de lecture (`as_of`) avancent
 * à chaque relecture hebdomadaire du registre SIX. Si SIX ne redirige plus ce
 * code, la page retire l'exemple d'elle-même (`swissExample()`) et ce test passe
 * sans rien comparer : un robot de données ne rend jamais `main` rouge pour cela.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enrichResult } from '../src/lib/enrich.js';
import { validateIBAN } from '../src/lib/iban.js';

const PAGE = join(import.meta.dirname, '..', 'frontend', 'app', '[locale]', 'iban-api-schweiz');

interface Shown {
  captured_on: string;
  request: { iban: string };
  answer: {
    iban: string;
    valid: boolean;
    bank_code_check: Record<string, unknown>;
    bic: Record<string, unknown>;
    clearing: Record<string, unknown>;
  };
}

interface Answer {
  valid: boolean;
  bank_code_check: Record<string, unknown>;
  bic: Record<string, unknown> | null;
  clearing: Record<string, unknown> | null;
  sepa: Record<string, unknown>;
}

const shown = JSON.parse(readFileSync(join(PAGE, 'swiss-example.json'), 'utf8')) as Shown;

function answer(iban: string): Answer {
  const result = validateIBAN(iban);
  enrichResult(result);
  return result as unknown as Answer;
}

/** Les dates de lecture changent à chaque passage du robot : jamais comparées. */
function stable(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([key]) => key !== 'as_of'));
}

describe('la page suisse montre ce que l’API répond', () => {
  it('l’exemple est l’IBAN de la démonstration, la date de relevé est un jour', () => {
    expect(shown.request.iban).toBe(shown.answer.iban);
    expect(shown.captured_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('registre SIX, BIC, redirection et rails : les champs stables sont ceux de l’API', () => {
    const r = answer(shown.answer.iban);
    expect(r.valid).toBe(shown.answer.valid);
    // Le registre ne redirige plus ce code : la page retire l'exemple, rien à comparer.
    if (r.bic?.redirected_from !== '04835') return;
    expect(r.bank_code_check).toMatchObject(stable(shown.answer.bank_code_check));
    expect(r.bic).toMatchObject(stable(shown.answer.bic));
    expect(r.clearing).toMatchObject(shown.answer.clearing);
  });

  it('la page ne montre aucune valeur des registres EPC, servis mais jamais redistribués', () => {
    const text = JSON.stringify(shown);
    expect(text).not.toMatch(
      /vop_participant|vop_register_status|register_source|register_as_of|bank_reachability/,
    );
    expect(text).not.toMatch(/"sepa"|"lei"|GLEIF/);
  });
});
