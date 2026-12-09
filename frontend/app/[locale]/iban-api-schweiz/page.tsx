import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, Check, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { clearingCalendarPath } from "@/lib/clearing-calendar-path"
import { localePath } from "@/lib/locale-path"
import { GERMAN_API_PATH } from "../iban-api-deutschland/page-data"
import {
  calendarYear,
  curlExample,
  DEMO_URL,
  jsonLdScript,
  SIX_RETIREMENT_PATH,
  SWISS_IBAN_ARTICLE_PATH,
  swissApiCopy,
  swissApiJsonLd,
  swissApiMetadata,
  swissExample,
  VOP_SWITZERLAND_PATH,
} from "./page-data"

/**
 * "Quelle API utiliser pour contrôler les IBAN de mes fournisseurs avant de
 * payer, dans un ERP en Suisse ?" (09/12/2026).
 *
 * Read by someone who picks an API for an ERP in Switzerland and already knows
 * the SIX portal. The direct answer sits in the first screen, before any <h2>,
 * in the HTML the server sends. SIX is named as the official source, and the
 * page says when it is enough alone. Every sentence about SIX comes from a SIX
 * page read on SIX_READ_ON (page-data.ts); the table is written from the same.
 */

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  return swissApiMetadata(locale)
}

const linkClass = "text-amber-500 hover:text-amber-400 underline underline-offset-4"
const preClass =
  "rounded-lg border border-border bg-muted p-3 sm:p-4 text-xs leading-relaxed overflow-x-auto max-w-full"

