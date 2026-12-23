/**
 * B8 SEO surface (#169 #170 #171 #187 #616): root + per-page metadata (titles,
 * canonicals, link-preview cards), robots, sitemap, manifest, structured data,
 * and the careers-slug hard 404.
 *
 * These import the App Router special files directly and assert on their
 * exported values — no rendering. layout.tsx pulls next/font/local, which
 * has no runtime outside the Next build, so it is mocked to inert variables.
 *
 * The per-page and sitemap expectations are DERIVED from the route tree
 * (`import.meta.glob` over (public)), not from a hand-kept list: four routes
 * shipped with no metadata of their own and missing from the sitemap while
 * this file enumerated the legacy five and stayed green (#616).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type React from 'react';
import fs from 'node:fs';
import path from 'node:path';

// `next/font/local` is a default export taking one options object, where
// `next/font/google` was a named export per family. The fonts moved local so
// a build with no network reach still typesets correctly — see layout.tsx.
vi.mock('next/font/local', () => ({
  default: () => ({ variable: '', className: '' }),
}));

// notFound() throws in real Next; mirror that so the slug page's control flow
// is observable.
const NOT_FOUND = new Error('NEXT_NOT_FOUND');
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw NOT_FOUND;
  }),
}));

// The journal comes from the backend (lib/journal/server.ts); these tests
// read it from fixtures. `journalReachable` false plays an unreachable API.
let journalReachable = true;
vi.mock('@/lib/journal/server', async () => {
  const { JOURNAL_FIXTURES } = await import('@/test-utils/journalFixtures');
  return {
    getJournalArticles: vi.fn(async () => (journalReachable ? JOURNAL_FIXTURES : [])),
    getJournalArticle: vi.fn(async (slug: string) =>
      journalReachable ? JOURNAL_FIXTURES.find(a => a.slug === slug) ?? null : null,
    ),
  };
});

import type { Metadata } from 'next';
import { metadata as rootMetadata } from './layout';
import SlugPage, { generateMetadata as slugMetadata } from './(public)/careers/[slug]/page';
import { JOBS } from './(public)/careers/jobs';
import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';
import robots from './robots';
import sitemap from './sitemap';
import manifest from './manifest';
import { checkFrontendDeployEnv, resolveSiteUrl } from '@/lib/deployGuard';
import { OG_IMAGE, SITE_NAME, SITE_TITLE } from '@/lib/seo';

/**
 * The static public routes, from the tree itself: one segment under (public)
 * with a `page.tsx`. `(public)/page.tsx` is deliberately not matched — it IS
 * `/`, so the root's own canonical is the right one for it. Dynamic segments
 * (`careers/[slug]`, `news/[slug]`) export `generateMetadata` and are covered
 * by their own cases below.
 *
 * The bracket class escapes the route group's parentheses, which the glob
 * would otherwise read as a pattern group.
 */
type MetadataModule = { metadata?: Metadata };
const PAGES = import.meta.glob('./[(]public[)]/*/page.tsx') as Record<string, () => Promise<MetadataModule>>;
const LAYOUTS = import.meta.glob('./[(]public[)]/*/layout.tsx') as Record<string, () => Promise<MetadataModule>>;
const PUBLIC_SEGMENTS = Object.keys(PAGES)
  .map(key => key.split('/')[2])
  .sort();

/**
 * The metadata a route serves: its segment layout's when it has one, else the
 * page's own. That is the resolution order Next applies to the two exports
 * these routes use — a `'use client'` page cannot export `metadata` at all, so
 * /faq, /gallery and /news carry theirs on a server `layout.tsx`.
 */
async function metadataFor(segment: string): Promise<Metadata | undefined> {
  const layout = LAYOUTS[`./(public)/${segment}/layout.tsx`];
  if (layout) {
    const fromLayout = (await layout()).metadata;
    if (fromLayout) return fromLayout;
  }
  return (await PAGES[`./(public)/${segment}/page.tsx`]()).metadata;
}

