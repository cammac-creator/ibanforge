import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { TestIbanClient } from "@/components/test-iban-client";
import { ClientMessages } from "@/components/client-messages"
import { GetKeyButton } from "@/components/api-key-dialog";
import { alternatesFor, withShareCard } from "@/lib/seo";
import { localePath } from "@/lib/locale-path";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "testIban" });
  return withShareCard(locale, {
    title: t("metaTitle"),
    description: t("metaDescription"),
    alternates: alternatesFor(locale, "/tools/test-iban"),
  });
}

export default async function TestIbanPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = await getTranslations("testIban");
  const tk = await getTranslations("tools.keyBlock");

  const curl = `curl "https://api.ibanforge.com/v1/test-iban?country=DE&count=5"`;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-16 flex flex-col gap-10">
      <header className="flex flex-col gap-4">
        <Badge variant="outline" className="w-fit">
          {t("eyebrow")}
        </Badge>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground leading-relaxed max-w-prose">{t("intro")}</p>
        <Link
          href={localePath(locale, '/blog/2026-08-06-example-ibans-unallocated-bank-codes')}
          className="text-sm font-medium text-primary hover:underline w-fit"
        >
          {t("articleLink")} →
        </Link>
      </header>

      <ClientMessages ns={["testIban"]}><TestIbanClient /></ClientMessages>

      {/* Three questions the readers of this tool ask, answered in plain text
          (10/11/2026). No FAQPage markup: Google no longer shows it. */}
      <section className="flex flex-col gap-5">
        <h2 className="text-xl font-semibold tracking-tight">{t("faq.title")}</h2>
        <div className="flex flex-col gap-1.5">
          <h3 className="font-medium">{t("faq.moneyQ")}</h3>
          <p className="text-muted-foreground text-sm leading-relaxed max-w-prose">{t("faq.moneyA")}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="font-medium">{t("faq.realCodeQ")}</h3>
          <p className="text-muted-foreground text-sm leading-relaxed max-w-prose">{t("faq.realCodeA")}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <h3 className="font-medium">{t("faq.manyQ")}</h3>
          <p className="text-muted-foreground text-sm leading-relaxed max-w-prose">
            {t("faq.manyA")}{" "}
            <code className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-xs break-all">{curl}</code>
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{t("devTitle")}</h2>
        <p className="text-muted-foreground text-sm">{t("devIntro")}</p>
        <pre className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm overflow-x-auto">
          <code>{curl}</code>
        </pre>
        <p className="text-muted-foreground text-sm">{t("integrationIntro")}</p>
        <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium">
          <Link href={localePath(locale, '/docs/onboarding')} className="text-primary hover:underline" data-evt="cta:test-iban-integrate">
            {t("integrationLink")} →
          </Link>
          <Link href={localePath(locale, '/docs/recipes')} className="text-primary hover:underline" data-evt="cta:test-iban-recipes">
            {t("recipesLink")} →
          </Link>
        </div>
      </section>


      <section className="flex flex-wrap items-center gap-4 rounded-md border p-4" style={{ borderColor: "var(--hairline)" }}>
        <p className="text-sm text-muted-foreground max-w-prose">{t("keyText")}</p>
        <GetKeyButton size="sm" evt="cta:key-tool">{tk("cta")}</GetKeyButton>
      </section>
      <p className="text-xs text-muted-foreground border-t border-border pt-4">{t("disclaimer")}</p>
    </div>
  );
}
