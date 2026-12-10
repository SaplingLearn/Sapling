'use client';

/**
 * News: the interactive half of /news (page.tsx fetches the articles on the
 * server and passes them in as cards).
 *
 * Ported from `News.dc.html`. A responsive card grid under the search
 * field, closing on a Journal call-out. With no articles at all (none
 * published yet, or the API could not answer) the search and grid give way
 * to a single "nothing here yet" panel.
 *
 * The category filter is a single choice that narrows what the field
 * searches, so it lives inside the field as a `SearchFieldMenu` rather than
 * a row of pills beside it.
 *
 * Every post has artwork (a photo or a drawn motif, components/journal/
 * ArticleArt), so no card falls through to an empty panel (#601).
 */

import { useState } from 'react';
import Link from 'next/link';
import { CompanionShell } from '@/components/companion/CompanionShell';
import { ArticleArt } from '@/components/journal/ArticleArt';
import { NEWS_FILTERS, type NewsPost } from '@/lib/landing/companionContent';
import { SearchField } from '@/components/ui/SearchField';
import { SearchFieldMenu } from '@/components/ui/SearchFieldMenu';

type NewsFilterKey = (typeof NEWS_FILTERS)[number]['key'];

/** No articles at all: nothing to search, so no search field either. */
function NoArticles() {
  return (
    <div
      data-testid="news-none"
      className="mt-11 py-11 px-0 border-t border-t-[rgba(42,39,31,0.10)] flex flex-col items-center gap-2 text-center"
    >
      <span className="font-display font-medium text-2xl tracking-[-0.015em] text-ink-800">
        No stories yet
      </span>
      <span className="font-serif text-[15px] leading-[1.6] text-ink-600">
        The first one is on its way. Get the Journal and it lands in your inbox.
      </span>
    </div>
  );
}

export function NewsIndex({ posts: all }: { posts: NewsPost[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NewsFilterKey>('all');

  const q = query.trim().toLowerCase();
  const posts = all.filter((p) => {
    if (filter !== 'all' && p.cat !== filter) return false;
    if (!q) return true;
    // the article body too, not just the card copy (#601)
    return `${p.title} ${p.excerpt} ${p.tag} ${p.text}`.toLowerCase().includes(q);
  });

  return (
    <CompanionShell current="/news">
      <div>
        <div className="flex items-end justify-between gap-6 flex-wrap">
          <div>
            <span className="block font-sans text-sm text-text-muted [animation:fadeUp_600ms_ease_both]">
              Notes from the build
            </span>
            <h1 className="mt-3.5 mx-0 mb-0 font-display font-medium text-[48px] leading-[1.15] tracking-[-0.015em] [animation:fadeUp_700ms_ease_60ms_both]">
              News
            </h1>
          </div>
          <Link
            href="/#newsletter"
            className="cp-navlink font-sans text-md text-brand-forest pb-1 border-b border-b-[rgba(68,93,34,0.35)]"
          >
            Subscribe →
          </Link>
        </div>

        <p className="mt-5 mx-0 mb-0 font-serif text-lg leading-[1.6] text-ink-600 max-w-[62ch] [animation:fadeUp_700ms_ease_140ms_both]">
          Releases, decisions, and what we are learning about learning. One letter a month while we
          build.
        </p>

        {all.length === 0 ? (
          <NoArticles />
        ) : (
          <>
            <SearchField
              value={query}
              onChange={setQuery}
              label="Search posts"
              placeholder="Search posts"
              testid="news-search"
              landmark
              className="mt-7.5 max-w-140"
              trailing={
                <SearchFieldMenu
                  label="Category"
                  testid="news-category"
                  value={filter}
                  options={NEWS_FILTERS.map((f) => ({ value: f.key, label: f.label }))}
                  onChange={setFilter}
                />
              }
            />

            {posts.length === 0 && (
              <div className="mt-11 py-11 px-0 border-t border-t-[rgba(42,39,31,0.10)] flex flex-col items-center gap-2 text-center">
                <span className="font-display font-medium text-2xl tracking-[-0.015em] text-ink-800">
                  Nothing matches &ldquo;{query}&rdquo;
                </span>
                <span className="font-serif text-[15px] leading-[1.6] text-ink-600">
                  Try a different word, or clear the filters.
                </span>
                <button
                  onClick={() => { setQuery(''); setFilter('all'); }}
                  type="button"
                  className="mt-2.5 py-[11px] px-5 rounded-[8px] border border-[rgba(42,39,31,0.16)] bg-ink-0 font-sans text-[13.5px] text-ink-800 cursor-pointer"
                >
                  Clear filters
                </button>
              </div>
            )}

            <div className="mt-6.5 grid grid-cols-[repeat(auto-fill,_minmax(330px,1fr))] gap-6.5">
              {posts.map((p) => (
                <Link
                  key={p.slug}
                  href={`/news/${p.slug}`}
                  className="cp-newscard flex flex-col rounded-lg overflow-hidden [background:#faf8f3] border border-[rgba(42,39,31,0.10)] text-inherit [transition:border-color_220ms,_transform_220ms]"
                >
                  <div className="relative w-full aspect-[16/10] bg-ink-100 border-b border-b-[rgba(42,39,31,0.08)]">
                    <ArticleArt art={p.art} sizes="(max-width: 900px) 100vw, 33vw" />
                  </div>
                  <div className="pt-5 px-5.5 pb-6 flex flex-col gap-[11px]">
                    <span className="flex items-center gap-3 leading-none">
                      <span className="font-sans text-sm leading-none tracking-[0.06em] text-text-muted">{p.date}</span>
                      <span className="font-sans text-sm leading-none text-brand-forest-bright">{p.tag}</span>
                    </span>
                    <h2 className="m-0 font-display font-medium text-[21px] leading-[1.24] tracking-[-0.015em] text-ink-800">{p.title}</h2>
                    <p className="m-0 font-serif text-[14.5px] leading-[1.62] text-ink-600">{p.excerpt}</p>
                    <span className="mt-[5px] flex items-center justify-between gap-3 leading-none">
                      <span className="text-md font-semibold leading-none text-brand-forest">Read article →</span>
                      <span className="font-sans text-sm leading-none tracking-[0.14em] text-text-muted">{p.time}</span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}

        <div className="mt-13 rounded-[18px] bg-ink-0 border border-[rgba(42,39,31,0.10)] p-[clamp(26px,4vw,40px)] flex items-center justify-between gap-6 flex-wrap">
          <div className="max-w-[46ch]">
            <span className="block font-sans text-sm text-brand-forest-bright">
              The Sapling Journal
            </span>
            <p className="mt-2.5 mx-0 mb-0 font-serif text-[15.5px] leading-[1.65] text-ink-600">
              One letter a month, written by the four of us. First issue lands with the beta.
            </p>
          </div>
          <Link href="/#newsletter" className="cp-cta [background:var(--brand-forest)] text-accent-fg rounded-[8px] py-[13px] px-6 text-[14.5px] font-semibold whitespace-nowrap">
            Get the Journal
          </Link>
        </div>
      </div>
    </CompanionShell>
  );
}
