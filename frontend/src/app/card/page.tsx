'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { WaitlistConstellation } from '@/components/waitlist/WaitlistConstellation';
import { CheckIcon, Eyebrow, PRIMARY_BUTTON, Spinner, StatusPill } from '@/components/waitlist/WaitlistParts';
import { useUser } from '@/context/UserContext';
import { claimCard, previewCard, type CardClaim, type CardPreview } from '@/lib/api';
import { tierFallbackName } from '@/lib/aiPlanFormat';
import { cn } from '@/lib/cn';
import { statusOf } from '@/lib/errorMessage';
import { useMotionPresets } from '@/lib/motion';
import { POST_SIGNIN_PATH_KEY } from '@/lib/reauth';
import { CARD_CODE_RE, LAUNCH_CARD_CODE, signInStartPath } from '@/lib/signinStart';

/**
 * `/card?c=<code>` — where a launch QR card lands (backend
 * services/promo_cards, routes/promo_card.py). A bare `/card` (what the
 * printed launch cards point at) stands for LAUNCH_CARD_CODE.
 *
 * The card lets its holder in without the waitlist, and the first people to
 * claim it get a paid AI tier. The page:
 *
 *   checking  previews the code (public, no session needed)
 *   invalid   the code is missing, malformed, off or expired
 *   signin    a live card and no session: one Google button. The code rides
 *             the sign-in (/auth/start?card=), and the backend approves the
 *             account and claims the card in the OAuth callback, so a brand
 *             new student is in before onboarding starts.
 *   claiming  signed in: claims at once (idempotent, so coming back after the
 *             sign-in just reads the same answer)
 *   done      what they got: the tier, or "you're in" when the premium spots
 *             are gone or they already had a plan
 *
 * Same-tab sign-in on purpose: a QR scan opens a phone browser, where a
 * popup is a new tab. An onboarded account comes back here after Google
 * (lib/reauth.ts's post-sign-in path); a new one goes on to onboarding with
 * the card already claimed.
 */

type View =
  | { kind: 'checking' }
  | { kind: 'invalid' }
  | { kind: 'error' }
  | { kind: 'signin'; preview: CardPreview }
  | { kind: 'claiming'; preview: CardPreview }
  | { kind: 'done'; preview: CardPreview; claim: CardClaim };

const HEADING = 'm-0 font-display text-5xl font-semibold leading-tight tracking-tight text-moss-900 md:text-6xl';
const BODY = 'm-0 text-lg leading-relaxed text-moss-700';
const SECONDARY_BUTTON = cn(PRIMARY_BUTTON, 'border border-moss-200 bg-white text-moss-900 shadow-none hover:bg-moss-25');

/** The tier's display name: the granted one when there is a claim (an admin
 * may have changed the card since the preview, or the account's premium came
 * from an earlier card), else the card's. */
function tierName(preview: CardPreview, claim?: CardClaim): string {
  if (claim?.tier) return claim.tier === preview.tier && preview.tier_name ? preview.tier_name : tierFallbackName(claim.tier);
  return preview.tier_name || 'Premium';
}

function CardInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { isAuthenticated, userReady } = useUser();
  const fromUrl = (params.get('c') || '').trim();
  const code = fromUrl || LAUNCH_CARD_CODE;
  const wellFormed = CARD_CODE_RE.test(code);
  // Both are set only from a request's answer; the view is derived from them.
  const [checked, setChecked] = useState<CardPreview | 'error' | null>(null);
  const [claimed, setClaimed] = useState<CardClaim | 'invalid' | 'error' | 'signed_out' | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const claimStarted = useRef(false);

  // 1. Preview the card (public).
  useEffect(() => {
    if (!wellFormed) return;
    let cancelled = false;
    previewCard(code)
      .then((preview) => !cancelled && setChecked(preview))
      .catch(() => !cancelled && setChecked('error'));
    return () => {
      cancelled = true;
    };
  }, [code, wellFormed]);

  const preview = checked && checked !== 'error' && checked.valid ? checked : null;
  const shouldClaim = !!preview && userReady && isAuthenticated && claimed !== 'signed_out';

  // 2. Signed in and the card is live: claim it (once per visit).
  useEffect(() => {
    if (!shouldClaim || claimStarted.current) return;
    claimStarted.current = true;
    claimCard(code)
      .then(setClaimed)
      .catch((err) => {
        const status = statusOf(err);
        // 401: the session ended under us. 403: the session's account has no
        // access (not_approved: on the waitlist, e.g. an open-gate account
        // after the gate closed). Either way, signing in with the card is the
        // way in: the sign-in approves an open-gate account and claims.
        setClaimed(status === 404 ? 'invalid' : status === 401 || status === 403 ? 'signed_out' : 'error');
      });
  }, [shouldClaim, code]);

  const view: View = (() => {
    if (!wellFormed) return { kind: 'invalid' };
    if (checked === null) return { kind: 'checking' };
    if (checked === 'error' || claimed === 'error') return { kind: 'error' };
    if (!preview || claimed === 'invalid') return { kind: 'invalid' };
    if (claimed && typeof claimed === 'object') return { kind: 'done', preview, claim: claimed };
    if (shouldClaim) return { kind: 'claiming', preview };
    // Until the session is known, a signed-in visitor would flash "sign in".
    if (!userReady) return { kind: 'checking' };
    return { kind: 'signin', preview };
  })();

  function signIn() {
    setSigningIn(true);
    // An onboarded account comes back here after Google (the callback reads
    // this); the claim then reads the answer the sign-in already recorded.
    try {
      window.sessionStorage.setItem(
        POST_SIGNIN_PATH_KEY,
        fromUrl ? `/card?c=${encodeURIComponent(fromUrl)}` : '/card',
      );
    } catch {}
    window.location.assign(signInStartPath({ card: code }));
  }

  const { fadeUp } = useMotionPresets();
  // Checking and claiming are one "busy" step: back-to-back key changes in
  // a mode="wait" AnimatePresence can strand the old child mid-exit.
  const key = view.kind === 'checking' || view.kind === 'claiming' ? 'busy' : view.kind;
  return (
    <div
      data-testid="card-page"
      className="public-surface flex min-h-screen flex-col text-moss-900 [background:radial-gradient(ellipse_at_top,_var(--color-leaf-50)_0%,_var(--color-moss-25)_55%)]"
    >
      <header className="mx-auto flex w-full max-w-5xl items-center px-5 pt-5 md:px-8 md:pt-7">
        <Link href="/" aria-label="Sapling home" className="rounded-md">
          <SaplingWordmark width={92} decorative />
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-3 py-6 md:px-6 md:py-10">
        <motion.div
          {...fadeUp}
          className={cn(
            'card grid w-full max-w-4xl gap-2 overflow-hidden rounded-xl border-white bg-white p-2 shadow-lg md:grid-cols-2',
            view.kind === 'done' && 'ring-4 ring-leaf-100',
          )}
        >
          <aside className="relative h-48 overflow-hidden rounded-lg bg-leaf-50 md:h-auto md:min-h-96">
            <WaitlistConstellation className="absolute inset-0" />
          </aside>

          <section className="flex flex-col justify-center gap-8 px-4 pt-4 pb-3 md:px-8 md:py-8">
            <div aria-live="polite" aria-busy={view.kind === 'checking' || view.kind === 'claiming'}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={key} {...fadeUp}>
                  <CardContent
                    view={view}
                    signingIn={signingIn}
                    onSignIn={signIn}
                    onHome={() => router.replace('/')}
                    onOpenApp={() => router.replace('/dashboard')}
                  />
                </motion.div>
              </AnimatePresence>
            </div>
          </section>
        </motion.div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 pb-6 text-sm text-moss-500 md:px-8">
        <span>© 2026 Sapling</span>
        <nav aria-label="Sapling" className="flex gap-5">
          <Link href="/faq" className="text-moss-500 hover:text-moss-900">FAQ</Link>
          <Link href="/terms" className="text-moss-500 hover:text-moss-900">Terms</Link>
          <Link href="/privacy" className="text-moss-500 hover:text-moss-900">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}

