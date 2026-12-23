import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import catalogue from "@/data/onboarding.json"
import en from "@/messages/en.json"
import fr from "@/messages/fr.json"
import de from "@/messages/de.json"
import { formatDayWords } from "@/lib/date-words"
import { ENDPOINTS, PRO_MONTHLY_PRICE, PRO_MONTHLY_UNITS } from "@/lib/pricing-estimate"
import sitemap from "../../sitemap"
import type { AlternativesCopy, AlternativesLocale } from "./copy"
import { COPY_DE } from "./copy-de"
import { COPY_EN } from "./copy-en"
import { COPY_FR } from "./copy-fr"
import {
  ALTERNATIVES_PATH,
  alternativesCopy,
  alternativesJsonLd,
  indexMetadata,
  jsonLdScript,
  vendorMetadata,
  vendorPath,
} from "./page-data"
import { afterSnippets, beforeSnippets, IBANFORGE_URL, OPENIBAN_URL } from "./migration-snippets"
import { READ_ON, VENDORS, VENDOR_SLUGS, vendorReadOn, type VendorSlug } from "./vendors"

const LOCALES: AlternativesLocale[] = ["en", "fr", "de"]
const RAW: Record<AlternativesLocale, AlternativesCopy> = { en: COPY_EN, fr: COPY_FR, de: COPY_DE }
const FRONTEND = process.cwd()
const REPO = resolve(FRONTEND, "..")

const url = (locale: AlternativesLocale, path: string) =>
  `https://ibanforge.com${locale === "en" ? "" : `/${locale}`}${path}`

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === "object") return Object.values(value).flatMap(strings)
  return []
}

/** The word each language puts next to a provider's name in a search. */
const ALTERNATIVE: Record<AlternativesLocale, RegExp> = {
  en: /alternative/i,
  fr: /Alternative/,
  de: /Alternative/,
}

describe("les pages « alternative » : métadonnées", () => {
  for (const locale of LOCALES) {
    it.each(VENDOR_SLUGS)(`${locale} : %s porte le nom du fournisseur et le mot cherché`, (slug) => {
      const meta = vendorMetadata(locale, slug)
      const title = String(meta.title)
      expect(title).toContain(VENDORS[slug].name)
      expect(title).toMatch(ALTERNATIVE[locale])
      expect(title).not.toContain("IBANforge")
      expect(title.length).toBeLessThanOrEqual(62)
      const description = String(meta.description)
      expect(description).toContain(VENDORS[slug].name)
      expect(description.length).toBeLessThanOrEqual(170)
      expect(description.length).toBeGreaterThan(80)
      expect(meta.alternates?.canonical).toBe(url(locale, vendorPath(slug)))
      expect(meta.alternates?.languages).toEqual({
        en: url("en", vendorPath(slug)),
        fr: url("fr", vendorPath(slug)),
        de: url("de", vendorPath(slug)),
        "x-default": url("en", vendorPath(slug)),
      })
      const og = meta.openGraph as { url?: string; locale?: string; images?: Array<{ url: string }> }
      expect(og.url).toBe(url(locale, vendorPath(slug)))
      expect(og.locale).toBe({ en: "en_US", fr: "fr_FR", de: "de_DE" }[locale])
      expect(og.images?.[0]?.url).toMatch(/^https:\/\/ibanforge\.com\/.*og\?v=/)
    })
  }

  it.each(LOCALES)("%s : l'index, sa canonical et son hreflang", (locale) => {
    const meta = indexMetadata(locale)
    expect(meta.alternates?.canonical).toBe(url(locale, ALTERNATIVES_PATH))
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual(["en", "fr", "de", "x-default"])
    for (const slug of VENDOR_SLUGS) expect(String(meta.title)).toContain(VENDORS[slug].name)
  })

  it("le plan du site liste l'index et chaque page, dans les trois langues", () => {
    const urls = sitemap().map((e) => e.url)
    for (const locale of LOCALES) {
      expect(urls).toContain(url(locale, ALTERNATIVES_PATH))
      for (const slug of VENDOR_SLUGS) expect(urls).toContain(url(locale, vendorPath(slug)))
    }
  })
})

describe("les données structurées ne notent jamais un concurrent", () => {
  it.each(LOCALES)("%s : une WebPage et son fil d'Ariane, rien d'autre", (locale) => {
    for (const slug of [...VENDOR_SLUGS, null] as Array<VendorSlug | null>) {
      const script = jsonLdScript(alternativesJsonLd(locale, slug))
      expect(script).not.toContain("<")
      expect(script).not.toMatch(/Product|Review|Rating|Offer/)
      const ld = JSON.parse(script) as { "@graph": Array<Record<string, unknown>> }
      expect(ld["@graph"].map((n) => n["@type"])).toEqual(["WebPage", "BreadcrumbList"])
    }
  })
})

