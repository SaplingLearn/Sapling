/**
 * Which hosts search engines may index, as a next.config.ts `headers()` rule.
 *
 * The same build is reachable on more than its real address: every production
 * deploy also answers on the worker's `*.workers.dev` URL and on a preview URL
 * per version (`<hash>-frontend.<account>.workers.dev`). Those copies were
 * crawled and showed up in search results beside saplinglearn.com, some with
 * months-old copy. robots.txt cannot fix it: it is the same file on every
 * host, and a page that is merely disallowed can still be listed by its URL.
 *
 * So any host that is not the public site answers every route with
 * `X-Robots-Tag: noindex, nofollow`. A crawler has to be ALLOWED to fetch a
 * page to see that header, which is why this pairs with robots.ts allowing the
 * public pages rather than with a blanket disallow. Staging and local hosts get
 * the header too; nothing there should be indexed either.
 *
 * Evaluated at build time like the security headers, and pure, so the rule is
 * pinned by searchIndexing.test.ts.
 */
import { FRONTEND_ENVS } from './deployGuard';

const PUBLIC_HOST = new URL(FRONTEND_ENVS.production.siteUrl).hostname;

/** The hosts whose pages may be indexed: the public site and its `www` twin. */
export const INDEXABLE_HOSTS: readonly string[] = [PUBLIC_HOST, `www.${PUBLIC_HOST}`];

export const NOINDEX_HEADER = { key: 'X-Robots-Tag', value: 'noindex, nofollow' } as const;

/** Next matches a `host` condition as the regex `^value$`, so escape the dots. */
const asHostPattern = (host: string) => host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The `headers()` entry: every path, on any host that is not indexable. All
 * `missing` items must fail to match for the rule to apply, so listing each
 * indexable host means "none of them".
 */
export function nonPublicHostNoindexRule() {
  return {
    source: '/:path*',
    missing: INDEXABLE_HOSTS.map(host => ({ type: 'host' as const, value: asHostPattern(host) })),
    headers: [NOINDEX_HEADER],
  };
}

/** Whether a request host gets the noindex header. Mirrors the rule above for tests. */
export function isIndexableHost(host: string | null | undefined): boolean {
  const name = (host ?? '').trim().toLowerCase().split(':')[0];
  return INDEXABLE_HOSTS.includes(name);
}