const ENV_KEYS = ['DEPLOY_ENV', 'NEXT_PUBLIC_SITE_URL'] as const;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  journalReachable = true;
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('#169 root metadata', () => {
  it('sets metadataBase, OG, twitter, canonical', () => {
    expect(rootMetadata.metadataBase).toBeInstanceOf(URL);
    expect(String(rootMetadata.metadataBase)).toContain('saplinglearn.com');
    const og = rootMetadata.openGraph!;
    expect(og.siteName).toBe('Sapling');
    expect(og.images).toBeTruthy();
    expect(rootMetadata.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(rootMetadata.alternates?.canonical).toBe('/');
    expect(rootMetadata.description).toBeTruthy();
  });

  it('uses a title template so per-page titles compose', () => {
    expect(rootMetadata.title).toMatchObject({
      default: expect.stringContaining('Sapling'),
      template: expect.stringContaining('%s'),
    });
  });

  it('titles the home page with what Sapling is, not only its name', () => {
    // "Sapling" alone is other products too; the title is the first thing a
    // search result shows.
    expect(rootMetadata.title).toMatchObject({ default: SITE_TITLE });
    expect(rootMetadata.openGraph).toMatchObject({ title: SITE_TITLE, url: '/' });
    expect(SITE_TITLE).toMatch(/study/i);
  });

  it('ships the OG image referenced by the metadata', () => {
    // metadataBase resolves relative image URLs against the deploy host, so
    // the file itself must exist in public/.
    expect(fs.existsSync(path.join(__dirname, '../../public/og.png'))).toBe(true);
  });
});

describe('#171 #616 per-page metadata', () => {
  it('found the route tree to check (a broken glob must not pass silently)', () => {
    expect(PUBLIC_SEGMENTS).toEqual([
      'about', 'careers', 'faq', 'gallery', 'news', 'privacy', 'terms', 'wiki',
    ]);
  });

  it.each(PUBLIC_SEGMENTS)('/%s has its own title, description and canonical', async segment => {
    const m = await metadataFor(segment);
    expect(m?.title).toBeTruthy();
    expect(m?.description).toBeTruthy();
    // Not merely truthy: inheriting the root's `/` is the bug (#616).
    expect(m?.alternates?.canonical).toBe(`/${segment}`);
  });

  // Metadata merges shallowly: a route with no `openGraph` of its own serves
  // the root's, so its link preview is the home page's title at `og:url` `/`.
  it.each(PUBLIC_SEGMENTS)("/%s's link preview describes that page", async segment => {
    const m = await metadataFor(segment);
    expect(m?.openGraph).toMatchObject({
      siteName: SITE_NAME,
      url: `/${segment}`,
      title: `${String(m?.title)} · ${SITE_NAME}`,
      description: m?.description,
      images: [OG_IMAGE],
    });
    expect(m?.twitter).toMatchObject({ title: `${String(m?.title)} · ${SITE_NAME}`, description: m?.description });
  });

  it('gives each public page a distinct title', async () => {
    const titles = await Promise.all(
      PUBLIC_SEGMENTS.map(async segment => String((await metadataFor(segment))?.title)),
    );
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).not.toContain(String(rootMetadata.title));
  });

  it.each(JOURNAL_FIXTURES.map(a => a.slug))('/news/%s canonicalises to itself', async slug => {
    const { generateMetadata } = await import('./(public)/news/[slug]/page');
    const meta = await generateMetadata({ params: Promise.resolve({ slug }) });
    expect(meta.alternates?.canonical).toBe(`/news/${slug}`);
    expect(meta.title).toBeTruthy();
    expect(meta.description).toBeTruthy();
  });

  it.each(JOURNAL_FIXTURES)('/news/$slug is titled and previewed as that article', async article => {
    const { generateMetadata } = await import('./(public)/news/[slug]/page');
    const meta = await generateMetadata({ params: Promise.resolve({ slug: article.slug }) });
    // The root template appends the site name; a suffix here printed two.
    expect(meta.title).toBe(article.title);
    expect(meta.openGraph).toMatchObject({
      type: 'article',
      url: `/news/${article.slug}`,
      title: `${article.title} · ${SITE_NAME}`,
      description: article.deck,
      publishedTime: article.publishedAt,
    });
  });

  // Skipped while JOBS is empty (no open roles) rather than deleted: the
  // assertion is still the one we want the moment a role goes back in.
  it.skipIf(JOBS.length === 0)('derives the job page title from the job', async () => {
    const job = JOBS[0];
    const meta = await slugMetadata({ params: Promise.resolve({ slug: job.slug }) });
    expect(String(meta.title)).toContain(job.title);
    expect(meta.description).toBeTruthy();
  });

  it('returns neutral metadata for an unknown slug', async () => {
    const meta = await slugMetadata({ params: Promise.resolve({ slug: 'does-not-exist' }) });
    expect(String(meta.title ?? '')).not.toContain('undefined');
  });
});