describe("les faits sur les fournisseurs", () => {
  it("sont datés du jour de la relecture que /compare cite aussi", () => {
    expect(READ_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(en.compare.footnote).toContain(formatDayWords(READ_ON, "en"))
    for (const locale of LOCALES) {
      const copy = alternativesCopy(locale)
      expect(copy.labels.readOn).toContain(formatDayWords(READ_ON, locale))
      expect(copy.labels.sources).toContain(formatDayWords(READ_ON, locale))
    }
  })

  it("une relecture plus récente date la page de ce fournisseur, et la note de /compare", () => {
    // AbstractAPI relu le 09.11.2026, les autres gardent READ_ON.
    for (const slug of VENDOR_SLUGS) {
      const day = vendorReadOn(slug)
      expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(day >= READ_ON, slug).toBe(true)
      for (const locale of LOCALES) {
        const copy = alternativesCopy(locale, slug)
        expect(copy.labels.readOn, `${locale} ${slug}`).toContain(formatDayWords(day, locale))
        expect(copy.labels.sources, `${locale} ${slug}`).toContain(formatDayWords(day, locale))
      }
    }
    expect(vendorReadOn("abstractapi")).toBe("2026-11-09")
    expect(vendorReadOn("ibanapi")).toBe(READ_ON)
    const messages = { en, fr, de }
    for (const locale of LOCALES) {
      const day = formatDayWords(vendorReadOn("abstractapi"), locale)
      expect(messages[locale].compare.footnote, locale).toContain(day)
      expect(messages[locale].compare.footnote, locale).toContain(formatDayWords(READ_ON, locale))
    }
  })

  it("llms.txt annonce la comparaison avec la date et le nombre de services de la page", () => {
    // La ligne est recopiée à la main dans deux fichiers : elle suit la page, ou l'essai rougit.
    const description = en.compare.meta.description
    const told = description.slice(0, description.indexOf(":"))
    expect(told).toMatch(/ten services.*\d{1,2} \w+ \d{4}$/)
    expect(en.compare.answer.rows).toHaveLength(10)
    for (const file of ["llms.txt", "llms-full.txt"]) {
      const text = readFileSync(resolve(FRONTEND, "public", file), "utf8")
      expect(text, file).toContain(`- ${told}: https://ibanforge.com/compare?src=llms`)
    }
  })

  it("renvoient chacun à ses sources publiques, en https", () => {
    for (const slug of VENDOR_SLUGS) {
      expect(VENDORS[slug].sources.length).toBeGreaterThan(0)
      for (const s of VENDORS[slug].sources) expect(s.url).toMatch(/^https:\/\//)
    }
  })

  it("n'affirment jamais une absence chez un autre (une page muette ne prouve rien)", () => {
    const absence =
      /\b(lacks?|does not (offer|support|have|provide)|doesn't|no MCP|without MCP|n'a pas|ne propose pas|ne fournit pas|bietet kein|hat kein|fehlt)\b/i
    for (const locale of LOCALES) {
      for (const slug of VENDOR_SLUGS) {
        const v = RAW[locale].vendors[slug]
        const found = [...v.strengths, ...v.prices, v.summary, v.lead].filter((s) => absence.test(s))
        expect(found, `${locale} ${slug}`).toEqual([])
      }
    }
  })

  it("gardent la même forme dans les trois langues", () => {
    const shape = (c: AlternativesCopy) =>
      VENDOR_SLUGS.map((slug) => ({
        slug,
        strengths: c.vendors[slug].strengths.length,
        prices: c.vendors[slug].prices.length,
        betterFor: c.vendors[slug].betterFor.length,
        note: Boolean(c.vendors[slug].note),
        calculation: Boolean(c.vendors[slug].calculation),
        migration: (() => {
          const m = c.vendors[slug].migration
          return m
            ? {
                status: m.status.length,
                others: m.others.length,
                forWho: m.forWho.length,
                requestRows: m.requestRows.length,
                fieldsRows: m.fieldsRows.length,
                differences: m.differences.length,
                // The field names of the table are the same in each language.
                fields: m.fieldsRows.map((r) => `${r[0].split(" ")[0]}|${r[1].split(/[ ,;]/)[0]}`),
              }
            : null
        })(),
        // Every figure of a price list appears in each language.
        figures: c.vendors[slug].prices.map((p) => (p.match(/\d+/g) ?? []).join("").length),
      }))
    expect(shape(COPY_FR)).toEqual(shape(COPY_EN))
    expect(shape(COPY_DE)).toEqual(shape(COPY_EN))
  })
})

describe("les prix d'IBANforge suivent ceux que l'API applique", () => {
  const group = (n: number, locale: AlternativesLocale) =>
    String(n).replace(/\B(?=(\d{3})+(?!\d))/g, { en: ",", fr: " ", de: "." }[locale])
  const usd = (amount: string, locale: AlternativesLocale) =>
    locale === "en" ? `$${amount}` : `${amount.replace(".", ",")} $`

  it.each(LOCALES)("%s : Pro, les packs et x402", (locale) => {
    const [pro, packs, x402] = RAW[locale].ours.paid
    expect(pro).toContain(usd(String(PRO_MONTHLY_PRICE), locale))
    expect(pro).toContain(group(PRO_MONTHLY_UNITS, locale))
    const links = readFileSync(resolve(REPO, "src/lib/payment-links.ts"), "utf8")
    const offers = [...links.matchAll(/\{ slug: '(\w+)', credits: (\d+), priceUsd: (\d+) \}/g)]
    expect(offers.length).toBe(3)
    for (const [, , credits, price] of offers) {
      expect(packs).toContain(group(Number(credits), locale))
      expect(packs).toContain(usd(price, locale))
    }
    const cost = (key: string) => ENDPOINTS.find((e) => e.key === key)!.cost
    expect(x402).toContain(usd(String(cost("validate")), locale))
    expect(x402).toContain(usd(String(cost("batch")), locale))
  })

  it.each(LOCALES)("%s : les portes gratuites, une phrase chacune", (locale) => {
    const [trial, key] = RAW[locale].ours.free
    expect(trial).toContain(`${catalogue.restTrialWeekly} `)
    expect(key).toContain(`${catalogue.claimedMonthly} `)
    // The trial's figure and the key's never share a sentence.
    expect(key).not.toMatch(new RegExp(`(?<![\\d.,])${catalogue.restTrialWeekly}(?![\\d.,])`))
    const trialLine = RAW[locale].ours.items.find((s) => s.includes("POST /v1/iban/validate"))
    expect(trialLine).toContain(`${catalogue.restTrialWeekly} `)
  })

  it.each(LOCALES)("%s : les calculs reprennent les prix des packs", (locale) => {
    const v = RAW[locale].vendors
    expect(v.ibanapi.calculation).toContain(usd("8", locale))
    expect(v["iban-com"].calculation).toContain(usd("8", locale))
    expect(v.abstractapi.calculation).toContain(usd("20", locale))
    // A free service has no amount to set against ours: none is invented.
    expect(v.openiban.calculation).toBeUndefined()
  })
})

describe("les liens", () => {
  it.each(["compare", "iban-validation-api", "playground", "pricing", "alternatives", "alternatives/[vendor]"])(
    "la page %s existe",
    (route) => {
      expect(existsSync(resolve(FRONTEND, `app/[locale]/${route}/page.tsx`))).toBe(true)
    },
  )

  it("aucun gabarit ne reste non rempli, hors {name} que la page remplit", () => {
    for (const locale of LOCALES) {
      const left = strings(alternativesCopy(locale)).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))
      expect(new Set(left), locale).toEqual(new Set(["name"]))
    }
  })

  it("s'écrivent sans tiret long", () => {
    for (const locale of LOCALES) expect(strings(RAW[locale]).filter((s) => s.includes("—")), locale).toEqual([])
  })
})

