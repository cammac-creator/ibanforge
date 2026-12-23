import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { RegisterSearch } from "@/components/register-search";
import { alternatesFor, withShareCard } from "@/lib/seo";
import { registerIndexMeta } from "@/lib/register-meta";
import { deBlzFile } from "@/lib/registers";
import { localePath } from "@/lib/locale-path";
import { GERMAN_API_PATH } from "../iban-api-deutschland/page-data";
import { WELCHE_BANK_PATH } from "../iban-welche-bank/page-data";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const meta = registerIndexMeta(locale, "blz");
  return withShareCard(locale, { title: { absolute: meta.title }, description: meta.description, alternates: alternatesFor(locale, "/blz") });
}

export default async function BlzIndexPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations("registers");
  const file = deBlzFile();
  const rows = file.batch1.map((blz) => file.entries[blz]).filter(Boolean);
  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-16 flex flex-col gap-8">
      <header className="flex flex-col gap-4">
        <Badge variant="outline" className="w-fit">{t("blz.eyebrow")}</Badge>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-balance">{t("blz.indexTitle")}</h1>
        <p className="text-muted-foreground leading-relaxed max-w-prose">{t("blz.indexIntro")}</p>
        <RegisterSearch locale={locale} kind="blz" label={t("common.searchLabel")} button={t("common.searchButton")} placeholder="37040044" />
        <p className="text-xs text-muted-foreground">{t("common.batchNote")} {t("common.sourceLabel")}: {file.source}, {t("common.asOfLabel")} {file.generated_at}.</p>
        <p className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href={localePath(locale, "/iban/de")} className="text-amber-500 hover:text-amber-400 underline underline-offset-4">{t("blz.countryLink")}</Link>
          <Link href={localePath(locale, WELCHE_BANK_PATH)} data-evt="cta:register-finder" className="text-amber-500 hover:text-amber-400 underline underline-offset-4">{t("common.finderLink")}</Link>
          <Link href={localePath(locale, "/docs/blz-check")} data-evt="cta:blz-integrate" className="text-amber-500 hover:text-amber-400 underline underline-offset-4">{t("blz.integrateLink")}</Link>
          <Link href={localePath(locale, GERMAN_API_PATH)} className="text-amber-500 hover:text-amber-400 underline underline-offset-4">{t("blz.germanApiLink")}</Link>
          <Link href={localePath(locale, "/blog/2026-09-02-missing-bank-details-before-an-erp-migration")} data-evt="cta:register-vendor-review" className="text-amber-500 hover:text-amber-400 underline underline-offset-4">{t("common.vendorReviewLink")}</Link>
        </p>
      </header>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
        {rows.map((e) => (
          <li key={e.register.blz} className="flex gap-3 truncate">
            <Link href={localePath(locale, `/blz/${e.register.blz}`)} className="font-mono text-amber-500 hover:text-amber-400 shrink-0">{e.register.blz}</Link>
            <span className="text-muted-foreground truncate">{e.register.name}{e.register.town ? `, ${e.register.town}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
