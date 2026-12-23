import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { formatDayWords } from "@/lib/date-words"
import { fillTemplate } from "@/lib/iban-bank-finder"
import { localePath } from "@/lib/locale-path"
import { MergerChecker } from "./checker"
import { isMergedLocale, mergedCopy } from "./copy"
import {
  FRAUD_SOURCE,
  apiSample,
  credits,
  examplePairs,
  germanyRows,
  italyRows,
  italySince,
  jsonLdScript,
  mergedJsonLd,
  mergedMetadata,
  mergerRegisters,
  successorNames,
  switzerlandRows,
  type MergerRow,
} from "./page-data"

/**
 * "The bank merged: is this old IBAN's code retired, who took over, and does the new IBAN
 * fit?" in three languages (23/12/2026).
 *
 * The question comes back with every merger, and asked that day, neither a search engine nor
 * the assistants had a tool to name in German: they sent the reader to search the Bundesbank
 * file by hand. The records existed here, code by code; this page gathers them. It follows
 * the register exports, refreshed by the weekly robots, so no list is written by hand.
 */

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  return mergedMetadata(locale)
}

const COUNTRY: Record<"DE" | "CH" | "IT", Record<"en" | "fr" | "de", string>> = {
  IT: { en: "Italy", fr: "Italie", de: "Italien" },
  DE: { en: "Germany", fr: "Allemagne", de: "Deutschland" },
  CH: { en: "Switzerland", fr: "Suisse", de: "Schweiz" },
}

const link = "text-amber-500 hover:text-amber-400 underline underline-offset-4"

