import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getAllPosts } from "@/lib/blog";

import type { Metadata } from "next";
import { alternatesFor, withShareCard } from "@/lib/seo";
import { localePath } from "@/lib/locale-path";

// Title and description are still static (not per-locale) — out of scope for
// this pass (audit 2026-09-01, WEB-01/WEB-02: `alternates` only). Converted
// from `export const metadata` to `generateMetadata` because a segment's
// `alternates` REPLACES its parent's rather than merging into it, so the
// canonical + hreflang set can only be added here, alongside a `params` read.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  // from the catalogue since 2026-09-05: the snippet was English in every language
  const t = await getTranslations({ locale, namespace: "blog" });
  return withShareCard(locale, {
    title: t("metadata.title"),
    description: t("metadata.description"),
    alternates: alternatesFor(locale, "/blog"),
  });
}

export default async function BlogPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations('blog');
  const posts = getAllPosts(locale);

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-16">
      <div className="mb-12">
        <h1 className="text-4xl font-heading font-bold tracking-tight text-foreground mb-3">
          {t('title')}
        </h1>
        <p className="text-lg text-muted-foreground">
          {t('subtitle')}
        </p>
      </div>

      {posts.length === 0 ? (
        <p className="text-muted-foreground">{t('noPosts')}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {posts.map((post) => (
            <article
              key={post.slug}
              className="card-surface rounded-xl border p-6 sm:p-7"
            >
              <div className="flex items-center gap-3 text-sm text-muted-foreground mb-3">
                <time dateTime={post.date} className="font-mono text-xs tracking-caps uppercase">
                  {new Date(post.date).toLocaleDateString(locale, {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </time>
                <span aria-hidden>·</span>
                <span className="font-mono text-xs">{post.readingTime}</span>
              </div>
              <h2 className="text-2xl font-heading font-semibold tracking-tight text-foreground mb-2">
                <Link
                  href={localePath(locale, `/blog/${post.slug}`)}
                  className="hover:text-primary transition-colors"
                >
                  {post.title}
                </Link>
              </h2>
              {post.description && (
                <p className="text-muted-foreground leading-relaxed mb-4">
                  {post.description}
                </p>
              )}
              <Link
                href={localePath(locale, `/blog/${post.slug}`)}
                className="text-sm font-medium text-primary hover:underline"
              >
                {t('readMore')}
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