function CardContent({
  view,
  signingIn,
  onSignIn,
  onHome,
  onOpenApp,
}: {
  view: View;
  signingIn: boolean;
  onSignIn: () => void;
  onHome: () => void;
  onOpenApp: () => void;
}) {
  switch (view.kind) {
    case 'checking':
    case 'claiming':
      return (
        <div data-testid={`card-${view.kind}`} className="flex flex-col gap-5">
          <StatusPill tone="moss" icon="spinner">
            {view.kind === 'checking' ? 'Checking your card…' : 'Claiming your card…'}
          </StatusPill>
          <h1 className={HEADING}>One moment</h1>
          <div aria-hidden="true" className="flex flex-col gap-2.5">
            <span className="h-3.5 w-11/12 animate-pulse rounded-full bg-moss-50" />
            <span className="h-3.5 w-2/3 animate-pulse rounded-full bg-moss-50" />
          </div>
        </div>
      );

    case 'invalid':
      return (
        <div data-testid="card-invalid" className="flex flex-col gap-5">
          <StatusPill tone="moss" icon="clock">Card not active</StatusPill>
          <h1 className={HEADING}>This card doesn&apos;t work anymore</h1>
          <p className={BODY}>
            The code may be mistyped, or this card has been turned off. You can still join the waitlist from the home
            page.
          </p>
          <button data-testid="card-home" className={SECONDARY_BUTTON} onClick={onHome}>
            Back to home
          </button>
        </div>
      );

    case 'error':
      return (
        <div data-testid="card-error" className="flex flex-col gap-5">
          <StatusPill tone="moss" icon="clock">Try again</StatusPill>
          <h1 className={HEADING}>We couldn&apos;t check your card</h1>
          <p className={BODY}>Something went wrong on our side. Reload the page in a moment.</p>
          <button data-testid="card-retry" className={PRIMARY_BUTTON} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      );

    case 'signin': {
      const slots = view.preview.slots_left ?? 0;
      const tier = tierName(view.preview);
      return (
        <div data-testid="card-signin" className="flex flex-col gap-5">
          <Eyebrow>Sapling launch card</Eyebrow>
          <h1 className={HEADING}>You&apos;re invited</h1>
          <p className={BODY}>
            This card gets you into Sapling right away, no waitlist.
            {slots > 0 ? (
              <>
                {' '}The first people to claim it also get <strong className="font-semibold text-moss-900">{tier}</strong>,
                and <span data-testid="card-slots-left">{slots}</span> {slots === 1 ? 'spot is' : 'spots are'} left.
              </>
            ) : null}
          </p>
          <button
            data-testid="card-signin-button"
            className={PRIMARY_BUTTON}
            onClick={onSignIn}
            disabled={signingIn}
            aria-busy={signingIn}
          >
            {signingIn && <Spinner className="size-4" />}
            {signingIn ? 'Opening Google…' : 'Sign in with Google to claim'}
          </button>
        </div>
      );
    }

    case 'done': {
      const { claim, preview } = view;
      const tier = tierName(preview, claim);
      return (
        <div data-testid="card-done" className="flex flex-col gap-5">
          <span
            aria-hidden="true"
            className="flex size-14 items-center justify-center rounded-full bg-leaf-100 text-brand-forest ring-8 ring-leaf-50"
          >
            <CheckIcon className="size-7" />
          </span>
          {claim.premium ? (
            <>
              <h1 className={HEADING}>{tier} is on</h1>
              <p data-testid="card-premium" className={BODY}>
                You&apos;re in, and your account is on the {tier} plan. Enjoy the higher daily AI limit.
              </p>
            </>
          ) : (
            <>
              <h1 className={HEADING}>You&apos;re in</h1>
              <p data-testid="card-no-premium" className={BODY}>
                {claim.slots_left > 0
                  ? 'Your account already has a plan, so we kept it as it is.'
                  : `All of this card's ${tier} spots have been claimed, but your account is active.`}
              </p>
            </>
          )}
          <button data-testid="card-open-app" className={PRIMARY_BUTTON} onClick={onOpenApp}>
            Open Sapling
          </button>
        </div>
      );
    }
  }
}

export default function CardPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg" />}>
      <CardInner />
    </Suspense>
  );
}
