import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { calendarYears } from "@/lib/clearing-calendar"
import { PAGE_TEMPLATES } from "@/lib/page-template"
import { chIidFile } from "@/lib/registers"
import { SUPPORTED_COUNTRIES } from "@/lib/landing-stats"
import sitemap from "../../sitemap"
import type { SwissApiCopy, SwissApiLocale } from "./copy"
import { COPY_DE } from "./copy-de"
import { COPY_EN } from "./copy-en"
import { COPY_FR } from "./copy-fr"
import { COPY_DE as COPY_DE_GERMAN } from "../iban-api-deutschland/copy-de"
import { COPY_EN as COPY_EN_GERMAN } from "../iban-api-deutschland/copy-en"
import { COPY_FR as COPY_FR_GERMAN } from "../iban-api-deutschland/copy-fr"
import captured from "./swiss-example.json"
import {
  calendarYear,
  curlExample,
  DEMO_URL,
  exampleHolds,
  SIX_READ_ON,
  SIX_RETIREMENT_PATH,
  SWISS_API_PATH,
  SWISS_EXAMPLE_IBAN,
  SWISS_IBAN_ARTICLE_PATH,
  swissApiCopy,
  swissApiJsonLd,
  swissApiMetadata,
  swissExample,
  VOP_SWITZERLAND_PATH,
  jsonLdScript,
} from "./page-data"

const LOCALES: SwissApiLocale[] = ["en", "fr", "de"]
const RAW: Record<SwissApiLocale, SwissApiCopy> = { en: COPY_EN, fr: COPY_FR, de: COPY_DE }
const FRONTEND = process.cwd()

const url = (locale: SwissApiLocale) => `https://ibanforge.com${locale === "en" ? "" : `/${locale}`}${SWISS_API_PATH}`

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === "object") return Object.values(value).flatMap(strings)
  return []
}

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.length
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)]))
  }
  return typeof value
}

describe("la réponse arrive avant le premier titre de section", () => {
  // Sans les commentaires, qui parlent du <h2 sans en être un.
  const page = readFileSync(resolve(FRONTEND, "app/[locale]/iban-api-schweiz/page.tsx"), "utf8").replace(
    /\{?\/\*[\s\S]*?\*\/\}?/g,
    "",
  )

  it("page.tsx rend la réponse directe avant le premier <h2", () => {
    const answer = page.indexOf("{copy.hero.answer}")
    expect(answer).toBeGreaterThan(-1)
    expect(page.indexOf("<h2")).toBeGreaterThan(answer)
    expect(page.indexOf("<h1")).toBeLessThan(answer)
  })

  it("le rendu reste côté serveur : la page n'est pas un composant client", () => {
    expect(page).not.toContain('"use client"')
    expect(page).not.toMatch(/\buseEffect\b|\buseState\b/)
  })

  it.each(LOCALES)("%s : la réponse nomme SIX, BankMaster, le BIC et le nombre de pays", (locale) => {
    const { answer } = RAW[locale].hero
    for (const word of ["SIX", "BankMaster", "BIC", "{countries}"]) expect(answer).toContain(word)
    expect(answer.split(/(?<=[.:])\s+/).length).toBeLessThanOrEqual(4)
  })

  it.each(LOCALES)("%s : le titre et le H1 portent la question, la FAQ ouvre sur la forme de l'utilisateur", (locale) => {
    expect(RAW[locale].hero.h1).toMatch(/ERP/)
    expect(RAW[locale].hero.h1).toMatch(/Suisse|Schweiz|Switzerland/)
    expect(RAW[locale].hero.h1).toContain("SIX")
    expect(RAW[locale].hero.h1).toContain("IBANforge")
    const first = RAW[locale].faq.items[0].q
    expect(first).toMatch(/ERP/)
    expect(first).toMatch(/Suisse|Schweiz|Switzerland/)
    expect(first).toMatch(/fournisseurs|Lieferanten|suppliers/)
  })
})

