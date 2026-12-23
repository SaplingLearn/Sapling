import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import {
  backendSessionCookieHeader,
  hostOnlyCookieOptions,
  readSessionCookie,
  sessionCookieName,
} from '@/lib/sessionCookie'
import {
  SESSION_MAX_AGE,
  SESSION_RENEW_AFTER,
  signSession,
  verifySession,
  type VerifiedSession,
} from '@/lib/sessionToken'
import { SIGNIN_START_PATH } from '@/lib/signinStart'
import { resolveFrontendEnv, detectHostConfigMismatch } from '@/lib/deployGuard'
import { isAppShellRoute, isOnboardingRoute } from '@/lib/appRoutes'

// Every route in the (shell) group is gated here — the list is
// lib/appRoutes.ts SHELL_PREFIXES (one source for middleware, robots, the
// UserProvider and analytics). #189: /profile/[userId] was once missing from
// both this list and config.matcher, so the middleware never ran there and an
// unauthenticated visitor could enumerate /profile/<any-id>; middleware.test.ts
// now pins config.matcher to SHELL_PREFIXES plus /onboarding.
//
// Onboarding is enforced (owner decision, 2026-11-12) off the same /me read:
// an approved account that hasn't finished onboarding is sent from the shell
// to /onboarding, and one that has finished is sent from /onboarding to
// /dashboard. /onboarding is gated like the shell otherwise (sign-in first).
// Only a definite answer redirects; a missing field lets the request through.

// This middleware runs on the SERVER, so it needs an origin reachable from the
// server — which is not always the browser-facing one. Under docker compose the
// backend is http://backend:5000 on the compose network but http://localhost:5000
// from the host browser, so NEXT_PUBLIC_API_URL (inlined for the browser) is not
// resolvable here. BACKEND_URL is the server-side origin and is preferred.
// In prod/staging the two are identical (frontend/wrangler.toml) so this is a
// no-op there; the NEXT_PUBLIC_API_URL fallback keeps any env that only sets
// that one working. .trim() mirrors next.config.ts's defense against a stray
// space in a deploy variable.
//
// DEPLOY_ENV is the single source of truth: when set (wrangler.toml `[vars]` /
// `[env.staging.vars]`) the backend origin is derived from FRONTEND_ENVS so it
// cannot drift from the deployed environment. When unset (docker/local) it
// falls back to BACKEND_URL, then NEXT_PUBLIC_API_URL — the original behaviour.
const RESOLVED = resolveFrontendEnv(process.env as Record<string, string | undefined>)
const API_URL = RESOLVED.apiUrl

// sec2 M2: every sign-in starts at the same-origin /auth/start, which sets
// this browser's sign-in nonce cookie before handing on to the backend's
// /api/auth/google (it also supplies `return_to`, for PR previews). The
// handoff that comes back is exchanged only together with that cookie.
function googleAuthRedirect(request: NextRequest) {
  if (!API_URL) return null
  return new URL(SIGNIN_START_PATH, request.url).toString()
}

function redirectToSignin(request: NextRequest, errorCode?: string) {
  const g = googleAuthRedirect(request)
  if (g && !errorCode) return NextResponse.redirect(g)
  const u = new URL('/', request.url)
  if (errorCode) u.searchParams.set('error', errorCode)
  return NextResponse.redirect(u)
}

/** Where an approved account's onboarding state sends this request, if anywhere. */
function onboardingGate(request: NextRequest, completed: unknown): NextResponse | null {
  const onboarding = isOnboardingRoute(request.nextUrl.pathname)
  if (onboarding && completed === true) return NextResponse.redirect(new URL('/dashboard', request.url))
  if (!onboarding && completed === false) return NextResponse.redirect(new URL('/onboarding', request.url))
  return null
}

type MeAnswer =
  | { kind: 'dead' }
  | { kind: 'unknown' }
  | { kind: 'ok'; data: { is_approved?: unknown; onboarding_completed?: unknown } }

/**
 * GET /api/auth/me for this session. #756: only a DEFINITIVE answer about the
 * session is `dead` — 401 (no live session: expired, deleted account) or 404
 * (no user row), the same two statuses UserContext treats as a dead identity.
 * A 5xx, a 429, a timeout, a network error or an unreadable body says nothing
 * about the session: `unknown`.
 */
