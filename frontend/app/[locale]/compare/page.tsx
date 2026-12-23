import { JourneyActions } from "@/components/journey-actions";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Check, Scale, X } from "lucide-react";
import { alternatesFor, withShareCard } from "@/lib/seo";
import Link from "next/link";
import { localePath } from "@/lib/locale-path";
import { alternativesCopy, vendorPath } from "../alternatives/page-data";
import { VENDORS, VENDOR_SLUGS } from "../alternatives/vendors";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "compare" });
  return withShareCard(locale, {
    title: t("meta.title"),
    description: t("meta.description"),
    alternates: alternatesFor(locale, "/compare"),
  });
}

// Row keys of the comparison table — content lives in i18n (compare.table.rows.*).
const ROWS = [
  "pricing",
  "example",
  "freeTier",
  "bankData",
  // The bank-code verdict of the national register, before the Swiss row:
  // it is the check a checksum cannot make, in eight countries (25/09/2026).
  "bankCode",
  "swiss",
  "compliance",
  "agents",
  "signup",
  "trust",
] as const;

const COLS = ["ibanforge", "abstract", "ibancom", "ibanapi", "libs"] as const;
const OTHERS = [0, 1, 2, 3, 4] as const;

/** The ten services of the price table, in the order of the catalogue. */
const ANSWER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const ANSWER_COLS = ["service", "smallest", "thousand", "free", "coverage"] as const;
/** Our own line, set apart the way the capability table does it. */
const ANSWER_OURS = 3;
/** The pages the lines were read on, prices then coverage, in the order of the lines (ours left out). */
const ANSWER_SOURCES = [
  "https://openiban.com/",
  "https://github.com/mdomke/schwifty",
  "https://ibanchecker.cash/pricing",
  "https://ibanchecker.cash/",
  "https://marketplace.apilayer.com/bank_data-api",
  "https://www.ibantest.com/de/preise",
  "https://www.ibantest.com/de/ibantest-service-abdeckung",
  "https://ibanapi.com/prices",
  "https://ibanapi.com/",
  "https://fincodesapi.com/pricing",
  "https://fincodesapi.com/",
  "https://www.iban.com/pricing",
  "https://www.iban.com/",
  "https://developer.iban.com/validation-api",
  "https://www.abstractapi.com/api/iban-validation",
] as const;

