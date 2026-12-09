/**
 * La page « IBAN-API Schweiz » montre une réponse réelle de l'API sur l'IBAN
 * d'exemple de la démonstration publique (un ancien code Credit Suisse fusionné
 * dans UBS). Le site ne peut pas importer le code de l'API (règle 4
 * d'`AGENTS.md`) : la réponse tient dans un fichier JSON à côté de la page, et
 * c'est ici, côté API, qu'on la compare à ce que l'API calcule vraiment.
 *
 * Ce test est rejoué par les robots de données (`refresh-ch-clearing.yml` chaque
 * semaine, `refresh-bic.yml` chaque mois) APRÈS la relecture de SIX et AVANT leur
 * commit : il ne doit donc jamais dépendre d'une donnée qu'une mise à jour
 * ordinaire de SIX change (nom, adresse, BIC, liste des QR-IID, rails, `as_of`).
 *
 * Ce qui est comparé, et seulement cela, quand l'API redirige encore l'ancien
 * code 04835 vers l'IID 00230 :
 *   - bank_code_check : `value`, `status`, `match`, `register`, `authoritative` ;
 *   - bic : `basis`, `authoritative`, `source`, `redirected_from` ;
 *   - clearing : `iid`.
 * Ce qui n'est PAS comparé : le nom et l'adresse de l'établissement, le BIC
 * lui-même, `clearing.qr_iid`, `qr_iids`, les rails de paiement, toute date.
 *
 * Quand l'API ne redirige plus ce code, rien n'est comparé et le test passe : la
 * page retire alors l'exemple d'elle-même (`exampleHolds()` de `page-data.ts`),
 * dès que l'export du site (`frontend/data/registers/ch-iid.json`), écrit par le
 * même robot dans le même commit que la base, suit. La page et ce test lisent la
 * même condition : `api.redirected_from` et `api.iid` de l'export d'un côté,
 * `bic.redirected_from` et `clearing.iid` de la réponse de l'autre.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enrichResult } from '../src/lib/enrich.js';
import { validateIBAN } from '../src/lib/iban.js';

const PAGE = join(import.meta.dirname, '..', 'frontend', 'app', '[locale]', 'iban-api-schweiz');

const OLD_IID = '04835';
const NEW_IID = '00230';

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

function only(o: Record<string, unknown> | null, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, o?.[key]]));
}

describe('la page suisse montre ce que l’API répond', () => {
  it('l’exemple est l’IBAN de la démonstration, la date de relevé est un jour', () => {
    expect(shown.request.iban).toBe(shown.answer.iban);
    expect(shown.captured_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('registre SIX, redirection et IID du successeur : les seuls champs stables sont ceux de l’API', () => {
    const r = answer(shown.answer.iban);
    expect(r.valid).toBe(shown.answer.valid);
    // L'API ne redirige plus ce code : la page retire l'exemple, rien à comparer.
    if (r.bic?.redirected_from !== OLD_IID || r.clearing?.iid !== NEW_IID) return;
    const check = ['value', 'status', 'match', 'register', 'authoritative'];
    expect(only(r.bank_code_check, check)).toEqual(only(shown.answer.bank_code_check, check));
    const bic = ['basis', 'authoritative', 'source', 'redirected_from'];
    expect(only(r.bic, bic)).toEqual(only(shown.answer.bic, bic));
    expect(r.clearing?.iid).toBe(shown.answer.clearing.iid);
  });

  it('la page ne montre aucune valeur des registres EPC, servis mais jamais redistribués', () => {
    const text = JSON.stringify(shown);
    expect(text).not.toMatch(
      /vop_participant|vop_register_status|register_source|register_as_of|bank_reachability/,
    );
    expect(text).not.toMatch(/"sepa"|"lei"|GLEIF/);
  });
});
