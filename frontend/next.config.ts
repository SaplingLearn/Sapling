import type { NextConfig } from "next";
// The dev-mode OpenNext hook lets `next dev` continue to work locally
// against Cloudflare bindings (R2/KV/env vars). See the guarded call at the
// foot of this file for why it is not simply invoked.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import { checkFrontendDeployEnv, resolveFrontendEnv } from "./src/lib/deployGuard";
import { TRAILING_SLASH_REDIRECT } from "./src/lib/trailingSlashRedirect";
import { securityHeaders } from "./src/lib/securityHeaders";
import { nonPublicHostNoindexRule } from "./src/lib/searchIndexing";

// Cross-check BEFORE deriving: checkFrontendDeployEnv's "explicit lock"
// branch exists to fail the build when DEPLOY_ENV disagrees with explicit
// BACKEND_URL/NEXT_PUBLIC_API_URL/COOKIE_DOMAIN vars (the "staging config on
// the prod worker" footgun). It must see the operator-provided env — running
// it after the derivation below would only ever see the already-corrected
// values, silently converting the fail-loud guard into an auto-correct that
// masks a wrong DEPLOY_ENV pasted into the other environment's build panel.
if (process.env.NODE_ENV === "production") {
  const deployProblems = checkFrontendDeployEnv(process.env);
  if (deployProblems.length) {
    throw new Error(
      "Frontend deploy-config guard failed:\n  - " +
        deployProblems.join("\n  - ") +
        "\nCheck the Cloudflare Workers Build variables and deploy command " +
        "(prod: 'npx wrangler deploy'; staging: 'npx wrangler deploy --env staging').",
    );
  }
}

// DEPLOY_ENV is the single knob: when a Workers Build sets DEPLOY_ENV=staging|
// production, the build-time BACKEND_URL (the /api rewrite target) and the
// inlined NEXT_PUBLIC_API_URL / COOKIE_DOMAIN are DERIVED from FRONTEND_ENVS so
// they cannot be half-set or point at the wrong environment. Setting these on
// process.env before Next reads them keeps NEXT_PUBLIC_* inlining consistent.
// When DEPLOY_ENV is unset we leave the explicit vars alone (local/docker, or a
// legacy build that sets BACKEND_URL directly).
const RESOLVED = resolveFrontendEnv(process.env);
if (RESOLVED.derived) {
  process.env.BACKEND_URL = RESOLVED.apiUrl;
  process.env.NEXT_PUBLIC_API_URL = RESOLVED.apiUrl;
  // COOKIE_DOMAIN is not set here any more: the session cookie is host-only
  // (sec2 M1); the legacy domain is derived where it is cleared.
}

// .trim() defends against a stray leading/trailing space in the build
// variable: an untrimmed " https://..." makes the /api rewrite destination
// start with a space, which Next rejects at build time as "Invalid rewrite
// found". Trimming makes the build tolerant; the guard below still rejects a
// genuinely malformed value.
const BACKEND_URL = (process.env.BACKEND_URL ?? "").trim() || "http://localhost:5000";

// Guard against the silent footgun that took staging's dashboard down: a
// deployment build (NODE_ENV=production) MUST set BACKEND_URL explicitly.
// Falling back to http://localhost:5000 bakes a :5000 port into the /api
// rewrite destination, which Next's path-to-regexp then misreads as a route
// param named "5000" ("TypeError: Expected \"5000\" to be a string") so every
// proxied /api/* call 500s at runtime. wrangler.toml [vars] is runtime-only and
// does NOT fix this — the rewrite is baked at build time. Fail the build loudly
// instead of shipping a worker that 500s on every API call.
if (process.env.NODE_ENV === "production") {
  const configured = (process.env.BACKEND_URL ?? "").trim();
  if (!configured) {
    throw new Error(
      "BACKEND_URL is required for production builds. Set it to the backend origin " +
        "(prod: https://api.saplinglearn.com, staging: https://api.staging.saplinglearn.com) " +
        "as a build-time env var or Cloudflare Workers Builds variable. Without it the /api " +
        "rewrite bakes http://localhost:5000 and every proxied API call 500s.",
    );
  }
  if (!/^https?:\/\//.test(configured)) {
    throw new Error(
      "BACKEND_URL must be an absolute http(s) origin, got " +
        JSON.stringify(process.env.BACKEND_URL) +
        ". A stray leading/trailing space is the usual cause (Next then rejects the " +
        "/api rewrite as 'Invalid rewrite found') — check the Cloudflare Workers Builds variable.",
    );
  }

  // The "staging config on the prod worker" cross-check runs ABOVE, before
  // the DEPLOY_ENV derivation mutates process.env — see the comment there.
}