export default async function ComparePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations("compare");
  // The per-provider pages keep their words beside their route (they would
  // otherwise churn the shared catalogues); the links here read them there.
  const perVendor = alternativesCopy(locale);

  return (
    <div className="flex flex-col">
      {/* ── Hero ──────────────────────────────────────────────────────────── */}
      <section className="flex flex-col items-center text-center px-4 pt-28 pb-12 sm:pt-32 gap-7 max-w-3xl mx-auto">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="text-5xl sm:text-6xl md:text-7xl display-forge">
          {t("hero.title")}
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground" style={{ lineHeight: 1.65 }}>
          {t("hero.description")}
        </p>
      </section>

      {/* ── Disclosure ────────────────────────────────────────────────────── */}
      <section className="px-4 pb-12 max-w-3xl mx-auto w-full">
        <div
          className="rounded-xl border px-5 py-4 flex gap-3 items-start"
          style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
        >
          <Scale className="size-4 shrink-0 mt-0.5 text-amber-500" aria-hidden />
          <p className="text-sm text-muted-foreground" style={{ lineHeight: 1.65 }}>
            {t("disclosure")}
          </p>
        </div>
      </section>

      {/* ── The answer first: what it costs with the bank and the BIC (23/12/2026) ──
          The question people arrive with, answered before the capability table.
          On a phone each line is a card, the price for 1,000 first: the five columns
          were cut after the second one, right before the answer the heading promises. */}
      <section aria-labelledby="compare-answer" className="px-4 pb-14 max-w-6xl mx-auto w-full">
        <h2 id="compare-answer" className="text-2xl sm:text-3xl font-semibold tracking-tight mb-3 text-center text-balance">
          {t("answer.heading")}
        </h2>
        <p className="text-sm text-muted-foreground text-center mb-7 max-w-3xl mx-auto" style={{ lineHeight: 1.65 }}>
          {t("answer.body")}
        </p>
        <div
          className="rounded-xl border overflow-x-auto"
          style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
        >
          {/* The roles are written out: `display: block` and `flex` can take them away. */}
          <table role="table" className="w-full text-sm max-md:block md:min-w-[900px]">
            <thead className="max-md:hidden">
              <tr className="border-b" style={{ borderColor: "var(--ink-4)", background: "var(--ink-2)" }}>
                {ANSWER_COLS.map((col) => (
                  <th key={col} scope="col" className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">
                    {t(`answer.cols.${col}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-md:block">
              {ANSWER.map((i) => (
                <tr
                  key={i}
                  role="row"
                  className={`max-md:flex max-md:flex-col max-md:gap-2 max-md:px-4 max-md:py-4 ${i < ANSWER.length - 1 ? "border-b" : ""}`}
                  style={{
                    borderColor: "var(--hairline)",
                    ...(i === ANSWER_OURS ? { background: "rgba(245, 158, 11, 0.04)" } : {}),
                  }}
                >
                  <th
                    scope="row"
                    role="rowheader"
                    className={`md:px-4 md:py-4 align-top text-left text-sm md:text-xs font-mono font-semibold ${i === ANSWER_OURS ? "text-amber-500" : "text-foreground"}`}
                  >
                    {t(`answer.rows.${i}.service`)}
                  </th>
                  {(["smallest", "thousand", "free", "coverage"] as const).map((col) => (
                    <td
                      key={col}
                      role="cell"
                      className={`md:px-4 md:py-4 align-top text-xs text-muted-foreground ${col === "thousand" ? "max-md:text-sm max-md:text-foreground" : "max-md:order-1"}`}
                      style={{ lineHeight: 1.6 }}
                    >
                      <span className="block text-[11px] text-muted-foreground md:hidden">{t(`answer.cols.${col}`)}</span>
                      {t(`answer.rows.${i}.${col}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground/70 mt-4" style={{ lineHeight: 1.6 }}>
          {t("answer.note")}{" "}
          {ANSWER_SOURCES.map((url, i) => (
            <span key={url}>
              {i > 0 ? " · " : ""}
              <a href={url} rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">
                {url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}
              </a>
            </span>
          ))}
        </p>
      </section>

      <section aria-labelledby="compare-use-cases" className="px-4 pb-12 max-w-6xl mx-auto w-full">
        <h2 id="compare-use-cases" className="text-2xl sm:text-3xl font-semibold tracking-tight mb-3 text-center">
          {t("uses.heading")}
        </h2>
        <p className="text-sm text-muted-foreground text-center mb-7" style={{ lineHeight: 1.65 }}>
          {t("uses.body")}
        </p>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {([
            ["entry", "/docs/iban-validate"],
            ["vendors", "/blog/2026-09-02-missing-bank-details-before-an-erp-migration"],
            ["automation", "/docs/recipes"],
          ] as const).map(([key, path]) => (
            <li key={key} className="rounded-xl border p-5 flex flex-col gap-3" style={{ borderColor: "var(--ink-4)" }}>
              <h3 className="font-semibold">{t(`uses.${key}.title`)}</h3>
              <p className="text-sm text-muted-foreground flex-1" style={{ lineHeight: 1.65 }}>
                {t(`uses.${key}.body`)}
              </p>
              <Link
                href={localePath(locale, path)}
                data-evt={`cta:compare-${key}`}
                className="text-sm text-amber-500 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                {t(`uses.${key}.link`)}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ── Comparison table ──────────────────────────────────────────────── */}
      <section className="px-4 pb-20 max-w-6xl mx-auto w-full">
        <h2
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-10 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {t("table.heading")}
        </h2>

        <div
          className="rounded-xl border overflow-x-auto"
          style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
        >
          <table className="w-full text-sm" style={{ minWidth: "1120px" }}>
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--ink-4)", background: "var(--ink-2)" }}>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground text-xs w-[16%]">
                  {t("table.cols.feature")}
                </th>
                <th className="px-4 py-3 text-left text-xs font-mono font-semibold text-amber-500 w-[23%]">
                  {t("table.cols.ibanforge")}
                </th>
                {(["abstract", "ibancom", "ibanapi", "libs"] as const).map((c) => (
                  <th key={c} className="px-4 py-3 text-left text-xs font-mono font-semibold text-foreground w-[15%]">
                    {t(`table.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row, i) => (
                <tr
                  key={row}
                  className={i < ROWS.length - 1 ? "border-b" : ""}
                  style={{ borderColor: "var(--hairline)" }}
                >
                  <td className="px-4 py-4 align-top text-xs font-medium text-foreground">
                    {t(`table.rows.${row}.label`)}
                  </td>
                  {COLS.map((col) => (
                    <td
                      key={col}
                      className="px-4 py-4 align-top text-xs text-muted-foreground"
                      style={{
                        lineHeight: 1.6,
                        ...(col === "ibanforge"
                          ? { background: "rgba(245, 158, 11, 0.04)", color: "var(--foreground)" }
                          : {}),
                      }}
                    >
                      {t(`table.rows.${row}.${col}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-muted-foreground/70 mt-4" style={{ lineHeight: 1.6 }}>
          {t("footnote")}{" "}
          <a
            href="https://www.iban.com/pricing"
            rel="nofollow noopener"
            className="underline underline-offset-2 hover:text-muted-foreground"
          >
            iban.com/pricing
          </a>{" "}
          ·{" "}
          <a
            href="https://ibanapi.com/prices"
            rel="nofollow noopener"
            className="underline underline-offset-2 hover:text-muted-foreground"
          >
            ibanapi.com/prices
          </a>{" "}
          ·{" "}
          <a
            href="https://www.abstractapi.com/api/iban-validation"
            rel="nofollow noopener"
            className="underline underline-offset-2 hover:text-muted-foreground"
          >
            abstractapi.com
          </a>
        </p>
      </section>

      {/* ── One page per provider (29/09/2026) ───────────────────────────── */}
      <section aria-labelledby="compare-per-vendor" className="px-4 pb-20 max-w-5xl mx-auto w-full">
        <h2
          id="compare-per-vendor"
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-3 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {perVendor.fromCompare.heading}
        </h2>
        <p className="text-sm text-muted-foreground text-center mb-8" style={{ lineHeight: 1.65 }}>
          {perVendor.fromCompare.body}
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {VENDOR_SLUGS.map((slug) => (
            <li key={slug}>
              <Link
                href={localePath(locale, vendorPath(slug))}
                className="flex h-full flex-col gap-1.5 rounded-xl border p-4 hover:border-amber-500/60"
                style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
              >
                <span className="text-sm font-semibold text-foreground">{perVendor.vendors[slug].h1}</span>
                <span className="text-xs text-muted-foreground" style={{ lineHeight: 1.6 }}>
                  {perVendor.vendors[slug].summary}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ── Where we lose ─────────────────────────────────────────────────── */}
      <section className="px-4 pb-20 max-w-4xl mx-auto w-full">
        <h2
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-10 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {t("honest.heading")}
        </h2>
        <ul className="flex flex-col gap-4">
          {[0, 1].map((i) => (
            <li
              key={i}
              className="rounded-xl border p-5 flex gap-3 items-start"
              style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
            >
              <Scale className="size-4 shrink-0 mt-0.5 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground" style={{ lineHeight: 1.65 }}>
                {t(`honest.items.${i}`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* ── Also on the market ────────────────────────────────────────────── */}
      <section className="px-4 pb-20 max-w-5xl mx-auto w-full">
        <h2
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-10 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {t("others.heading")}
        </h2>
        <div
          className="rounded-xl border overflow-x-auto"
          style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
        >
          <table className="w-full text-sm" style={{ minWidth: "760px" }}>
            <thead>
              <tr className="border-b" style={{ borderColor: "var(--ink-4)", background: "var(--ink-2)" }}>
                {(["vendor", "sells", "price", "free"] as const).map((c) => (
                  <th key={c} className="px-4 py-3 text-left text-xs font-medium text-muted-foreground">
                    {t(`others.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {OTHERS.map((i) => (
                <tr key={i} className={i < OTHERS.length - 1 ? "border-b" : ""} style={{ borderColor: "var(--hairline)" }}>
                  <td className="px-4 py-4 align-top text-xs font-mono font-semibold text-foreground">
                    {t(`others.rows.${i}.vendor`)}
                    {/* A row whose vendor has its own page links to it (matched by name, not by position). */}
                    {VENDOR_SLUGS.filter((slug) => VENDORS[slug].name === t(`others.rows.${i}.vendor`)).map((slug) => (
                      <Link
                        key={slug}
                        href={localePath(locale, vendorPath(slug))}
                        className="mt-2 block font-sans font-normal text-amber-500 hover:text-amber-400 underline underline-offset-4"
                      >
                        {perVendor.index.cardCta}
                      </Link>
                    ))}
                  </td>
                  <td className="px-4 py-4 align-top text-xs text-muted-foreground" style={{ lineHeight: 1.6 }}>{t(`others.rows.${i}.sells`)}</td>
                  <td className="px-4 py-4 align-top text-xs text-muted-foreground" style={{ lineHeight: 1.6 }}>{t(`others.rows.${i}.price`)}</td>
                  <td className="px-4 py-4 align-top text-xs text-muted-foreground" style={{ lineHeight: 1.6 }}>{t(`others.rows.${i}.free`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground/70 mt-4" style={{ lineHeight: 1.6 }}>
          {t("footnoteExtra")}{" "}
          <a href="https://www.iban.de/preise.html" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">iban.de</a>{" "}·{" "}
          {/* The free trial of iban.de is announced on its developer page, not its price page (24/09/2026). */}
          <a href="https://www.iban.de/entwickler.html" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">iban.de/entwickler</a>{" "}·{" "}
          <a href="https://www.iban-test.eu/" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">iban-test.eu</a>{" "}·{" "}
          <a href="https://marketplace.apilayer.com/bank_data-api" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">marketplace.apilayer.com</a>{" "}·{" "}
          <a href="https://api-ninjas.com/pricing" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">api-ninjas.com</a>{" "}·{" "}
          <a href="https://openiban.com/" rel="nofollow noopener" className="underline underline-offset-2 hover:text-muted-foreground">openiban.com</a>
        </p>
      </section>

      {/* ── When NOT to pick us ───────────────────────────────────────────── */}
      <section className="px-4 pb-20 max-w-4xl mx-auto w-full">
        <h2
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-10 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {t("notFor.heading")}
        </h2>
        <ul className="flex flex-col gap-4">
          {[0, 1, 2, 3].map((i) => (
            <li
              key={i}
              className="rounded-xl border p-5 flex gap-3 items-start"
              style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}
            >
              <X className="size-4 shrink-0 mt-0.5 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground" style={{ lineHeight: 1.65 }}>
                {t(`notFor.items.${i}`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* ── Where we win ──────────────────────────────────────────────────── */}
      <section className="px-4 pb-20 max-w-4xl mx-auto w-full">
        <h2
          className="text-2xl sm:text-3xl font-semibold tracking-tight mb-10 text-center"
          style={{ letterSpacing: "-0.02em" }}
        >
          {t("forWho.heading")}
        </h2>
        <ul className="flex flex-col gap-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <li
              key={i}
              className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-5 flex gap-3 items-start"
            >
              <Check className="size-4 shrink-0 mt-0.5 text-amber-500" aria-hidden />
              <p className="text-sm text-foreground/90" style={{ lineHeight: 1.65 }}>
                {t(`forWho.items.${i}`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <div className="mx-auto w-full max-w-4xl px-4 pb-12">
        <JourneyActions locale={locale} path="/compare" />
      </div>
    </div>
  );
}