describe("openiban : des faits relus, datés, sans jugement de performance", () => {
  const RAWS = LOCALES.map((l) => [l, RAW[l].vendors.openiban] as const)

  it("est relue le 03.12.2026, et /compare le dit dans les trois langues", () => {
    expect(vendorReadOn("openiban")).toBe("2026-12-03")
    const messages = { en, fr, de }
    for (const locale of LOCALES) {
      expect(messages[locale].compare.footnote, locale).toContain(formatDayWords("2026-12-03", locale))
      const copy = alternativesCopy(locale, "openiban")
      expect(copy.labels.sources, locale).toContain(formatDayWords("2026-12-03", locale))
      expect(copy.vendors.openiban.migration?.statusHeading, locale).toContain(formatDayWords("2026-12-03", locale))
    }
  })

  it.each(LOCALES)("%s : les dates relues sont celles des sources (archivage, dernier commit, notes de la page)", (locale) => {
    const status = (alternativesCopy(locale, "openiban").vendors.openiban.migration?.status ?? []).join(" ")
    const days = {
      en: ["25 July 2019", "24 January 2018", "20 June 2024", "5 August 2019"],
      fr: ["25 juillet 2019", "24 janvier 2018", "20 juin 2024", "5 août 2019"],
      de: ["25. Juli 2019", "24. Januar 2018", "20. Juni 2024", "5. August 2019"],
    }[locale]
    for (const day of days) expect(status, day).toContain(day)
    expect(status).toContain("apilayer/goiban-service")
    expect(status).toContain("Openiban is going to be revived, stay tuned!")
  })

  it("renvoie à ses sources : le site, le dépôt, son README et la page du remplaçant cité", () => {
    const urls = VENDORS.openiban.sources.map((x) => x.url)
    expect(urls).toEqual([
      "https://openiban.com/",
      "https://github.com/apilayer/goiban-service",
      "https://github.com/apilayer/goiban-service/blob/master/README.md",
      "https://iban.pizza/",
    ])
  })

  it.each(LOCALES)("%s : la non-affiliation est dite, et le nom n'est ni un titre de produit ni une offre", (locale) => {
    const v = RAW[locale].vendors.openiban
    expect(v.note).toContain("openiban")
    expect(v.note).toContain("apilayer")
    // The name appears in a page title only to say whose page it is, never as a name of ours.
    expect(RAW[locale].ours.heading).not.toMatch(/openiban/i)
    for (const line of [...RAW[locale].ours.items, ...RAW[locale].ours.free, ...RAW[locale].ours.paid]) {
      expect(line).not.toMatch(/openiban/i)
    }
  })

  it("ne dit jamais qu'il est lent, en panne ou limité, ni qu'il rejette tel IBAN (rien de cela n'est mesuré)", () => {
    const judgement =
      /\b(slow|slower|fast|faster|outage|broken|unreliable|abandoned|dead|rejects?|rejected|rate[- ]limited|lent|plus lent|en panne|rejette|abandonné|langsam|Ausfall|lehnt|abgelehnt|aufgegeben)\b/i
    for (const [locale, v] of RAWS) {
      const found = strings(v).filter((x) => judgement.test(x))
      expect(found, locale).toEqual([])
    }
  })

  it("ne contient aucun chiffre d'activité ni prix tapé à la main hors des dates de lecture", () => {
    for (const [locale, v] of RAWS) {
      const m = v.migration!
      const free = [...m.forWho, ...m.differences, ...m.fieldsRows.flat(), ...m.requestRows.flat(), m.snippetsNote, m.coverageIntro]
      for (const line of free) expect(line, `${locale}: ${line}`).not.toMatch(/\b\d{2,}\b/)
    }
  })

  it("le tableau des champs ne nomme que des champs qui existent dans la réponse de l'API", () => {
    const openapi = readFileSync(resolve(REPO, "src/routes/openapi.ts"), "utf8")
    const types = readFileSync(resolve(REPO, "src/types.ts"), "utf8")
    const known = (field: string) => openapi.includes(field) || types.includes(field)
    for (const row of RAW.en.vendors.openiban.migration!.fieldsRows) {
      for (const cell of [row[1]]) {
        for (const name of cell.split(/ and |, |; /).map((x) => x.trim())) {
          const leaf = name.split(".").pop()!
          expect(known(leaf), `${name} -> ${leaf}`).toBe(true)
        }
      }
    }
  })

  it("dit que la clé reste côté serveur parce que l'API ne répond qu'à une liste d'origines (réglage lu dans src/app.ts)", () => {
    const app = readFileSync(resolve(REPO, "src/app.ts"), "utf8")
    // The two facts the sentence rests on: production refuses a wildcard, and a foreign origin is answered with the configured one.
    expect(app).toContain("In production, CORS_ORIGIN must be set to an explicit comma-separated list (no wildcard).")
    expect(app).toContain("return configuredOrigins.includes(origin) ? origin : configuredOrigins[0];")
    for (const locale of LOCALES) {
      const first = RAW[locale].vendors.openiban.migration!.differences[0]
      expect(first, locale).toMatch(/CORS|origin|Origin|Ursprung|Ursprünge|origines/)
    }
  })

  it("les extraits avant et après : l'appel documenté par openiban, puis le POST avec YOUR_API_KEY, dans quatre langages", () => {
    expect(OPENIBAN_URL).toBe("https://openiban.com/validate/DE89370400440532013000?getBIC=true&validateBankCode=true")
    expect(IBANFORGE_URL).toBe("https://api.ibanforge.com/v1/iban/validate")
    expect(beforeSnippets().map((x) => x.key)).toEqual(["curl", "node", "python", "php"])
    expect(afterSnippets().map((x) => x.key)).toEqual(["curl", "node", "python", "php"])
    for (const x of beforeSnippets()) {
      expect(x.code, x.key).toContain("openiban.com/validate/")
      expect(x.code, x.key).not.toContain("YOUR_API_KEY")
    }
    for (const x of afterSnippets()) {
      expect(x.code, x.key).toContain("YOUR_API_KEY")
      expect(x.code, x.key).toContain("/v1/iban/validate")
      expect(x.code, x.key).toContain("Authorization")
    }
  })

  it("renvoie vers la page Pays-Bas de la documentation, dans les trois langues", () => {
    for (const locale of LOCALES) {
      expect(existsSync(resolve(FRONTEND, `content/${locale}/docs/nl-bank-codes.mdx`)), locale).toBe(true)
    }
  })
})
