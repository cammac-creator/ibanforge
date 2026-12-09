import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const root = join(__dirname, "..")

describe("calculateur de prix : total annoncé aux lecteurs d'écran", () => {
  for (const locale of ["en", "fr", "de"]) {
    it(`le message d'annonce existe en ${locale} avec ses deux valeurs`, () => {
      const m = JSON.parse(readFileSync(join(root, "messages", `${locale}.json`), "utf8"))
      const text: string = m.pricing.calculator.summary.announce
      expect(text).toContain("{total}")
      expect(text).toContain("{units}")
    })
  }

  it("la région d'annonce est polie, atomique et masquée à l'écran", () => {
    const src = readFileSync(join(root, "app/[locale]/pricing/calculator.tsx"), "utf8")
    expect(src).toMatch(/className="sr-only" role="status" aria-live="polite" aria-atomic="true"/)
    expect(src).toContain('t("summary.announce"')
  })
})
