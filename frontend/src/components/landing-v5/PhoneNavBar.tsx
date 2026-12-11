'use client';

/**
 * The landing's bar on a phone (owner, 2026-12-10), in place of Navbar:
 * nothing at all over the hero, which carries the name large and its own
 * sign-up, so no small wordmark, Sign In or Get Started sits on it. Past
 * the hero, a bar with the wordmark and Sign In slides down when the
 * visitor scrolls up a little, and slides away again as soon as they
 * scroll down, so it never sits over what they are reading. Hidden, it is
 * off the screen and inert.
 */
import { useEffect, useState } from 'react';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { cn } from '@/lib/cn';

/** How far up (px) shows the bar, and how far down hides it again. */
export const PEEK_UP = 24;
export const PEEK_DOWN = 8;

/** Whether the bar shows for a scroll that went from `anchor` to `y`:
 *  `null` keeps it as it is (too small a move either way). */
export function peekFor(anchor: number, y: number): boolean | null {
  if (y < anchor - PEEK_UP) return true;
  if (y > anchor + PEEK_DOWN) return false;
  return null;
}

/** True while the bar should show: past the hero, after a scroll up. */
export function usePeek(pastHero: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let anchor = window.scrollY;
    let raf = 0;
    const read = () => {
      raf = 0;
      const y = window.scrollY;
      const next = peekFor(anchor, y);
      if (next === null) return;
      anchor = y;
      setShown(next);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(read);
    };
    window.addEventListener('scroll', queue, { passive: true });
    return () => {
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
    };
  }, []);
  return pastHero && shown;
}

export function PhoneNavBar({
  pastHero,
  onLogoClick,
  onSignIn,
  signInLabel = 'Sign In',
}: {
  pastHero: boolean;
  onLogoClick: () => void;
  onSignIn: () => void;
  /** "Sign In", or "Open app" for a visitor who is already signed in. */
  signInLabel?: string;
}) {
  const shown = usePeek(pastHero);
  return (
    <header
      inert={!shown || undefined}
      data-testid="landing-phone-nav"
      data-shown={shown || undefined}
      className={cn(
        'fixed inset-x-0 top-0 z-50 flex h-15 items-center justify-between border-b border-moss-100 bg-paper-100/95 px-[18px] backdrop-blur-md',
        '[transition:transform_300ms_var(--ease-out)] motion-reduce:transition-none',
        shown ? 'translate-y-0' : '-translate-y-full',
      )}
    >
      <button
        type="button"
        onClick={onLogoClick}
        aria-label="Sapling, back to the top"
        data-testid="landing-nav-logo"
        className="flex h-11 cursor-pointer items-center border-0 bg-transparent p-0"
      >
        <SaplingWordmark width={104} />
      </button>
      <button
        type="button"
        data-testid="signin-trigger"
        onClick={onSignIn}
        className="h-11 cursor-pointer whitespace-nowrap rounded-[7px] border-0 bg-brand-forest px-4 font-sans text-base font-bold text-paper-100"
      >
        {signInLabel}
      </button>
    </header>
  );
}
