import Link from "next/link"
import { useLocale, useTranslations } from "next-intl"
import { Separator } from "@/components/ui/separator"
import { clearingCalendarPath, LATEST_CLEARING_CALENDAR_YEAR } from "@/lib/clearing-calendar-path"
import { localePath } from "@/lib/locale-path"

export function SiteFooter() {
  const t = useTranslations("footer")
  const locale = useLocale()

  const columns = [
    {
      title: t("column.product"),
      links: [
        { href: localePath(locale, '/agents'), label: t("link.agents") },
        { href: localePath(locale, '/docs'), label: t("link.docs") },
        { href: localePath(locale, '/playground'), label: t("link.playground") },
        { href: localePath(locale, '/pricing'), label: t("link.pricing") },
        { href: localePath(locale, '/audit'), label: t("link.audit") },
        { href: localePath(locale, '/sheets'), label: t("link.sheets") },
        { href: localePath(locale, '/iban'), label: t("link.countries") },
        { href: localePath(locale, '/blz'), label: t("link.blz") },
        { href: localePath(locale, '/iid'), label: t("link.iid") },
        { href: localePath(locale, '/at'), label: t("link.at") },
        { href: localePath(locale, '/be'), label: t("link.be") },
        // The page that answers "which bank is this IBAN?" and the index of the
        // free tools were linked from almost nowhere: a reader who lands on a
        // code page, and a crawler, had no way to them (10/11/2026).
        { href: localePath(locale, '/iban-welche-bank'), label: t("link.bankFinder") },
        { href: localePath(locale, '/merged-banks'), label: t("link.mergedBanks") },
        { href: localePath(locale, '/tools'), label: t("link.tools") },
        // The closing days of SIC, euroSIC and T2 (18/11/2026): a footer link
        // is how a crawler that knows any page of the site reaches it.
        {
          href: localePath(locale, clearingCalendarPath(LATEST_CLEARING_CALENDAR_YEAR)),
          label: t("link.clearingCalendar", { year: LATEST_CLEARING_CALENDAR_YEAR }),
        },
        { href: localePath(locale, '/vendors'), label: t("link.vendors") },
        { href: localePath(locale, '/compare'), label: t("link.compare") },
        { href: localePath(locale, '/openapi'), label: t("link.openapi") },
      ],
    },
    {
      title: t("column.developers"),
      links: [
        { href: localePath(locale, '/iban-validation-api'), label: t("link.ibanApi") },
        { href: localePath(locale, '/iban-api-deutschland'), label: t("link.germanApi") },
        { href: "https://github.com/cammac-creator/ibanforge", label: t("link.github"), external: true },
        { href: localePath(locale, '/docs/mcp'), label: t("link.mcp") },
        { href: localePath(locale, '/status'), label: t("link.apiStatus") },
        // Beside the status page (24/09/2026): an assistant asked whether a
        // written SLA exists, and no page but the pricing FAQ led to it.
        { href: localePath(locale, '/legal/sla'), label: t("link.sla") },
        // Next to API Status on purpose: both answer "is it working" — one for
        // the service, one for the caller's own key. Without a link here the
        // page was reachable only from an email, so a customer who deleted it
        // had no way back and search engines had none either.
        { href: localePath(locale, '/account'), label: t("link.account") },
        { href: localePath(locale, '/changelog'), label: t("link.changelog") },
        { href: "mailto:support@ibanforge.com", label: t("link.support"), external: true },
      ],
    },
    {
      title: t("column.legal"),
      links: [
        // One page that gathers hosting, sub-processors, retention and
        // security for an EU buyer's review (06/10/2026); the documents follow.
        { href: localePath(locale, '/trust'), label: t("link.trust") },
        { href: localePath(locale, '/sources'), label: t("link.sources") },
        { href: localePath(locale, '/legal/terms'), label: t("link.terms") },
        { href: localePath(locale, '/legal/privacy'), label: t("link.privacy") },
        { href: localePath(locale, '/legal/dpa'), label: t("link.dpa") },
        { href: localePath(locale, '/legal/imprint'), label: t("link.imprint") },
        { href: "https://github.com/cammac-creator/ibanforge", label: t("link.openSource"), external: true },
      ],
    },
  ]

  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="py-8 sm:py-10 grid grid-cols-2 gap-x-6 gap-y-7 sm:grid-cols-4 sm:gap-8">
          <div className="col-span-2 sm:col-span-1">
            <Link href={localePath(locale)} className="font-bold font-mono text-primary">
              IBANforge
            </Link>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed max-w-52">
              {t("tagline")}
            </p>
          </div>

          {columns.map((col, i) => (
            <div key={col.title} className={i === columns.length - 1 ? "col-span-2 sm:col-span-1" : ""}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 sm:mb-3">
                {col.title}
              </h3>
              <ul
                className={
                  i === columns.length - 1
                    ? "flex flex-wrap gap-x-4 gap-y-1.5 sm:block sm:space-y-2"
                    : "space-y-1.5 sm:space-y-2"
                }
              >
                {col.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      target={"external" in link ? "_blank" : undefined}
                      rel={"external" in link ? "noopener noreferrer" : undefined}
                      className="inline-block py-1 text-[13px] sm:text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <Separator />

        <div className="py-4 sm:py-5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className="text-xs text-muted-foreground">
            {t("copyright", { year: new Date().getFullYear() })}
          </p>
          <p className="text-[11px] leading-snug sm:text-xs font-mono text-muted-foreground sm:text-right">
            {t("dataLine")}
          </p>
        </div>
      </div>
    </footer>
  )
}