// A sharded E2E run (`make e2e SHARDS=N`, scripts/e2e-shards.sh) serves one
// copy of the test-profile build per slot, each with that slot's backend and
// Supabase ports written in, and `next start` finds its copy through this
// variable. Local E2E only: no deployment build sets it, so every other build
// and server keeps `.next`.
const E2E_DIST_DIR = (process.env.E2E_NEXT_DIST_DIR ?? "").trim();

const nextConfig: NextConfig = {
  ...(E2E_DIST_DIR ? { distDir: E2E_DIST_DIR } : {}),
  // No Next.js dev tools badge in the corner of the page in development.
  devIndicators: false,
  // `next dev` blocks cross-origin requests for its /_next dev resources (HMR,
  // chunks, fonts) from any host but localhost, so opening the dev server by
  // LAN IP — e.g. from a phone — renders unhydrated with fallback fonts.
  // Comma-separated hosts in DEV_ALLOWED_ORIGINS opt in; dev-only, ignored by builds.
  allowedDevOrigins: (process.env.DEV_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean),
  // `standalone` is ignored by @opennextjs/cloudflare (it does its own
  // packaging), but keeping it lets `next build` alone still produce a
  // runnable Docker-style server if anyone ever deploys that way.
  output: "standalone",
  // three.js (the landing hero's WebGL scene) is ESM-only; it is imported
  // client-side only, but the server bundler still resolves the module graph,
  // so transpile it to keep the OpenNext worker build clean.
  transpilePackages: ["three"],
  // PostHog's endpoints end in a slash (`/ingest/e/`, `/ingest/flags/?v=2`);
  // Next's default trailing-slash redirect would 308 every analytics batch
  // before the /ingest route handler (src/app/ingest/[...path]/route.ts) sees
  // it. With this set, the page routes' own slash normalisation is kept by the
  // `redirects()` entry below instead.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      { source: "/api/auth/session", destination: "/api/auth/session" },
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` },
    ];
  },
  async redirects() {
    return [
      { source: "/auth", destination: "/", permanent: false },
      // The Tree page's tools live on the dashboard's graph now (#950). Old
      // links keep their query: `?node=` or `?suggest=` opens that concept's
      // card. Temporary (307), so browsers don't cache it for good.
      { source: "/tree", destination: "/dashboard", permanent: false },
      // Stand-in for the trailing-slash redirect `skipTrailingSlashRedirect`
      // turns off (see above): Next's `trailingSlash: false` built-in, for
      // every path except `/ingest/*` (PostHog's endpoints need the slash).
      // The rule and why it is shaped that way: src/lib/trailingSlashRedirect.ts.
      TRAILING_SLASH_REDIRECT,
    ];
  },
  // HSTS, nosniff, referrer, framing, permissions and the CSP (enforced +
  // report-only) — the set and the reasoning behind each value live in
  // src/lib/securityHeaders.ts, pinned by its test. Evaluated at build time,
  // so the CSP names the build's NEXT_PUBLIC_SUPABASE_URL project.
  //
  // The second entry keeps every host but the public site out of search
  // results (`X-Robots-Tag: noindex` on *.workers.dev, previews, staging):
  // src/lib/searchIndexing.ts.
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders(process.env) },
      nonPublicHostNoindexRule(),
    ];
  },
};

/*
 * Dev only — and the guard is load-bearing, not tidiness.
 *
 * This runs on every load of this config, `next build` included, and it boots
 * a Miniflare/workerd runtime to expose Cloudflare bindings. When that runtime
 * cannot start, the failure is an unhandled rejection that takes the build
 * down with it:
 *
 *   *** std::terminate() called with no exception
 *   MiniflareCoreError [ERR_RUNTIME_FAILURE]: The Workers runtime failed to start
 *
 * which is what `npm run build` does on at least one Windows machine here —
 * and with it `build:test`, and so the whole local E2E lane. Isolated, it is
 * not this project's config: `getPlatformProxy` against a minimal wrangler
 * file with no `main`, no assets and no secrets fails identically, so workerd
 * simply cannot start there. (`workerd --version` still answers, because that
 * never boots the runtime.)
 *
 * The hook is documented as being for the dev server, nothing in `src/` calls
 * `getCloudflareContext`, and `wrangler.toml` declares no bindings, so a
 * production build has nothing to gain from it. Deployed builds get their
 * bindings from the worker entrypoint, not from this.
 *
 * Note the comment this replaced claimed it was a "safe no-op in prod builds".
 * It was not; it was an unguarded call that happened not to have crashed yet.
 */
if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}

export default nextConfig;
