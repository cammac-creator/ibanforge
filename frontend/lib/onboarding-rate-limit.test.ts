import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

// Le guide de démarrage dit la limite de débit dite aussi par la page des erreurs (100 par minute et par adresse IP).
const LANGS = [
  { lang: "en", prefix: "/docs", phrase: "100 requests in one minute from the same IP address" },
  { lang: "fr", prefix: "/fr/docs", phrase: "100 requêtes en une minute depuis la même adresse IP" },
  { lang: "de", prefix: "/de/docs", phrase: "100 Anfragen in einer Minute von derselben IP-Adresse" },
]

describe("guide de démarrage : limite de débit", () => {
  for (const { lang, prefix, phrase } of LANGS) {
    it(`${lang} : la limite, le lot de 100 et le lien vers les erreurs`, () => {
      const guide = readFileSync(resolve(__dirname, `../content/${lang}/docs/onboarding.mdx`), "utf8")
      const errors = readFileSync(resolve(__dirname, `../content/${lang}/docs/errors.mdx`), "utf8")
      expect(guide).toContain(phrase)
      expect(errors).toContain(phrase)
      expect(guide).toContain("POST /v1/iban/batch")
      expect(guide).toContain(`](${prefix}/errors)`)
    })
  }
})