async function readMe(token: string, userId: string, timeoutMs = 3000): Promise<MeAnswer> {
  let res: Response
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      res = await fetch(
        `${API_URL}/api/auth/me?user_id=${encodeURIComponent(userId)}`,
        { signal: controller.signal, headers: { Cookie: backendSessionCookieHeader(token) } },
      )
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return { kind: 'unknown' }
  }
  if (res.status === 401 || res.status === 404) return { kind: 'dead' }
  if (!res.ok) return { kind: 'unknown' }
  try {
    return { kind: 'ok', data: await res.json() }
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * How far before the /me check a renewed session's `iat` is dated, in seconds.
 * Sign-out revokes every session issued before it (`users.sessions_valid_after`),
 * but a backend replica can answer /me from its account cache for up to
 * ACCOUNT_STATE_TTL_SECONDS (30 s, backend services/auth_guard.py) after a
 * sign-out on another one. Dating the renewal 60 s before the check — that TTL
 * plus room for the two machines' clocks — puts it before any sign-out /me
 * could have missed, so the sign-out still revokes it.
 */
const RENEWAL_BACKDATE_SECONDS = 60

/**
 * Renew a live session (sliding expiry): once it is older than
 * SESSION_RENEW_AFTER, set a fresh one on `response` — a new `iat`, the same
 * `auth_time` (so the admin step-up and the 90-day limit still count from the
 * Google sign-in). Called only after /me confirmed the session, so a revoked,
 * expired or deleted account is never renewed. A session from the legacy
 * domain-wide cookie is left to run out. Minting failure leaves the response
 * as it is: the old session still works until it expires.
 *
 * Only on a page load (`shouldRenewOn`): a background request — a router
 * prefetch, an RSC fetch, a speculative load — still in flight when the
 * student signs out could land its fresh cookie after the sign-out cleared the
 * old one; a page load cannot, because its tab is navigating away. (A sign-out
 * the backend recorded would still revoke a renewal that lands late — it is
 * dated before the check — but a sign-out that only cleared the cookie would
 * not.) An active student loads pages often enough: renewal needs one a day.
 *
 * The response then carries a session token, so no cache may keep it:
 * `Cache-Control: private, no-store`.
 */
/**
 * Whether this request is a page load, the only kind that renews. Browsers
 * mark one `Sec-Fetch-Dest: document`; the router's fetches (navigations and
 * prefetches alike) are `empty`. Next strips its own `rsc` and
 * `next-router-prefetch` headers before the middleware runs, so they cannot
 * tell the two apart here. A browser too old to send `Sec-Fetch-Dest` renews
 * on every request it makes. A speculative page load (`Sec-Purpose` /
 * `Purpose: prefetch`) is not a visit.
 */
function shouldRenewOn(request: NextRequest): boolean {
  const h = request.headers
  if (h.get('purpose') === 'prefetch' || (h.get('sec-purpose') ?? '').includes('prefetch')) return false
  const dest = h.get('sec-fetch-dest')
  return dest === null || dest === 'document'
}

async function renewIfDue(
  response: NextResponse,
  request: NextRequest,
  session: VerifiedSession,
  legacy: boolean,
  checkedAt: number,
): Promise<NextResponse> {
  if (legacy || !shouldRenewOn(request)) return response
  if (checkedAt - session.issuedAt < SESSION_RENEW_AFTER) return response
  try {
    const token = await signSession(session.userId, {
      authTime: session.authTime,
      issuedAt: checkedAt - RENEWAL_BACKDATE_SECONDS,
    })
    response.cookies.set(sessionCookieName(request), token, hostOnlyCookieOptions(request, SESSION_MAX_AGE))
    response.headers.set('Cache-Control', 'private, no-store')
  } catch {
    // keep the current session
  }
  return response
}

/**
 * The landing (`/`) for a visitor who is already signed in: an approved
 * account goes straight into the app — /dashboard, or /onboarding if it has
 * not finished onboarding — instead of being shown a Sign In button for a
 * session it already holds. Everything else sees the landing, untouched:
 * no cookie (no backend call at all), a session that doesn't verify or that
 * /me can't confirm, an unapproved account (/pending's "Back to home" leads
 * here; sending it back to /pending would trap it), a `?error=` landing,
 * whose sign-in box must open to say what went wrong, and a `?signin=` one,
 * which asks for the box: Onboarding sends a student there when its own page
 * believes it is signed out, and redirecting back would bounce between the two,
 * and a `?home=` one, which is the app's own way back out: the shell's Sapling
 * logo links there so a signed-in student can reach the landing, and sending
 * it to /dashboard would make that link a no-op.
 *
 * The landing waits on /me only briefly (LANDING_ME_TIMEOUT_MS): a slow
 * backend shows the landing, with its "Open app", rather than holding it.
 * A worker wired to the wrong environment makes no call at all (the shell
 * path's `env_misconfig` check, without the error page).
 */
const LANDING_ME_TIMEOUT_MS = 1000

async function landingForSignedIn(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams
  if (params.has('error') || params.has('signin') || params.has('home') || !API_URL) return NextResponse.next()
  if (detectHostConfigMismatch(request.nextUrl.hostname, API_URL)) return NextResponse.next()
  const presented = readSessionCookie(request)
  if (!presented) return NextResponse.next()
  const session = await verifySession(presented.token, { legacyCookie: presented.legacy })
  if (!session) return NextResponse.next()
  const checkedAt = Date.now() / 1000
  const me = await readMe(presented.token, session.userId, LANDING_ME_TIMEOUT_MS)
  if (me.kind !== 'ok') return NextResponse.next()
  const completed = me.data?.is_approved === true ? me.data.onboarding_completed : undefined
  const response =
    completed === true ? NextResponse.redirect(new URL('/dashboard', request.url))
    : completed === false ? NextResponse.redirect(new URL('/onboarding', request.url))
    : NextResponse.next()
  return renewIfDue(response, request, session, presented.legacy, checkedAt)
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname === '/') return landingForSignedIn(request)

  const isProtected = isAppShellRoute(pathname) || isOnboardingRoute(pathname)
  if (!isProtected) return NextResponse.next()

  // Defence-in-depth for the "wrong environment on this worker" deploy footgun:
  // if the host we're serving belongs to one environment (e.g. staging.*) but
  // API_URL points at another's backend (e.g. prod api.*), sign-in silently
  // fails — the backend can't validate a session cookie signed with the other
  // env's SESSION_SECRET, which surfaced as a mystery `session_expired` on
  // staging. Fail with a distinct, greppable code and a loud server log instead.
  const mismatch = detectHostConfigMismatch(request.nextUrl.hostname, API_URL)
  if (mismatch) {
    console.error(
      `[sapling] deploy misconfiguration: ${mismatch}. This worker is serving the ` +
        'wrong environment — redeploy with the correct DEPLOY_ENV build variable and ' +
        '`wrangler deploy --env <env>`, and confirm the custom-domain route binding. ' +
        'See docs/decisions/0022-deploy-env-single-source-of-truth.md.',
    )
    return redirectToSignin(request, 'env_misconfig')
  }

  // sec2 M1: `__Host-sapling_session` over https (the legacy domain-wide
  // cookie only for a session minted before it), the plain name over http.
  const presented = readSessionCookie(request)
  if (!presented) return redirectToSignin(request)
  const token = presented.token

  const session = await verifySession(token, { legacyCookie: presented.legacy })
  if (!session) return redirectToSignin(request, 'session_expired')

  if (!API_URL) return redirectToSignin(request, 'google_not_configured')
  // #756: only a definitive /me answer ends the session here; an `unknown`
  // one lets the request through: the backend guard still enforces on every
  // API call, and a backend blip no longer bounces a signed-in student to the
  // landing.
  const checkedAt = Date.now() / 1000
  const me = await readMe(token, session.userId)
  if (me.kind === 'dead') return redirectToSignin(request, 'session_expired')
  if (me.kind === 'unknown') return NextResponse.next()
  const data = me.data
  const response =
    data?.is_approved !== true
      ? NextResponse.redirect(new URL('/pending', request.url))
      : onboardingGate(request, data.onboarding_completed) ?? NextResponse.next()
  return renewIfDue(response, request, session, presented.legacy, checkedAt)
}

export const config = {
  matcher: [
    '/',
    '/dashboard/:path*', '/learn/:path*', '/quiz/:path*', '/study/:path*',
    '/flashcards/:path*',
    '/library/:path*',
    '/calendar/:path*', '/social/:path*',
    '/settings/:path*', '/achievements/:path*',
    '/admin/:path*',
    '/gradebook/:path*', '/course-planner/:path*', '/notetaker/:path*',
    '/profile/:path*',
    '/onboarding/:path*'
  ]
}
