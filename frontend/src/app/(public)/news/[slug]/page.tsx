import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CompanionShell } from '@/components/companion/CompanionShell';
import { ArticleArt } from '@/components/journal/ArticleArt';
import { ARTICLE, ACCENT } from '@/lib/landing/companionType';
import { getJournalArticle, getJournalArticles } from '@/lib/journal/server';
import { resolveSiteUrl } from '@/lib/deployGuard';
import { articleJsonLd, pageMetadata } from '@/lib/seo';
import { JsonLd } from '@/components/JsonLd';
import {
  dateLabel,
  readTime,
  type ArticleBlock,
} from '@/lib/landing/journalArticles';

/**
 * A Sapling Journal article.
 *
 * Companion-shell page on the warm paper palette, matching /news. Content
 * comes from the backend (GET /api/journal/{slug}, lib/journal/server.ts).
 * The slugs published at build time are prerendered; any other slug renders
 * on its first request (`dynamicParams`), so an article published after the
 * deploy needs no redeploy. A slug the API does not know is a real 404
 * (same rule as /careers/[slug], #187). Freshness: lib/journal/server.ts.
 *
 * The artwork band sits under the deck rather than above the title: at the
 * 16/10 the cards use, a hero over the title puts the headline below the
 * fold on a laptop, and cropping the motifs to a shorter band cuts their
 * labels off (#601).
 *
 * The page box comes from CompanionShell, so text and artwork both span the
 * one content width every companion page uses. That is why the type comes
 * from `companionType.ts` rather than inline literals: the body has to be
 * sized against that width or the line runs past 100 characters. The scale
 * there puts it near 89.
 */

export const revalidate = 300;
export const dynamicParams = true;

/** Empty when the build cannot reach the API: every slug then renders on demand. */
export async function generateStaticParams() {
  const articles = await getJournalArticles();
  return articles.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  // The same read as the page's: React `cache` makes it one request.
  const article = await getJournalArticle(slug);
  if (!article) return { title: 'Article not found' };
  // The title is the article's own: the root template adds the site name, and
  // naming the Journal here too printed both ("… — The Sapling Journal · Sapling").
  return pageMetadata({
    title: article.title,
    description: article.deck,
    path: `/news/${article.slug}`,
    type: 'article',
    publishedTime: article.publishedAt,
  });
}

/** The artwork band and body images span the one content width. */
const ART_SIZES = '(max-width: 940px) 100vw, 880px';

function Block({ block }: { block: ArticleBlock }) {
  if (block.t === 'h2') {
    return (
      <h2 className="font-display font-medium text-[27px] leading-[1.22] tracking-[-0.015em] text-ink-800 mt-12 mx-0 mb-0">
        {block.text}
      </h2>
    );
  }
  if (block.t === 'img') {
    // The hero's box: full content width at 16/10, so a screenshot taken at
    // that shape is shown whole and a photograph crops as the hero would.
    return (
      <figure className="mt-9.5 mx-0 mb-0">
        <div className="relative w-full aspect-[16/10] rounded-lg overflow-hidden bg-ink-100 border border-[rgba(42,39,31,0.10)]">
          <Image src={block.src} alt={block.alt} fill sizes={ART_SIZES} className="object-cover" />
        </div>
        {block.caption && (
          <figcaption className="mt-3 tracking-[0.04em]" style={ARTICLE.eyebrow}>
            {block.caption}
          </figcaption>
        )}
      </figure>
    );
  }
  if (block.t === 'ul') {
    return (
      <ul className="mt-6.5 mx-0 mb-0 pl-6.5 flex flex-col gap-3.5">
        {block.items.map((item) => (
          <li key={item} className="font-serif text-xl leading-[1.62] text-ink-600">
            {item}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <p className="font-serif text-xl leading-[1.62] text-ink-600 mt-6.5 mx-0 mb-0">
      {block.text}
    </p>
  );
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = await getJournalArticle(slug);
  if (!article) notFound();

  return (
    <CompanionShell current="/news">
      <JsonLd data={articleJsonLd(resolveSiteUrl(process.env), article)} />
      <div>
        <Link href="/news" className="cp-navlink" style={ARTICLE.eyebrow}>
          ← The Journal
        </Link>

        <div className="mt-6.5 flex items-center gap-3.5 leading-none">
          <span className="tracking-[0.16em]" style={{ ...ARTICLE.eyebrow, color: ACCENT }}>{article.tag}</span>
          <span className="tracking-[0.06em]" style={{ ...ARTICLE.eyebrow }}>{dateLabel(article.publishedAt)}</span>
          <span style={ARTICLE.eyebrow}>{readTime(article.body)} READ</span>
        </div>

        <h1 className="font-display font-medium text-[length:clamp(1.9rem,4vw,2.9rem)] leading-[1.12] tracking-[-0.02em] text-ink-800 mt-5 mx-0 mb-0">
          {article.title}
        </h1>

        <p className="font-serif italic text-[20px] leading-[1.5] text-[#57503f] mt-6 mx-0 mb-0">
          {article.deck}
        </p>

        {/* Full content width, flush with the body text. The 16/10 box is the
            one the cards use, so motifs crop identically on every surface. */}
        <div className="relative w-full mt-9.5 aspect-[16/10] rounded-lg overflow-hidden bg-ink-100 border border-[rgba(42,39,31,0.10)]">
          <ArticleArt art={article.art} sizes={ART_SIZES} priority variant="hero" />
        </div>

        <div className="mt-8 mx-0 mb-0 pb-8 border-b border-b-[rgba(42,39,31,0.12)] tracking-[0.12em]" style={{ ...ARTICLE.eyebrow }}>
          By the Sapling team
        </div>

        <article>
          {article.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </article>

        <div className="mt-16 rounded-lg bg-ink-0 border border-[rgba(42,39,31,0.10)] py-7 px-7.5 flex items-center justify-between gap-5 flex-wrap">
          <p className="m-0 font-serif text-[17px] leading-[1.6] text-ink-600 max-w-[46ch]">
            One letter a month, written by the four of us. Get the next one in your inbox.
          </p>
          <Link href="/#newsletter" className="cp-cta [background:var(--brand-forest)] text-accent-fg rounded-[8px] py-3 px-5.5 text-base font-semibold whitespace-nowrap">
            Get the Journal
          </Link>
        </div>
      </div>
    </CompanionShell>
  );
}