describe('#187 careers hard 404', () => {
  it('calls notFound() for an unknown slug', async () => {
    await expect(
      SlugPage({ params: Promise.resolve({ slug: 'does-not-exist' }) }),
    ).rejects.toBe(NOT_FOUND);
  });

  it.skipIf(JOBS.length === 0)('renders for a known slug', async () => {
    const el = await SlugPage({ params: Promise.resolve({ slug: JOBS[0].slug }) });
    expect(el).toBeTruthy();
  });
});

describe('/news/[slug] from the journal API', () => {
  it('prerenders the published slugs, and none (all on demand) when the API is down', async () => {
    const { generateStaticParams, dynamicParams } = await import('./(public)/news/[slug]/page');
    expect(dynamicParams).toBe(true);
    expect(await generateStaticParams()).toEqual(JOURNAL_FIXTURES.map(a => ({ slug: a.slug })));
    journalReachable = false;
    expect(await generateStaticParams()).toEqual([]);
  });

  it('renders a known slug and calls notFound() for an unknown one', async () => {
    const { default: ArticlePage, generateMetadata } = await import('./(public)/news/[slug]/page');
    expect(await ArticlePage({ params: Promise.resolve({ slug: JOURNAL_FIXTURES[0].slug }) })).toBeTruthy();
    await expect(ArticlePage({ params: Promise.resolve({ slug: 'no-such-post' }) })).rejects.toBe(NOT_FOUND);
    const meta = await generateMetadata({ params: Promise.resolve({ slug: 'no-such-post' }) });
    expect(String(meta.title)).toBe('Article not found');
    expect(meta.alternates).toBeUndefined();
  });
});

