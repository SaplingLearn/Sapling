/**
 * Public SEO surface (#169 #170 #187): the App Router special files resolve,
 * the careers slug page hard-404s, each page's link preview and structured
 * data describe that page, and only the public site's host may be indexed.
 * Pure HTTP asserts against the built
 * frontend — no auth, no DB dependence beyond the fixture baseline.
 */
import { expect, test } from "./support/fixtures";

// A crawler is signed out. With the seeded student's session, `/` now
// redirects into the app and these asserts would read the dashboard's HTML.
test.use({ storageState: { cookies: [], origins: [] } });

test("robots.txt allows the public surface and points at the sitemap", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("Sitemap:");
  expect(body).toContain("Disallow: /dashboard");
  expect(body).toContain("Disallow: /api/");
});

test("sitemap.xml enumerates the public routes and nothing private", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toContain("/about");
  expect(body).toContain("/careers");
  expect(body).not.toContain("/dashboard");
});

test("manifest.webmanifest carries the brand identity", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const manifest = await res.json();
  expect(manifest.name).toContain("Sapling");
  expect(manifest.theme_color).toBe("#445D22");
});

test("careers slugs from the sitemap resolve; unknown slugs hard-404 (#187)", async ({
  request,
}) => {
  // The sitemap spreads one entry per open role. There need not be any —
  // careers/jobs.ts is empty while nothing is hiring — so a listed slug must
  // resolve, but an empty listing is the correct sitemap, not a failure. The
  // hard-404 on an unknown slug holds either way.
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const slugUrl = sitemap.match(/<loc>([^<]*\/careers\/[^<]+)<\/loc>/)?.[1];
  if (slugUrl) {
    const known = await request.get(new URL(slugUrl).pathname);
    expect(known.status()).toBe(200);
  }

  const unknown = await request.get("/careers/definitely-not-a-job");
  expect(unknown.status()).toBe(404);
});

test("landing page ships social cards and a canonical URL (#169)", async ({ request }) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain('property="og:image"');
  expect(html).toContain("/og.png");
  expect(html).toContain('name="twitter:card"');
  expect(html).toContain('rel="canonical"');
});

test("the landing page's title says what Sapling is", async ({ request }) => {
  const html = await (await request.get("/")).text();
  expect(html).toContain("<title>Sapling: AI study companion for college courses</title>");
});

test("a public page's link preview is its own, not the home page's", async ({ request }) => {
  // Metadata merges shallowly: without its own openGraph a route served the
  // root's, so /faq previewed as the home page at og:url "/".
  const html = await (await request.get("/faq")).text();
  expect(html).toContain("<title>FAQ · Sapling</title>");
  expect(html).toMatch(/<meta property="og:title" content="FAQ · Sapling"/);
  expect(html).toMatch(/<meta property="og:url" content="[^"]*\/faq"/);
  expect(html).toContain('property="og:image"');
});

/** Every JSON-LD document in a page's raw HTML, parsed. */
function jsonLd(html: string): Record<string, unknown>[] {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1]) as Record<string, unknown>,
  );
}

test("public pages carry structured data: who publishes the site, and the app on the landing", async ({
  request,
}) => {
  const home = jsonLd(await (await request.get("/")).text()).map((d) => d["@type"]);
  expect(home).toEqual(expect.arrayContaining(["Organization", "WebSite", "SoftwareApplication"]));

  const about = jsonLd(await (await request.get("/about")).text()).map((d) => d["@type"]);
  expect(about).toEqual(expect.arrayContaining(["Organization", "WebSite"]));
  expect(about).not.toContain("SoftwareApplication");
});

test("a host that is not the public site is never indexed", async ({ request }) => {
  // The E2E slot's own host (127.0.0.1) stands in for *.workers.dev: any host
  // but saplinglearn.com answers noindex (src/lib/searchIndexing.ts).
  for (const path of ["/", "/faq", "/robots.txt"]) {
    const res = await request.get(path);
    expect(res.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
  }
});

/**
 * The actual SSR guard (#344 review #5, retargeted for the v5 landing).
 *
 * The assertions above were previously described as "the guard on not breaking
 * SSR", but they aren't: og:image / twitter:card / canonical are emitted by the
 * Metadata API whether or not any component server-renders.
 *
 * This test originally guarded `KnowledgeGraphDemo`, mounted through
 * `next/dynamic`, against someone reaching for `ssr: false` the moment a
 * hydration warning appeared — which would leave every other spec green while
 * silently dropping the section's copy out of the crawled HTML. The v5 landing
 * replaced that component, but the failure mode is unchanged and is in fact
 * sharper: the page is a client component whose visuals are canvas and WebGL,
 * so essentially all of its crawlable payload is the prose asserted below. Wrap
 * the page (or the hero) in a `ssr: false` dynamic import and this is the only
 * spec that notices.
 *
 * Assert on the RAW response body, before any JS runs. Note what is NOT
 * asserted: the tagline is empty on the server because it types itself in on
 * the client, and the wordmark is a drawing, so the h1's off-screen text (what
 * Sapling is, in words) is checked here in their place. The tree hero has no lede, so its
 * crawlable text is the CTA; the constellation act's captions and the stage
 * below it (the study loop, the questions, the closing call to action) carry
 * the product claims.
 */
test("the landing page's copy is in the server-rendered HTML (#344)", async ({ request }) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  const html = await res.text();

  // the wordmark is a drawing, so the h1's words are its off-screen text
  expect(html, "the h1's text must survive SSR").toMatch(
    /<h1[^>]*><span class="sr-only">Sapling, the AI study companion for college courses<\/span>/,
  );

  // the hero's CTA, then the constellation act's statement and its key
  expect(html).toContain("Join the beta");
  expect(html, "the act's statement is the page's primary SEO payload").toContain(
    "Your semester, one map Updated after every quiz",
  );
  expect(html).toContain("Mastered");

  // the stage below states what the product does, step by step, then closes
  expect(html).toContain("Fix a weak topic");
  expect(html).toContain("The tutor explains, using your notes");
  expect(html).toContain("Common questions");
  expect(html).toContain("Start growing");
});
