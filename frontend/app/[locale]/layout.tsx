import type { Viewport } from "next";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Inter, JetBrains_Mono, Bebas_Neue } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { routing } from "@/i18n/routing";
import { ConditionalShell } from "@/components/conditional-shell";
import { JsonLd } from "@/components/json-ld";
import { ApiKeyDialogProvider } from "@/components/api-key-dialog";
import { ogImageFor, urlFor } from "@/lib/seo";
import { LAYOUT_CLIENT_MESSAGES, pickMessages } from "@/lib/messages-pick";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

// The forge identity: Bebas for the caps (display titles). The lockup's
// lowercase "forge" was Oswald 500 until 2026-09-05; it is traced into
// components/brand-wordmark.tsx now, and Oswald is not loaded any more.
const bebas = Bebas_Neue({
  weight: "400",
  variable: "--font-bebas",
  subsets: ["latin"],
});

/**
 * The three locales are known at build time: with `setRequestLocale` below,
 * every page that reads no request data is rendered once and served by the
 * CDN. Until 2026-09-05 (audit n° 1) the whole site was rendered on each
 * visit (`cache-control: no-store`), the home included.
 */
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

/**
 * Only those three values exist for [locale], and the `hasLocale` guard in the
 * layout body below turns any other first segment (`/icon-512.png`,
 * `/foo.txt`, paths the middleware leaves alone because of their dot) into a
 * 404. The guard does not run before the page, though: a page that uses the
 * locale on its own needs the same check (the home has it: it used to hand
 * "icon-512.png" to Intl.NumberFormat and answer 500, measured on
 * 2026-09-05). Deeper paths are refused in next.config.ts (`rewrites`).
 *
 * Until 2026-09-06 that guard was `dynamicParams = false` here instead. It did
 * the job for the locale — and silently cascaded onto every dynamic segment
 * underneath: a `[code]` page declaring `dynamicParams = true` and rendering
 * the long tail of a register on demand was still answered 404 for any code
 * outside its `generateStaticParams`, with a NoFallbackError under `next
 * start` and a plain 404 on Vercel (`/fr/at/18170`, `/fr/be/001`,
 * `/fr/blz/10020890`, `/fr/iid/4835` measured live on 2026-09-06, the same day
 * the sitemap started listing all of them). `true` is the default and is left
 * explicit so the next reader does not put the `false` back for the locale's
 * sake: the locale is guarded by `hasLocale`, not by this flag.
 */
export const dynamicParams = true;

/**
 * Barre d'état et chrome du navigateur mobile à la couleur du haut de page
 * (le fond de l'en-tête, --ink-0), au lieu du blanc par défaut (mobile-native,
 * 25.10.2026). Une seule valeur, sombre : le site n'a pas de thème clair, une
 * valeur par schéma de couleurs peindrait une barre blanche sur une page noire.
 * Next garde ses valeurs par défaut pour `width` et `initial-scale`, et le
 * zoom reste permis.
 */
export const viewport: Viewport = {
  themeColor: "#09090b",
  colorScheme: "dark",
};

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

