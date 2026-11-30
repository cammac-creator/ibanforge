/**
 * Garde : la réponse d'exemple que `frontend/data/countries.json` affiche pour le Kosovo et le
 * Brésil est celle que l'API donne aujourd'hui (validation + enrichissement réels). Une clé
 * corrigée de la carte sans régénération du fichier (`npm run pages:export-countries`) fait
 * échouer ce test, comme la réponse du Kosovo restée sur « absent » après l'ajout de `XK:12`.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_IBANS } from './countries.js';
import { enrichResult } from './enrich.js';
import { validateIBAN } from './iban.js';

const here = dirname(fileURLToPath(import.meta.url));
const file = JSON.parse(
  readFileSync(resolve(here, '../../frontend/data/countries.json'), 'utf8'),
) as {
  countries: Record<
    string,
    {
      fields: { name: string; spec: string }[];
      api: {
        bic: { code: string } | null;
        bank_code_check: { status: string; value: string } | null;
      };
    }
  >;
};

describe.each(['XK', 'BR'])('exemple de %s dans countries.json', (cc) => {
  it("suit la réponse réelle de l'API", () => {
    const result = validateIBAN(EXAMPLE_IBANS[cc]!);
    enrichResult(result);
    const page = file.countries[cc]!.api;
    expect(page.bic?.code ?? null).toBe(result.bic?.code ?? null);
    expect(page.bank_code_check?.status).toBe(result.bank_code_check?.status);
    expect(page.bank_code_check?.value).toBe(result.bank_code_check?.value);
  });
});

it('le Kosovo répond le BIC de NLB pour le code 12 et le Brésil décrit son code de banque en 8!c', () => {
  expect(file.countries.XK!.api.bic?.code).toBe('NLPRXKPR');
  expect(file.countries.BR!.fields.find((f) => f.name === 'bank_code')?.spec).toBe('8!c');
});
