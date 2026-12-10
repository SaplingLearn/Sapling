'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getPendingStatus, joinWaitlistFromPending } from '@/lib/api';
import { signInStartPath } from '@/lib/signinStart';
import { statusOf } from '@/lib/errorMessage';
import { clearPendingToken, readPendingToken, stashPendingToken } from '@/lib/pendingToken';
import Link from 'next/link';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { PendingContent, type PendingView, viewKey } from '@/components/waitlist/PendingViews';
import { QUIET_BUTTON } from '@/components/waitlist/WaitlistParts';
import { WaitlistConstellation } from '@/components/waitlist/WaitlistConstellation';
import { cn } from '@/lib/cn';
import { useMotionPresets } from '@/lib/motion';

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
 * around it. Once on the list it says what happens next
 * (`lib/landing/waitlist.ts`, shared with the beta dialog).
 *
 * It is a public page in look (`.public-surface`, the moss and leaf tokens,
 * the wordmark home and a footer), like the beta dialog it pairs with.
 *
 * Motion is the design system's (`useMotionPresets`, lib/motion.ts): the
 * card rises in (`fadeUp`), the landing page's constellation gathers into
 * the knowledge graph and lets go on a loop beside it
 * (components/waitlist/WaitlistConstellation), and each new standing rises into the
 * last one's place as it leaves, with its steps following one by one. The
 * presets already resolve reduced motion to a short fade.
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
  const { fadeUp } = useMotionPresets();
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
        <motion.div {...fadeUp} className={cn('card grid w-full max-w-4xl gap-2 overflow-hidden rounded-xl border-white bg-white p-2 shadow-lg md:grid-cols-2', view.kind === 'approved' && 'ring-4 ring-leaf-100')}>
          {/* the knowledge graph, alone, in an inset panel */}
          <aside className="relative h-48 overflow-hidden rounded-lg bg-leaf-50 md:h-auto md:min-h-96">
            <WaitlistConstellation className="absolute inset-0" />
          </aside>

          <section className="flex flex-col justify-center gap-8 px-4 pt-4 pb-3 md:px-8 md:py-8">
            <div aria-live="polite" aria-busy={view.kind === 'loading'}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={viewKey(view)} {...fadeUp}>
                  <PendingContent
                    view={view}
                    joining={joining}
                    joinFailed={joinFailed}
                    onJoin={handleJoin}
                    onHome={() => router.replace('/')}
                    onSignInAgain={handleSignInAgain}
                  />
                </motion.div>
              </AnimatePresence>
            </div>
            <button data-testid="pending-signout" className={cn(QUIET_BUTTON, 'self-center')} onClick={handleSignOut}>
              {status ? 'Use a different account' : 'Sign out'}
            </button>
          </section>
        </motion.div>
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