describe("chaque affirmation sur SIX porte sa source, lue un jour précis", () => {
  it("le jour de lecture est une date passée ou du jour", () => {
    expect(SIX_READ_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(`${SIX_READ_ON}T00:00:00Z`).getTime()).toBeLessThanOrEqual(Date.now())
  })

  it.each(LOCALES)("%s : quatre sources SIX en https, les pages localisées dans la langue", (locale) => {
    const { sources } = RAW[locale].six
    expect(sources).toHaveLength(4)
    for (const s of sources) {
      expect(s.url).toMatch(/^https:\/\/(apiportal|www)\.six-group\.com\//)
      if (s.url.includes("www.six-group.com")) expect(s.url).toContain(`/${locale}/`)
    }
  })

  it.each(LOCALES)("%s : la date de lecture est écrite dans le texte rendu", (locale) => {
    const filled = strings(swissApiCopy(locale)).join(" ")
    expect(filled).not.toMatch(/\{(date|captured|countries|iids|year)\}/)
    expect(filled).toMatch(/2026/)
  })

  it.each(LOCALES)("%s : aucune promesse sur l'accès ou le prix de SIX au-delà de ce que ses pages disent", (locale) => {
    const text = strings(RAW[locale].six).join(" ")
    expect(text).not.toMatch(/gratuit|kostenlos|free of charge|libre|frei/i)
  })
})

describe("les faits viennent des exports, jamais du texte", () => {
  it.each(LOCALES)("%s : ni le nombre de pays, ni le nombre d'IID, ni l'année du calendrier ne sont tapés", (locale) => {
    const raw = strings(RAW[locale]).join(" ")
    expect(raw).not.toMatch(new RegExp(`\\b${SUPPORTED_COUNTRIES}\\b`))
    const n = String(chIidFile().count)
    expect(raw).not.toMatch(new RegExp(`\\b${n.slice(0, -3)}[ .,'’\\u202f]?${n.slice(-3)}\\b`))
    expect(raw).toContain("{countries}")
    expect(raw).toContain("{iids}")
    expect(raw).toContain("{year}")
    expect(raw).not.toMatch(/\bCalendrier de clearing 20\d\d|Clearing-Kalender 20\d\d|Clearing calendar 20\d\d/)
  })

  it("l'année du calendrier est celle d'un fichier de données", () => {
    expect(calendarYears()).toContain(calendarYear())
  })

  it("nomme les mêmes registres complets que l'accueil", () => {
    const messages = JSON.parse(readFileSync(resolve(FRONTEND, "messages/de.json"), "utf8"))
    const NAMES: Record<string, string> = {
      DE: "Deutschland",
      AT: "Österreich",
      BE: "Belgien",
      SK: "Slowakei",
      CZ: "Tschechien",
      BG: "Bulgarien",
      CH: "Schweiz",
      LI: "Liechtenstein",
    }
    const codes = (messages.home.coverage.registerCodes as string).split(", ")
    expect(codes.length).toBe(Object.keys(NAMES).length)
    for (const code of codes) expect(COPY_DE.beyond.items[0].body).toContain(NAMES[code])
  })
})

describe("la réponse montrée est celle du registre", () => {
  it("l'exemple n'est vrai que si l'export dit que l'ancien code est redirigé vers le nouveau", () => {
    const redirected = { api: { iid: "00230", redirected_from: "04835" } }
    expect(exampleHolds(redirected)).toBe(true)
    expect(exampleHolds({ api: { iid: "00230" } })).toBe(false)
    expect(exampleHolds({ api: { iid: "00231", redirected_from: "04835" } })).toBe(false)
    expect(exampleHolds({ api: { iid: "00230", redirected_from: "04836" } })).toBe(false)
    expect(exampleHolds(null)).toBe(false)
    expect(exampleHolds(undefined)).toBe(false)
  })

  it("la page montre l'exemple exactement quand l'export de l'ancien code le permet", () => {
    const holds = exampleHolds(chIidFile().entries["04835"])
    expect(swissExample() !== null).toBe(holds)
  })

  it("l'IBAN d'exemple est celui de l'appel curl et de la réponse", () => {
    expect(captured.request.iban).toBe(SWISS_EXAMPLE_IBAN)
    expect(captured.answer.iban).toBe(SWISS_EXAMPLE_IBAN)
    expect(curlExample()).toContain(SWISS_EXAMPLE_IBAN)
    expect(curlExample()).toContain("/v1/iban/validate")
    expect(DEMO_URL).toBe("https://api.ibanforge.com/v1/demo/CH")
  })

  it("la réponse nomme la source SIX, le BIC du registre et la redirection", () => {
    const { bic, bank_code_check: check, clearing } = captured.answer
    expect(bic).toMatchObject({ basis: "national_register", authoritative: true, redirected_from: "04835" })
    expect(bic.source).toBe(check.register)
    expect(check.register).toContain(chIidFile().source)
    expect(clearing.iid).toBe("00230")
  })

  it("aucune valeur des registres EPC, ni LEI, ni adresse GLEIF dans l'exemple", () => {
    const shown = JSON.stringify(captured)
    expect(shown).not.toMatch(/vop_participant|vop_register_status|register_source|register_as_of|bank_reachability|"sepa"|"lei"|GLEIF/)
  })
})

describe("les textes", () => {
  it("les trois langues ont la même forme", () => {
    expect(shape(COPY_FR)).toEqual(shape(COPY_DE))
    expect(shape(COPY_EN)).toEqual(shape(COPY_DE))
  })

  it.each(LOCALES)("%s : sans tiret long, sans chiffre d'essai, sans promesse de conformité, sans superlatif", (locale) => {
    const text = strings(RAW[locale]).join("\n")
    expect(text).not.toContain("—")
    expect(text).not.toMatch(/\b25\b/)
    expect(text).not.toMatch(/konform|compliant|conforme/i)
    expect(text).not.toMatch(/\b(meilleur|le seul|la seule|bester|einzige[rs]? API|best|only API)\b/i)
  })

  it.each(LOCALES)("%s : le service n'est jamais présenté comme hébergé en Suisse, aucune ville", (locale) => {
    const text = strings(RAW[locale]).join("\n")
    expect(text).not.toMatch(/hébergée? en Suisse|in der Schweiz gehostet|hosted in Switzerland|Swiss-hosted|Schweizer (IBAN-)?API/i)
    expect(text).not.toMatch(/Zurich|Zürich|Genève|Geneva|Genf|Berne\b|Bern\b|Lausanne|Bâle|Basel/)
  })

  it.each(LOCALES)("%s : l'hébergement reprend la formulation de la page de confiance", (locale) => {
    const body = RAW[locale].limits.items[3].body
    expect(body).toMatch(/Amsterdam/)
    expect(body).toMatch(/UE|EU/)
  })

  it.each(LOCALES)("%s : aucun nom de client, de prospect ou de concurrent", (locale) => {
    const text = strings(RAW[locale]).join("\n")
    expect(text).not.toMatch(/ibanapi|iban\.com|abstract|openiban|swissborg|uiker/i)
  })

  it.each(LOCALES)("%s : le nom du titulaire et l'existence du compte sont dits hors de portée des deux", (locale) => {
    const { limits, hero } = RAW[locale]
    expect(hero.limit).toMatch(/SIX/)
    expect(hero.limit).toMatch(/IBANforge/)
    expect(limits.items).toHaveLength(4)
  })
})

describe("les liens internes mènent à des pages qui existent", () => {
  it.each(LOCALES)("%s : les trois articles liés existent dans la langue", (locale) => {
    for (const path of [SIX_RETIREMENT_PATH, SWISS_IBAN_ARTICLE_PATH, VOP_SWITZERLAND_PATH]) {
      const slug = path.replace("/blog/", "")
      expect(existsSync(resolve(FRONTEND, "content", locale, "blog", `${slug}.mdx`))).toBe(true)
    }
    for (const slug of ["ch-clearing", "swiss-qr-iban"]) {
      expect(existsSync(resolve(FRONTEND, "content", locale, "docs", `${slug}.mdx`))).toBe(true)
    }
  })

  it("l'article sur la fin de l'outil SIX renvoie à la page, dans les trois langues", () => {
    for (const locale of LOCALES) {
      const mdx = readFileSync(resolve(FRONTEND, "content", locale, "blog", "2026-11-04-six-iban-tool-retirement.mdx"), "utf8")
      expect(mdx).toContain(`${locale === "en" ? "" : `/${locale}`}${SWISS_API_PATH})`)
    }
  })

  it("les nouveaux liens vers la page sont en place sur /vendors et sur la page allemande", () => {
    const vendors = readFileSync(resolve(FRONTEND, "app/[locale]/vendors/page.tsx"), "utf8")
    expect(vendors).toContain(`localePath(locale, "${SWISS_API_PATH}")`)
    expect(vendors).toContain('t("args.swissLink")')
    const german = readFileSync(resolve(FRONTEND, "app/[locale]/iban-api-deutschland/page.tsx"), "utf8")
    expect(german).toContain("localePath(locale, SWISS_API_PATH)")
    expect(german).toContain("{copy.europe.swissLink}")
    for (const locale of LOCALES) {
      const messages = JSON.parse(readFileSync(resolve(FRONTEND, `messages/${locale}.json`), "utf8"))
      expect(String(messages.vendors.args.swissLink).length).toBeGreaterThan(20)
    }
    for (const copy of [COPY_DE_GERMAN, COPY_EN_GERMAN, COPY_FR_GERMAN]) {
      expect(copy.europe.swissLink.length).toBeGreaterThan(20)
    }
  })

  it("la page figure dans la liste fermée du compteur de visites", () => {
    expect(PAGE_TEMPLATES).toContain(SWISS_API_PATH)
  })
})

describe("métadonnées, sitemap, données structurées", () => {
  it.each(LOCALES)("%s : titre et description à la bonne longueur, canonique et hreflang", (locale) => {
    const meta = swissApiMetadata(locale)
    const title = String(meta.title)
    expect(title).toContain("SIX")
    // Le gabarit de la mise en page ajoute « | IBANforge » : la page ne l'écrit pas deux fois.
    expect(title).not.toContain("IBANforge")
    expect(title.length).toBeLessThanOrEqual(62)
    const description = String(meta.description)
    expect(description.length).toBeGreaterThan(80)
    expect(description.length).toBeLessThanOrEqual(170)
    expect(meta.alternates?.canonical).toBe(url(locale))
    expect(meta.alternates?.languages).toEqual({ en: url("en"), fr: url("fr"), de: url("de"), "x-default": url("en") })
  })

  it.each(LOCALES)("%s : la carte de partage nomme l'adresse de la page", (locale) => {
    const meta = swissApiMetadata(locale)
    const og = meta.openGraph as { url?: string; title?: string; locale?: string }
    expect(og.url).toBe(url(locale))
    expect(og.locale).toBe({ en: "en_US", fr: "fr_FR", de: "de_DE" }[locale])
  })

  it("figure au sitemap dans les trois langues", () => {
    const urls = sitemap().map((entry) => entry.url)
    for (const locale of LOCALES) expect(urls).toContain(url(locale))
  })

  it("figure dans llms.txt du site, avec son suffixe de provenance", () => {
    const llms = readFileSync(resolve(FRONTEND, "public/llms.txt"), "utf8")
    for (const locale of LOCALES) expect(llms).toContain(`${url(locale)}?src=llms`)
  })

  it.each(LOCALES)("%s : une page web et son fil d'Ariane, rien sur un autre fournisseur", (locale) => {
    const script = jsonLdScript(swissApiJsonLd(locale))
    expect(script).not.toContain("<")
    const graph = JSON.parse(script)["@graph"] as Array<Record<string, unknown>>
    expect(graph.map((n) => n["@type"])).toEqual(["WebPage", "BreadcrumbList"])
    expect(graph[0].inLanguage).toBe(locale)
    expect(graph[0].url).toBe(url(locale))
  })
})