describe('#170 robots / sitemap / manifest', () => {
  it('robots allows the public surface and blocks the app shell', () => {
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
    const flat = rules.flatMap(rule => {
      const d = rule?.disallow;
      return Array.isArray(d) ? d : d ? [d] : [];
    });
    for (const p of ['/dashboard', '/api/', '/auth/', '/settings', '/flashcards', '/study']) {
      expect(flat.some(x => x.startsWith(p))).toBe(true);
    }
    expect(new Set(flat).size).toBe(flat.length); // no path listed twice
    expect(r.sitemap).toContain('/sitemap.xml');
  });

  it('robots blocks everything on staging', () => {
    process.env.DEPLOY_ENV = 'staging';
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules : [r.rules];
    expect(rules[0]?.disallow).toBe('/');
    expect(rules.every(rule => !rule?.allow)).toBe(true);
  });

  it('sitemap enumerates every public route, with the job and article slugs (#616)', async () => {
    const urls = (await sitemap()).map(e => e.url);
    const base = resolveSiteUrl(process.env);
    expect(urls).toContain(`${base}/`);
    // Derived from the tree, so a new public page is missing here until it is
    // added — the four that shipped unlisted are what #616 is about.
    for (const segment of PUBLIC_SEGMENTS) expect(urls).toContain(`${base}/${segment}`);
    for (const job of JOBS) expect(urls).toContain(`${base}/careers/${job.slug}`);
    for (const article of JOURNAL_FIXTURES) expect(urls).toContain(`${base}/news/${article.slug}`);
    expect(new Set(urls).size).toBe(urls.length); // no URL listed twice
    // Nothing private leaks into the sitemap.
    expect(urls.some(u => u.includes('/dashboard'))).toBe(false);
  });

  it('sitemap dates each article by its publish date', async () => {
    const entries = await sitemap();
    const base = resolveSiteUrl(process.env);
    for (const article of JOURNAL_FIXTURES) {
      const entry = entries.find(e => e.url === `${base}/news/${article.slug}`);
      expect(entry?.lastModified).toBe(article.publishedAt);
    }
  });

  it('sitemap still lists every static route when the journal API cannot answer', async () => {
    journalReachable = false;
    const urls = (await sitemap()).map(e => e.url);
    const base = resolveSiteUrl(process.env);
    for (const segment of PUBLIC_SEGMENTS) expect(urls).toContain(`${base}/${segment}`);
    expect(urls.some(u => u.includes('/news/'))).toBe(false);
  });

  it('manifest carries identity, colors and icons', () => {
    const m = manifest();
    expect(m.name).toContain('Sapling');
    expect(m.short_name).toBeTruthy();
    expect(m.start_url).toBe('/');
    expect(m.theme_color).toMatch(/^#/);
    expect(m.background_color).toMatch(/^#/);
    expect(m.icons?.length).toBeGreaterThan(0);
  });
});

describe('resolveSiteUrl', () => {
  it('defaults to production', () => {
    expect(resolveSiteUrl({})).toBe('https://saplinglearn.com');
  });
  it('derives staging from DEPLOY_ENV', () => {
    expect(resolveSiteUrl({ DEPLOY_ENV: 'staging' })).toBe('https://staging.saplinglearn.com');
  });
  it('falls back to NEXT_PUBLIC_SITE_URL only when DEPLOY_ENV is unset (local/preview)', () => {
    expect(resolveSiteUrl({ NEXT_PUBLIC_SITE_URL: 'http://localhost:3000/' })).toBe(
      'http://localhost:3000',
    );
  });
  it('DEPLOY_ENV beats a stray NEXT_PUBLIC_SITE_URL (ADR-0022 single knob)', () => {
    expect(
      resolveSiteUrl({
        DEPLOY_ENV: 'production',
        NEXT_PUBLIC_SITE_URL: 'https://staging.saplinglearn.com',
      }),
    ).toBe('https://saplinglearn.com');
  });
  it('the build-time explicit lock flags a cross-env NEXT_PUBLIC_SITE_URL', () => {
    const problems = checkFrontendDeployEnv({
      DEPLOY_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://staging.saplinglearn.com',
    });
    expect(problems.some(p => p.includes('NEXT_PUBLIC_SITE_URL'))).toBe(true);
    expect(checkFrontendDeployEnv({ DEPLOY_ENV: 'production' })).toEqual([]);
  });
});

describe('structured data on the public pages', () => {
  /** Every JSON-LD document in a rendered tree, parsed. */
  async function jsonLdIn(element: React.ReactNode): Promise<Record<string, unknown>[]> {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const html = renderToStaticMarkup(element);
    return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  }

  it('every public page names the organization and the website', async () => {
    const { default: PublicLayout } = await import('./(public)/layout');
    const docs = await jsonLdIn(PublicLayout({ children: null }));
    expect(docs.map(d => d['@type'])).toEqual(['Organization', 'WebSite']);
    expect(docs[0]).toMatchObject({ name: SITE_NAME, url: 'https://saplinglearn.com/' });
  });

  it('an article page describes itself as an Article', async () => {
    const { default: ArticlePage } = await import('./(public)/news/[slug]/page');
    const article = JOURNAL_FIXTURES[0];
    const docs = await jsonLdIn(await ArticlePage({ params: Promise.resolve({ slug: article.slug }) }));
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      '@type': 'Article',
      headline: article.title,
      datePublished: article.publishedAt,
      url: `https://saplinglearn.com/news/${article.slug}`,
    });
  });
});