export default async function MergedBanksPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const known = isMergedLocale(locale) ? locale : "en"
  const copy = mergedCopy(locale)
  const home = localePath(locale, "/")
  const base = home === "/" ? "" : home
  const sample = apiSample()
  // German readers meet the German register first, the others the longest history.
  const order = known === "de" ? (["de", "ch", "it"] as const) : (["it", "de", "ch"] as const)
  const tables = {
    it: { rows: italyRows(), path: "/it", note: fillTemplate(copy.tables.it.note, { since: italySince() }) },
    de: { rows: germanyRows(), path: "/blz", note: copy.tables.de.note },
    ch: { rows: switzerlandRows(), path: "/iid", note: copy.tables.ch.note },
  }
  const examples = examplePairs()
    .sort((a, b) => order.indexOf(a.country.toLowerCase() as "it") - order.indexOf(b.country.toLowerCase() as "it"))
    .map((e) => ({ label: COUNTRY[e.country][known], before: e.before, after: e.after }))

  return (
    <div className="flex flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(mergedJsonLd(locale)) }} />

      <section className="flex flex-col items-center text-center px-4 pt-20 pb-8 sm:pt-24 gap-5">
        <Badge variant="outline" className="text-amber-500 border-amber-500/40 bg-amber-500/5 px-3 py-1 text-xs tracking-widest uppercase">
          {copy.eyebrow}
        </Badge>
        <h1 className="text-4xl sm:text-6xl font-bold tracking-tight max-w-4xl text-balance">{copy.h1}</h1>
        <p className="max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed text-pretty">{copy.lead}</p>
      </section>

      <section className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <MergerChecker
          copy={copy.tool}
          registers={mergerRegisters()}
          names={successorNames()}
          locale={known}
          examples={examples}
          base={base}
        />
      </section>

      <section aria-labelledby="mb-steps" className="px-4 pb-16 max-w-3xl mx-auto w-full">
        <h2 id="mb-steps" className="text-2xl font-semibold tracking-tight mb-2">{copy.steps.heading}</h2>
        <p className="text-muted-foreground leading-relaxed mb-5">{copy.steps.intro}</p>
        <ol className="list-decimal pl-5 flex flex-col gap-3 marker:text-amber-500 marker:font-semibold">
          {copy.steps.items.map((item) => (
            <li key={item} className="pl-1 text-foreground/90 leading-relaxed">{item}</li>
          ))}
        </ol>
        <p className="mt-5 text-sm text-muted-foreground">
          <a href={FRAUD_SOURCE[known]} rel="noopener" className={link}>{copy.steps.source}</a>.
        </p>
      </section>

      <section aria-labelledby="mb-tables" className="px-4 pb-16 max-w-4xl mx-auto w-full flex flex-col gap-10">
        <div>
          <h2 id="mb-tables" className="text-2xl font-semibold tracking-tight mb-2">{copy.tables.heading}</h2>
          <p className="text-muted-foreground leading-relaxed">{copy.tables.intro}</p>
        </div>
        {order.map((cc) => (
          <Register
            key={cc}
            heading={copy.tables[cc].heading}
            note={tables[cc].note}
            linkText={copy.tables[cc].link}
            cols={copy.tables.cols}
            rows={tables[cc].rows}
            path={`${base}${tables[cc].path}`}
            locale={known}
          />
        ))}
      </section>

      <section aria-labelledby="mb-limits" className="px-4 pb-16 max-w-3xl mx-auto w-full">
        <h2 id="mb-limits" className="text-2xl font-semibold tracking-tight mb-4">{copy.limits.heading}</h2>
        <ul className="flex flex-col gap-3">
          {copy.limits.items.map((item) => (
            <li key={item} className="border-l-2 border-amber-500/40 pl-4 text-foreground/90 leading-relaxed">{item}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="mb-bulk" className="px-4 pb-16 max-w-3xl mx-auto w-full flex flex-col gap-4">
        <h2 id="mb-bulk" className="text-2xl font-semibold tracking-tight">{copy.bulk.heading}</h2>
        <p className="text-muted-foreground leading-relaxed">{copy.bulk.body}</p>
        {sample && (
          <figure className="flex flex-col gap-2">
            <figcaption className="text-sm text-muted-foreground">{fillTemplate(copy.bulk.caption, { old: sample.code })}</figcaption>
            <pre className="rounded-lg border bg-muted p-4 text-xs leading-relaxed overflow-x-auto" style={{ borderColor: "var(--ink-4)" }}>
              <code>{sample.json}</code>
            </pre>
          </figure>
        )}
        <p className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href={localePath(locale, "/docs/iban-batch")} className={link}>{copy.bulk.links.batch}</Link>
          <Link href={localePath(locale, "/blog/2026-09-02-missing-bank-details-before-an-erp-migration")} className={link}>{copy.bulk.links.recipe}</Link>
          <Link href={localePath(locale, "/docs/api-keys")} className={link}>{copy.bulk.links.key}</Link>
        </p>
      </section>

      <footer className="px-4 pb-20 max-w-3xl mx-auto w-full text-xs text-muted-foreground leading-relaxed break-words">
        <p className="mb-1">{copy.sources}</p>
        <ul className="flex flex-col gap-1">
          {credits().map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </footer>
    </div>
  )
}

function Register({
  heading,
  note,
  linkText,
  cols,
  rows,
  path,
  locale,
}: {
  heading: string
  note: string
  linkText: string
  cols: { code: string; bank: string; successor: string; date: string }
  rows: MergerRow[]
  path: string
  locale: string
}) {
  const named = rows.some((r) => r.name)
  const dated = rows.some((r) => r.date)
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-lg font-semibold">{heading}</h3>
      <p className="text-sm text-muted-foreground leading-relaxed">{note}</p>
      <div className="rounded-xl border overflow-hidden" style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}>
        <div className="max-h-[26rem] overflow-auto" tabIndex={0} role="region" aria-label={heading}>
          <table className="w-full text-sm">
            <thead className="sticky top-0" style={{ background: "var(--ink-2)" }}>
              <tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="px-3 sm:px-4 py-3 font-medium">{cols.code}</th>
                {named && <th scope="col" className="px-3 sm:px-4 py-3 font-medium">{cols.bank}</th>}
                <th scope="col" className="px-3 sm:px-4 py-3 font-medium">{cols.successor}</th>
                {dated && <th scope="col" className="px-3 sm:px-4 py-3 font-medium max-sm:hidden">{cols.date}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code} className="border-t align-top" style={{ borderColor: "var(--hairline)" }}>
                  <th scope="row" className="px-3 sm:px-4 py-3 text-left font-normal whitespace-nowrap">
                    <Link href={`${path}/${r.code}`} prefetch={false} className={`font-mono ${link}`}>{r.code}</Link>
                  </th>
                  {named && (
                    <td className="px-3 sm:px-4 py-3 text-foreground/90">
                      {r.name}
                      {r.date && <span className="block text-xs text-muted-foreground sm:hidden">{formatDayWords(r.date, locale)}</span>}
                    </td>
                  )}
                  <td className="px-3 sm:px-4 py-3 text-foreground/90">
                    {r.successorName}
                    <span className="block font-mono text-xs text-muted-foreground">{r.successor}</span>
                  </td>
                  {dated && <td className="px-3 sm:px-4 py-3 text-muted-foreground whitespace-nowrap max-sm:hidden">{r.date && formatDayWords(r.date, locale)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Link href={path} className={`inline-flex w-fit items-center gap-1.5 text-sm ${link}`}>
        {linkText}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  )
}
