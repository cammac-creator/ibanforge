import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KEYLESS_UNMETERED_TOOLS } from './inventory.js';

/**
 * The MCP guide, in three languages, and the README said that a free tool
 * still drew on the keyless allowance of hosted `/mcp`. It does not
 * (`KEYLESS_UNMETERED_TOOLS`). These sentences are written by hand.
 */
const read = (path: string): string =>
  readFileSync(join(import.meta.dirname, '..', '..', path), 'utf8').replace(/\s+/g, ' ');

const CASES = [
  {
    path: 'frontend/content/en/docs/mcp.mdx',
    wrong: /still consumes the free allowance/i,
    right: 'is not counted against the free allowance',
  },
  {
    path: 'frontend/content/fr/docs/mcp.mdx',
    wrong: /consomme néanmoins l’allocation/i,
    right: 'n’est pas décompté de l’allocation gratuite',
  },
  {
    path: 'frontend/content/de/docs/mcp.mdx',
    wrong: /verbraucht dieses Tool dennoch/i,
    right: 'nicht auf das kostenlose Kontingent angerechnet',
  },
  {
    path: 'README.md',
    wrong: /still draws one unit/i,
    right: 'are not counted in the keyless allowance',
  },
];

describe('what the guides say of the free tools on hosted /mcp', () => {
  it('describes a tool that is indeed left out of the keyless count', () => {
    expect(KEYLESS_UNMETERED_TOOLS.has('validate_payment_reference')).toBe(true);
  });

  it.each(CASES)('$path says the call costs nothing', ({ path, wrong, right }) => {
    const text = read(path);
    expect(text).not.toMatch(wrong);
    expect(text).toContain(right);
  });
});
