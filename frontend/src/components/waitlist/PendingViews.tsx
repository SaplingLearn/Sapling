'use client';

/**
 * What /pending shows for each standing (app/pending/page.tsx owns the
 * fetching and the state). The page is one card: the waitlist drawing and
 * the perks in an inset panel, and beside it (below it on a phone) the one
 * thing to do now. Every standing has its own pill, heading and action:
 *
 *   loading   "One moment", a busy pill and the shape of what is coming
 *   unknown   "Your account isn't approved yet": sign in again, or go home
 *   join      "Join the waitlist" under the Google address, one button
 *   waiting   "You're on the waitlist", the address, what happens next
 *   approved  "You're approved": a check medallion and a Sign in button
 *
 * The page keys the content by standing, so a change rises the new one into
 * the old one's place (the design system's `fadeUp`, in app/pending/page.tsx).
 */

import { cn } from '@/lib/cn';

import { CheckIcon, Eyebrow, PRIMARY_BUTTON, Spinner, StatusPill, WaitlistSteps } from './WaitlistParts';

export type PendingView =
  | { kind: 'loading' }
  | { kind: 'unknown' }
  | { kind: 'status'; email: string; onWaitlist: boolean; justJoined: boolean }
  // #757: approved since this sign-in; only a fresh sign-in can let them in.
  | { kind: 'approved'; email: string };

export interface PendingActions {
  joining: boolean;
  joinFailed: boolean;
  onJoin: () => void;
  onHome: () => void;
  onSignInAgain: () => void;
}

const HEADING = 'm-0 font-display text-5xl font-semibold leading-tight tracking-tight text-moss-900 md:text-6xl';
const BODY = 'm-0 text-lg leading-relaxed text-moss-700';

function Email({ email }: { email: string }) {
  return <strong className="font-semibold text-moss-900 break-all">{email}</strong>;
}

/** A stable key per standing, so the content remounts (and fades in) when it changes. */
export function viewKey(view: PendingView): string {
  if (view.kind !== 'status') return view.kind;
  return view.onWaitlist ? 'waiting' : 'join';
}

export function PendingContent({ view, ...actions }: { view: PendingView } & PendingActions) {
  switch (view.kind) {
    case 'loading':
      return <Loading />;
    case 'unknown':
      return <Unknown onHome={actions.onHome} onSignInAgain={actions.onSignInAgain} />;
    case 'approved':
      return <Approved email={view.email} onSignInAgain={actions.onSignInAgain} />;
    case 'status':
      return view.onWaitlist ? (
        <Waiting email={view.email} justJoined={view.justJoined} />
      ) : (
        <Join email={view.email} {...actions} />
      );
  }
}

function Loading() {
  return (
    <div className="flex flex-col gap-5">
      <StatusPill data-testid="pending-loading" tone="moss" icon="spinner">
        Checking your account…
      </StatusPill>
      <h1 className={HEADING}>One moment</h1>
      {/* the shape of what is coming: a line of copy and the button */}
      <div aria-hidden="true" className="flex flex-col gap-2.5">
        <span className="h-3.5 w-11/12 animate-pulse rounded-full bg-moss-50" />
        <span className="h-3.5 w-2/3 animate-pulse rounded-full bg-moss-50" />
      </div>
      <span aria-hidden="true" className="mt-1 h-12 w-full animate-pulse rounded-lg bg-moss-50" />
    </div>
  );
}

function Unknown({ onHome, onSignInAgain }: Pick<PendingActions, 'onHome' | 'onSignInAgain'>) {
  return (
    <div data-testid="pending-unknown" className="flex flex-col gap-5">
      <StatusPill tone="moss" icon="clock">Signed out</StatusPill>
      <h1 className={HEADING}>Your account isn&apos;t approved yet</h1>
      <p className={BODY}>
        Sapling is letting students in a few at a time. Sign in again to see where you stand, or join the waitlist
        from the home page.
      </p>
      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <button data-testid="pending-signin" className={PRIMARY_BUTTON} onClick={onSignInAgain}>
          Sign in again
        </button>
        <button
          data-testid="pending-home"
          className={cn(PRIMARY_BUTTON, 'border border-moss-200 bg-white text-moss-900 shadow-none hover:bg-moss-25')}
          onClick={onHome}
        >
          Back to home
        </button>
      </div>
    </div>
  );
}

function Join({ email, joining, joinFailed, onJoin }: { email: string } & PendingActions) {
  return (
    <div data-testid="pending-not-on-waitlist" className="flex flex-col gap-5">
      <Eyebrow>Sapling beta</Eyebrow>
      <h1 className={HEADING}>Join the waitlist</h1>
      <p className={BODY}>
        Sapling is letting students in a few at a time. Join with your Google address and we&apos;ll email you when
        your spot opens.
      </p>
      <div className="flex items-center gap-3 rounded-lg border border-moss-100 bg-white px-4 py-3">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-leaf-100 text-base font-semibold text-leaf-800 uppercase">
          {email.charAt(0)}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm text-moss-500">Signed in with Google as</span>
          <Email email={email} />
        </span>
      </div>
      <button
        data-testid="pending-join"
        className={PRIMARY_BUTTON}
        onClick={onJoin}
        disabled={joining}
        aria-busy={joining}
      >
        {joining && <Spinner className="size-4" />}
        {joining ? 'Joining…' : 'Join the waitlist'}
      </button>
      {joinFailed && (
        <p data-testid="pending-join-error" role="alert" className="m-0 rounded-lg bg-err-soft px-4 py-3 text-md font-medium text-err">
          We couldn&apos;t add you to the waitlist. Please try again.
        </p>
      )}
    </div>
  );
}

function Waiting({ email, justJoined }: { email: string; justJoined: boolean }) {
  return (
    <div data-testid="pending-on-waitlist" className="flex flex-col gap-5">
      {justJoined ? (
        <StatusPill data-testid="pending-joined" role="status" icon="check">
          <span className="sr-only">Done. You&apos;re on the waitlist. </span>
          <span aria-hidden="true">Added just now</span>
        </StatusPill>
      ) : (
        <StatusPill icon="clock">On the list</StatusPill>
      )}
      <h1 className={HEADING}>You&apos;re on the waitlist</h1>
      <p className={BODY}>
        We&apos;ll email <Email email={email} /> when your spot opens.
      </p>
      <WaitlistSteps titleId="pending-next-title" className="pt-1" />
    </div>
  );
}

function Approved({ email, onSignInAgain }: { email: string; onSignInAgain: () => void }) {
  return (
    <div data-testid="pending-approved" className="flex flex-col gap-5">
      <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-leaf-100 text-brand-forest ring-8 ring-leaf-50">
        <CheckIcon className="size-7" />
      </span>
      <Eyebrow>Good news</Eyebrow>
      <h1 className={HEADING}>You&apos;re approved</h1>
      <p className={BODY}>
        <Email email={email} /> has been let in. Sign in again to start using Sapling.
      </p>
      <button data-testid="pending-signin-again" className={PRIMARY_BUTTON} onClick={onSignInAgain}>
        Sign in
        <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4">
          <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}