export default async function SwissApiPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const copy = swissApiCopy(locale)
  const example = swissExample()
  const year = calendarYear()

  return (
    <div className="flex flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(swissApiJsonLd(locale)) }} />

      {/* ── The question and its answer, before any <h2> ─────────────────── */}
      <section className="flex flex-col gap-5 px-4 pt-20 pb-12 sm:pt-24 max-w-3xl mx-auto w-full">
        <Badge
          variant="outline"
          className="w-fit max-w-full text-amber-500 border-amber-500/40 bg-amber-500/5 px-3 py-1 text-xs tracking-widest uppercase whitespace-normal"
        >
          {copy.hero.eyebrow}
        </Badge>
        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-balance break-words">{copy.hero.h1}</h1>
        <p className="text-base sm:text-lg text-foreground/90 leading-relaxed text-pretty">{copy.hero.answer}</p>
        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed text-pretty">{copy.hero.limit}</p>
        <p className="text-sm text-muted-foreground leading-relaxed text-pretty">{copy.hero.interest}</p>
        <div className="flex flex-col sm:flex-row flex-wrap gap-x-6 gap-y-3 pt-1">
          <Link
            href={localePath(locale, "/playground")}
            data-evt="cta:swiss-api-sandbox"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-500 hover:text-amber-400 underline underline-offset-4"
          >
            {copy.hero.tryIt}
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
          <a href="#table" className="inline-flex items-center gap-1.5 text-sm text-amber-500 hover:text-amber-400 underline underline-offset-4">
            {copy.hero.table}
            <ArrowRight className="size-3.5" aria-hidden />
          </a>
        </div>
      </section>

      {/* ── What SIX does ────────────────────────────────────────────────── */}
      <section aria-labelledby="ch-six" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-six" className="text-2xl font-semibold tracking-tight mb-2">
          {copy.six.heading}
        </h2>
        <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-6">{copy.six.intro}</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {copy.six.items.map((item) => (
            <div key={item.title} className="card-surface rounded-xl border p-5 flex flex-col gap-2 min-w-0">
              <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
        <p className="text-sm mt-5">
          <Link href={localePath(locale, SIX_RETIREMENT_PATH)} className={linkClass}>
            {copy.six.retirementLink}
          </Link>
        </p>
        <h3 className="text-sm font-medium text-foreground mt-5 mb-2">{copy.six.sourcesTitle}</h3>
        <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          {copy.six.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground break-words">
                {source.label}
              </a>
              {", "}
              {copy.six.readOn}
            </li>
          ))}
        </ul>
      </section>

      {/* ── What IBANforge does for Switzerland ──────────────────────────── */}
      <section aria-labelledby="ch-ours" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-ours" className="text-2xl font-semibold tracking-tight mb-6">
          {copy.ours.heading}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {copy.ours.items.map((item) => (
            <div key={item.title} className="card-surface rounded-xl border p-5 flex flex-col gap-2 min-w-0">
              <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
        <ul className="flex flex-col gap-2 text-sm mt-5">
          {(
            [
              ["/docs/ch-clearing", copy.ours.links.clearing],
              ["/iid", copy.ours.links.iid],
              ["/tools/qr-bill", copy.ours.links.qrBill],
              [clearingCalendarPath(year), copy.ours.links.calendar],
              ["/docs/swiss-qr-iban", copy.ours.links.docs],
            ] as const
          ).map(([path, label]) => (
            <li key={path}>
              <Link href={localePath(locale, path)} className={linkClass}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ── Beyond Switzerland ───────────────────────────────────────────── */}
      <section aria-labelledby="ch-beyond" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-beyond" className="text-2xl font-semibold tracking-tight mb-2">
          {copy.beyond.heading}
        </h2>
        <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-6">{copy.beyond.intro}</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {copy.beyond.items.map((item) => (
            <div key={item.title} className="card-surface rounded-xl border p-5 flex flex-col gap-2 min-w-0">
              <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
        <ul className="flex flex-col gap-2 text-sm mt-5">
          {(
            [
              ["/audit", copy.beyond.links.audit],
              ["/pricing", copy.beyond.links.pricing],
              ["/iban", copy.beyond.links.iban],
            ] as const
          ).map(([path, label]) => (
            <li key={path}>
              <Link href={localePath(locale, path)} className={linkClass}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ── What neither does ────────────────────────────────────────────── */}
      <section aria-labelledby="ch-limits" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-limits" className="text-2xl font-semibold tracking-tight mb-2">
          {copy.limits.heading}
        </h2>
        <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-6">{copy.limits.intro}</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {copy.limits.items.map((item, i) => (
            <div
              key={item.title}
              className={
                i === 0
                  ? "rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 flex flex-col gap-2 min-w-0"
                  : "card-surface rounded-xl border p-5 flex flex-col gap-2 min-w-0"
              }
            >
              <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
                {i < 2 ? <X className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
                {item.title}
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
        <ul className="flex flex-col gap-2 text-sm mt-5">
          <li>
            <Link href={localePath(locale, VOP_SWITZERLAND_PATH)} className={linkClass}>
              {copy.limits.vopLink}
            </Link>
          </li>
          <li>
            <Link href={localePath(locale, "/trust")} className={linkClass}>
              {copy.limits.trustLink}
            </Link>
          </li>
        </ul>
      </section>

      {/* ── When SIX is enough ───────────────────────────────────────────── */}
      <section aria-labelledby="ch-when" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-when" className="text-2xl font-semibold tracking-tight mb-6">
          {copy.when.heading}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="card-surface rounded-xl border p-5 flex flex-col gap-2 min-w-0">
            <h3 className="text-base font-semibold text-foreground">{copy.when.sixAlone.title}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">{copy.when.sixAlone.body}</p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 flex flex-col gap-2 min-w-0">
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Check className="size-4 shrink-0 text-amber-500" aria-hidden />
              {copy.when.ours.title}
            </h3>
            <p className="text-sm text-foreground/90 leading-relaxed">{copy.when.ours.body}</p>
          </div>
        </div>
      </section>

      {/* ── The table ────────────────────────────────────────────────────── */}
      <section id="table" aria-labelledby="ch-table" className="px-4 pb-16 max-w-4xl mx-auto w-full scroll-mt-24">
        <h2 id="ch-table" className="text-2xl font-semibold tracking-tight mb-2">
          {copy.table.heading}
        </h2>
        <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-6">{copy.table.intro}</p>
        <ul className="flex flex-col gap-3">
          {copy.table.rows.map((row) => (
            <li key={row.question} className="card-surface rounded-xl border p-4 grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_1.2fr] gap-2 sm:gap-4">
              <span className="text-sm font-medium text-foreground">{row.question}</span>
              <span className="text-sm text-muted-foreground leading-relaxed min-w-0 break-words">
                <span className="font-medium text-foreground/80">{copy.table.cols.six}: </span>
                {row.six}
              </span>
              <span className="text-sm text-muted-foreground leading-relaxed min-w-0 break-words">
                <span className="font-medium text-amber-500">{copy.table.cols.ours}: </span>
                {row.ours}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── The code to copy, and the real answer ────────────────────────── */}
      <section aria-labelledby="ch-example" className="px-4 pb-16 max-w-4xl mx-auto w-full">
        <h2 id="ch-example" className="text-2xl font-semibold tracking-tight mb-2">
          {copy.example.heading}
        </h2>
        <p className="text-muted-foreground text-sm sm:text-base leading-relaxed mb-6">{copy.example.intro}</p>
        <h3 className="text-base font-semibold text-foreground mb-3">{copy.example.curlTitle}</h3>
        <pre className={preClass}>
          <code>{curlExample()}</code>
        </pre>
        <p className="text-sm text-muted-foreground leading-relaxed mt-3">
          {copy.example.curlNote}{" "}
          <Link href={localePath(locale, "/pricing")} className={linkClass}>
            {copy.example.keyLink}
          </Link>
        </p>
        {example && (
          <div className="flex flex-col gap-3 min-w-0 mt-8">
            <h3 className="text-base font-semibold text-foreground">{copy.example.answerTitle}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">{copy.example.answerNote}</p>
            <p className="text-xs text-muted-foreground">
              {copy.example.extract}. {copy.example.capturedOn}
            </p>
            <pre className={preClass}>
              <code>{JSON.stringify(example.answer, null, 2)}</code>
            </pre>
          </div>
        )}
        <h3 className="text-base font-semibold text-foreground mt-8 mb-3">{copy.example.getTitle}</h3>
        <pre className={preClass}>
          <code>{DEMO_URL}</code>
        </pre>
        <p className="text-sm text-muted-foreground leading-relaxed mt-3">{copy.example.getNote}</p>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────────────── */}
      <section aria-labelledby="ch-faq" className="px-4 pb-16 max-w-3xl mx-auto w-full">
        <h2 id="ch-faq" className="text-2xl font-semibold tracking-tight mb-4">
          {copy.faq.heading}
        </h2>
        <div className="flex flex-col gap-5">
          {copy.faq.items.map((item) => (
            <div key={item.q} className="flex flex-col gap-1.5">
              <h3 className="text-base font-semibold text-foreground">{item.q}</h3>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Read on ──────────────────────────────────────────────────────── */}
      <section aria-labelledby="ch-next" className="px-4 pb-20 max-w-3xl mx-auto w-full">
        <h2 id="ch-next" className="text-xl font-semibold tracking-tight mb-3">
          {copy.next.heading}
        </h2>
        <ul className="flex flex-col gap-2 text-sm">
          {(
            [
              [SIX_RETIREMENT_PATH, copy.next.retirement],
              [SWISS_IBAN_ARTICLE_PATH, copy.next.swissIban],
              ["/docs/swiss-qr-iban", copy.next.qrIban],
              [GERMAN_API_PATH, copy.next.german],
              ["/alternatives", copy.next.alternatives],
            ] as const
          ).map(([path, label]) => (
            <li key={path}>
              <Link href={localePath(locale, path)} className={linkClass}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
