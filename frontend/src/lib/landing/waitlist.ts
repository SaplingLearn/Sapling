/**
 * What happens once you are on the Sapling waitlist, in one place for both screens
 * that sign people up: the landing page's beta dialog
 * (components/landing-v5/BetaModal.tsx) and /pending, where a Google
 * sign-in lands when the account is not approved yet. Both render it
 * through components/waitlist/WaitlistParts.tsx.
 *
 * The address lands in `newsletter_emails`, which is the waitlist: an admin
 * approves from there, and the approval is keyed on that address, so the
 * Google account to sign in with is the one at that address.
 */

export interface WaitlistStep {
  title: string;
  body: string;
}

/** What happens after joining, in order. The first step is the one they just took. */
export const WAITLIST_STEPS: readonly WaitlistStep[] = [
  { title: 'You’re on the list', body: 'Your address is saved. There is nothing else to fill in.' },
  { title: 'We email you when your spot opens', body: 'We let students in a few at a time.' },
  { title: 'Sign in with Google', body: 'Use the same address and you go straight in.' },
];
