/**
 * The Sapling Journal, read from the backend (GET /api/journal).
 *
 * Server-only: pages, generateMetadata, generateStaticParams and the sitemap
 * call it; client components get the articles as props. (The project has no
 * `server-only` package, so nothing enforces that at build time: do not
 * import this from a `'use client'` file.)
 *
 * The list read never throws. A network error, a timeout, a 5xx or a body that is not the
 * expected shape yields the last list that was read (an empty one if none is
 * cached) and one log line per outage, so a page keeps its articles, or
 * renders its empty state, instead of failing, and `next build` passes with no
 * backend reachable. One article is different: see JournalUnavailableError.
 *
 * Freshness. Each fetch asks for `revalidate: 300` and the `journal` tag, and
 * the journal routes export `revalidate = 300` to match. On Cloudflare the
 * pages and these reads are stored in R2 (open-next.config.ts), so an article
 * published, edited or withdrawn shows within about 600 s: a page can be
 * rendered from a read that is already up to 300 s old, and is then kept 300 s
 * itself. The first request after that still gets the old page and starts the
 * re-render.
 * `revalidateTag('journal')` would flush it at once, but does nothing until a
 * tag cache is configured there too. A Worker preview has no bucket and
 * renders every request.
 */
import { cache } from 'react';
import { resolveFrontendEnv } from '@/lib/deployGuard';
import type { JournalArticle } from '@/lib/landing/journalArticles';
import { SLUG_PATTERN, parseArticle, parseArticleList } from './validate';

/** Seconds a cached read stays fresh where a cache exists (see above). */
export const JOURNAL_REVALIDATE_SECONDS = 300;
/** Cache tag on every journal read, for `revalidateTag`. */
export const JOURNAL_CACHE_TAG = 'journal';

/** Bounds a build or a render against a backend that never answers. */
const TIMEOUT_MS = 5000;

/**
 * The backend origin, resolved the way the middleware and the session route
 * resolve it (DEPLOY_ENV, else BACKEND_URL, else NEXT_PUBLIC_API_URL), and
 * read per call so a runtime `[vars]` value counts. Empty when none is set
 * (a production build cannot be: next.config.ts requires BACKEND_URL).
 */
function backendOrigin(): string {
  const { apiUrl } = resolveFrontendEnv(process.env as Record<string, string | undefined>);
  return apiUrl.replace(/\/+$/, '');
}

// One line per outage, not one per request: cleared by the next success.
let failing = false;

function reportFailure(path: string, reason: string): void {
  if (failing) return;
  failing = true;
  console.warn(`[journal] GET ${path} failed (${reason}); serving the last articles read, if any, until it recovers`);
}

type Outcome = { ok: true; body: unknown } | { ok: false; notFound: boolean };

async function getJson(path: string): Promise<Outcome> {
  const origin = backendOrigin();
  if (!origin) {
    reportFailure(path, 'no backend origin: set BACKEND_URL');
    return { ok: false, notFound: false };
  }
  let res: Response;
  try {
    res = await fetch(`${origin}${path}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: JOURNAL_REVALIDATE_SECONDS, tags: [JOURNAL_CACHE_TAG] },
    });
  } catch (err) {
    reportFailure(path, err instanceof Error ? err.name : 'network error');
    return { ok: false, notFound: false };
  }
  if (res.status === 404) return { ok: false, notFound: true };
  if (!res.ok) {
    reportFailure(path, `HTTP ${res.status}`);
    return { ok: false, notFound: false };
  }
  try {
    const body: unknown = await res.json();
    return { ok: true, body };
  } catch {
    reportFailure(path, 'invalid JSON');
    return { ok: false, notFound: false };
  }
}

/** How long the last good list may stand in for an API that is down. */
const LAST_GOOD_SECONDS = 30 * 24 * 60 * 60;

/**
 * The last list the API answered with, from the fetch cache, or null.
 *
 * Without it, a page re-rendered while the API is down is stored with no
 * articles, over a good copy. The signal is already aborted, so this can only
 * read the cache: a miss rejects instead of asking the API again. The list
 * only: on a single article it could bring back a withdrawn one.
 */
async function lastGoodList(path: string): Promise<JournalArticle[] | null> {
  const origin = backendOrigin();
  if (!origin) return null;
  try {
    const res = await fetch(`${origin}${path}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.abort(),
      next: { revalidate: LAST_GOOD_SECONDS, tags: [JOURNAL_CACHE_TAG] },
    });
    return res.ok ? parseArticleList(await res.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Every published article, newest first. When the API cannot answer: the last
 * list it did answer with, else [].
 */
export const getJournalArticles = cache(async (): Promise<JournalArticle[]> => {
  const path = '/api/journal';
  const res = await getJson(path);
  if (!res.ok) return (await lastGoodList(path)) ?? [];
  const articles = parseArticleList(res.body);
  if (!articles) {
    reportFailure(path, 'unexpected response shape');
    return [];
  }
  failing = false;
  return articles;
});

/**
 * The article read failed for a reason other than "no such article" (an
 * outage, a 429, a 5xx). Thrown rather than returned as null, so the page
 * shows the retryable error boundary instead of a 404 for a post that exists.
 */
export class JournalUnavailableError extends Error {
  constructor(slug: string) {
    super(`journal article "${slug}" is temporarily unavailable`);
    this.name = 'JournalUnavailableError';
  }
}

/**
 * One published article, or null for an unknown slug or a malformed article.
 * Throws `JournalUnavailableError` when the API cannot answer. Wrapped in
 * React `cache` so a page and its generateMetadata share one read per request.
 */
export const getJournalArticle = cache(async (slug: string): Promise<JournalArticle | null> => {
  // Not a slug the backend could hold: no request for it.
  if (!SLUG_PATTERN.test(slug)) return null;
  const path = `/api/journal/${encodeURIComponent(slug)}`;
  const res = await getJson(path);
  if (!res.ok) {
    if (res.notFound) return null;
    throw new JournalUnavailableError(slug);
  }
  failing = false;
  const article = parseArticle(res.body);
  return article && article.slug === slug ? article : null;
});
