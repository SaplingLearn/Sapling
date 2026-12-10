'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getPendingStatus, joinWaitlistFromPending } from '@/lib/api';
import { signInStartPath } from '@/lib/signinStart';
import { statusOf } from '@/lib/errorMessage';
import { clearPendingToken, readPendingToken, stashPendingToken } from '@/lib/pendingToken';
import Link from 'next/link';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { WaitlistArt } from '@/components/journal/WaitlistArt';
import { PendingContent, type PendingView, viewKey } from '@/components/waitlist/PendingViews';
import { Eyebrow, QUIET_BUTTON, WaitlistPerks } from '@/components/waitlist/WaitlistParts';
import { cn } from '@/lib/cn';

/**
 * The approval gate — where a Google sign-in lands when the account isn't
 * approved yet.
 *
 * The backend can't hand us a session for an unapproved account, so it hands
 * a short-lived pending token instead (`lib/pendingToken.ts`): on the URL as
 * `?t=` for a same-tab sign-in, stashed by the callback/SignInModal for a
 * popup one. With it the page asks whether the sign-in email is already on
 * the waitlist and, if not, offers to put it there — no retyping. Without one
 * (expired, a direct visit, the middleware bouncing a revoked session here)
 * it can only point back to sign-in.
 *
 * #757: once an admin approves the address, the status says so and the page
 * offers a fresh sign-in (the pending token is never a session).
 *
 * The heading says where they stand: "Join the waitlist" until they are on
 * it, "You're on the waitlist" once they are (just joined included), "You're
 * approved" after #757's approval. Only a standing the page cannot read (no
 * token, an expired one, a network failure) keeps "Your account isn't
 * approved yet". Each standing's content lives in
 * components/waitlist/PendingViews.tsx and is announced by the live region
 * around it. Once on the list it says what happens next, beside the perks
 * the beta dialog lists (both from `lib/landing/waitlist.ts`).
 *
 * It is a public page in look (`.public-surface`, the moss and leaf tokens,
 * the wordmark home and a footer), like the beta dialog it pairs with.
 *
 * The waitlist drawing (the journal's `waitlist` motif, components/journal)
 * rises in once and the message steps in behind it (`.pending-*` in
 * components.css), settling in ~560ms. One-shot CSS animation on purpose:
 * the global prefers-reduced-motion reset collapses CSS animation
 * automatically, where a JS-driven entrance would have to re-implement that
 * guard itself.
 */
type View = PendingView;

export default function PendingPage() {
  const router = useRouter();
  const { signOut } = useUser();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [token, setToken] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinFailed, setJoinFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // A same-tab sign-in arrives as /pending?t=<token>. Stash it, then strip
    // it from the address bar so it doesn't linger in history; a reload reads
    // the stash instead.
    const fromUrl = new URLSearchParams(window.location.search).get('t');
    if (fromUrl) {
      stashPendingToken(fromUrl);
      router.replace('/pending');
    }
    const t = fromUrl || readPendingToken();
    setToken(t);
    if (!t) {
      setView({ kind: 'unknown' });
      return;
    }

    getPendingStatus(t)
      .then((s) => {
        if (cancelled) return;
        if (s.approved) {
          setView({ kind: 'approved', email: s.email });
          return;
        }
        setView({ kind: 'status', email: s.email, onWaitlist: s.on_waitlist, justJoined: false });
      })
      .catch((err) => {
        if (cancelled) return;
        // An expired or invalid token won't get better on a reload.
        if (statusOf(err) === 401) clearPendingToken();
        setView({ kind: 'unknown' });
      });

    return () => {
      cancelled = true;
    };
  // Runs once on arrival: `router` is stable, and re-reading the URL after
  // our own replace would only find it already stripped.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleJoin() {
    if (!token || joining) return;
    setJoining(true);
    setJoinFailed(false);
    try {
      const s = await joinWaitlistFromPending(token);
      setView(s.approved
        ? { kind: 'approved', email: s.email }
        : { kind: 'status', email: s.email, onWaitlist: s.on_waitlist, justJoined: true });
    } catch (err) {
      if (statusOf(err) === 401) {
        // The token expired while they read the page: only a fresh sign-in
        // can mint another.
        clearPendingToken();
        setView({ kind: 'unknown' });
      } else {
        setJoinFailed(true);
      }
    } finally {
      setJoining(false);
    }
  }

  function handleSignInAgain() {
    // Same-tab Google sign-in, as SignInModal's fallback does; the token
    // has done its job.
    clearPendingToken();
    window.location.assign(signInStartPath());
  }

  async function handleSignOut() {
    clearPendingToken();
    await signOut();
    router.replace('/');
  }

  const status = view.kind === 'status' || view.kind === 'approved';
  return (
    <div
      data-testid="pending-gate"
      className="public-surface flex min-h-screen flex-col text-moss-900 [background:radial-gradient(ellipse_at_top,_var(--color-leaf-50)_0%,_var(--color-moss-25)_55%)]"
    >
      <header className="mx-auto flex w-full max-w-5xl items-center px-5 pt-5 md:px-8 md:pt-7">
        <Link href="/" aria-label="Sapling home" className="rounded-md">
          <SaplingWordmark width={92} decorative />
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-3 py-6 md:px-6 md:py-10">
        <div className={cn('card pending-card grid w-full max-w-4xl gap-2 overflow-hidden rounded-xl border-white bg-white p-2 shadow-lg md:grid-cols-2', view.kind === 'approved' && 'ring-4 ring-leaf-100')}>
          {/* the drawing, and once their standing is known the perks, in an inset panel */}
          <aside className="flex flex-col justify-center gap-6 rounded-lg bg-leaf-50 p-4 md:p-8">
            <WaitlistArt className="pending-art aspect-[2/1] rounded-md border border-white shadow-sm md:aspect-video" />
            {view.kind === 'status' && (
              <div className="pending-step hidden flex-col gap-4 md:flex">
                <Eyebrow>On the list you get</Eyebrow>
                <WaitlistPerks />
              </div>
            )}
          </aside>

          <section className="flex flex-col justify-center gap-8 px-4 pt-4 pb-3 md:px-8 md:py-8">
            <div aria-live="polite" aria-busy={view.kind === 'loading'}>
              <div key={viewKey(view)} className="pending-step">
                <PendingContent
                  view={view}
                  joining={joining}
                  joinFailed={joinFailed}
                  onJoin={handleJoin}
                  onHome={() => router.replace('/')}
                  onSignInAgain={handleSignInAgain}
                />
              </div>
            </div>
            {view.kind === 'status' && (
              <div className="flex flex-col gap-4 rounded-lg bg-moss-25 p-5 md:hidden">
                <Eyebrow>On the list you get</Eyebrow>
                <WaitlistPerks />
              </div>
            )}
            <button data-testid="pending-signout" className={cn(QUIET_BUTTON, 'pending-step anim-d3 self-center')} onClick={handleSignOut}>
              {status ? 'Use a different account' : 'Sign out'}
            </button>
          </section>
        </div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 pb-6 text-sm text-moss-500 md:px-8">
        <span>© 2026 Sapling</span>
        <nav aria-label="Sapling" className="flex gap-5">
          <Link href="/faq" className="text-moss-500 hover:text-moss-900">FAQ</Link>
          <Link href="/news" className="text-moss-500 hover:text-moss-900">News</Link>
          <Link href="/privacy" className="text-moss-500 hover:text-moss-900">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}