const META_BY_LOCALE = {
  // Même promesse internationale que l’accueil ; les détails de couverture
  // restent dans les sources et les pages de chaque pays.
  en: {
    title: "IBAN validation and BIC lookup API for business software | IBANforge",
    description:
      "Get the bank name and the BIC behind an IBAN, with the source of the answer, in 89 IBAN countries. $4 per 1,000 validations, first calls without a key. API, SDKs, MCP server.",
    ogLocale: "en_US",
    alternates: { fr: "fr", de: "de" },
  },
  fr: {
    title: "API de validation d’IBAN et de recherche BIC pour vos logiciels | IBANforge",
    description:
      "Le nom de la banque et le BIC derrière un IBAN, avec la source de la réponse, dans 89 pays de l’IBAN. 4 $ les 1 000 validations, premiers appels sans clé. API, SDK, serveur MCP.",
    ogLocale: "fr_FR",
    alternates: { en: "en", de: "de" },
  },
  de: {
    title: "API für IBAN-Prüfung und BIC-Suche in Ihrer Software | IBANforge",
    description:
      "Bankname und BIC zu einer IBAN, mit der Quelle der Antwort, in 89 IBAN-Ländern. 4 $ je 1.000 Prüfungen, erste Aufrufe ohne Schlüssel. API, SDKs, MCP-Server.",
    ogLocale: "de_DE",
    alternates: { en: "en", fr: "fr" },
  },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const meta =
    META_BY_LOCALE[locale as keyof typeof META_BY_LOCALE] ?? META_BY_LOCALE.en;

  const canonicalUrl = urlFor(locale);

  return {
    title: { default: meta.title, template: "%s | IBANforge" },
    description: meta.description,
    // ⚠️ No `alternates` here, deliberately, since the audit of 2026-09-01.
    //
    // A layout's metadata is inherited by every page below it, and a canonical
    // URL is the one field that must never be: this block used to hand the
    // locale HOME's URL to all 170 pages, so 52 of them declared another page
    // as their canonical version and 18 named `https://ibanforge.com`, which
    // answers 307. The layout cannot know the path it is wrapping, so the only
    // place the truth exists is the page itself.
    //
    // Every page therefore declares its own via `alternatesFor(locale, path)`
    // from `lib/seo.ts`, which returns the canonical and the hreflang set
    // together so one cannot be shipped without the other (WEB-01, WEB-02).
    openGraph: {
      type: "website",
      locale: meta.ogLocale,
      alternateLocale: Object.values(meta.alternates).map((l) =>
        l === "en" ? "en_US" : l === "fr" ? "fr_FR" : "de_DE",
      ),
      url: canonicalUrl,
      siteName: "IBANforge",
      title: meta.title,
      description: meta.description,
      // Named here since 2026-09-05: the image Next attaches on its own keeps
      // the /en/ segment path, which now only answers a redirect.
      images: [ogImageFor(locale)],
    },
    twitter: {
      card: "summary_large_image",
      title: meta.title,
      description: meta.description,
      images: [ogImageFor(locale).url],
    },
  };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const messages = await getMessages();

  return (
    <html
      lang={locale}
      // `dark` rendered here, not only by next-themes' script: without JS the
      // header and the buttons used to come out light on a coal page (n° 27).
      className={`${inter.variable} ${jetbrainsMono.variable} ${bebas.variable} h-full dark`}
      suppressHydrationWarning
    >
      <head>
        <JsonLd />
        <link rel="alternate" type="application/rss+xml" title="IBANforge — blog & releases" href="/rss.xml" />
        <link rel="alternate" type="application/atom+xml" title="IBANforge — blog & releases" href="/atom.xml" />
        {/* PE-safe motion: mark that JS is available before first paint, so a
            hidden start state can be gated on html[data-js] and content stays
            visible with JS off. (Its first reader, the Reveal primitive, was
            removed with the old home on 07/10/2026.) */}
        <script
          dangerouslySetInnerHTML={{
            // A class on <html> is React's to manage: after a hydration error
            // React re-renders the root and resets className, and every rule
            // keyed on `html.js` silently dies (seen in Safari, 2026-09-04).
            // The attribute is outside React's props and survives.
            __html: "document.documentElement.setAttribute('data-js','');document.documentElement.classList.add('js')",
          }}
        />
      </head>
      <body className="min-h-full flex flex-col antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
        >
          {/* Only what the client components of the shell read (n° 3):
              the whole catalogue used to be serialised into every page. */}
          <NextIntlClientProvider locale={locale} messages={pickMessages(messages, LAYOUT_CLIENT_MESSAGES)}>
            <ApiKeyDialogProvider>
              <ConditionalShell>{children}</ConditionalShell>
            </ApiKeyDialogProvider>
          </NextIntlClientProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
