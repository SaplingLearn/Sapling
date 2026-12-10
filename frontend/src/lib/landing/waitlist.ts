/**
 * What being on the Sapling waitlist means, in one place for both screens
 * that sign people up: the landing page's beta dialog
 * (components/landing-v5/BetaModal.tsx) and /pending, where a Google
 * sign-in lands when the account is not approved yet. Both render it
 * through components/waitlist/WaitlistParts.tsx.
 *
 * The address lands in `newsletter_emails`, which is the waitlist: an admin
 * approves from there, and the approval is keyed on that address, so the
 * Google account to sign in with is the one at that address.
 */

export interface WaitlistPerk {
  title: string;
  body: string;
  /** The accent dot beside the perk (landing palette). */
  dot: string;
}

/** The three perks of being on the list. Waitlist perks first, the newsletter's last. */
export const WAITLIST_PERKS: readonly WaitlistPerk[] = [
  { dot: '#445D22', title: 'New features first', body: 'You try each new study tool before it reaches everyone else' },
  { dot: '#8A63D2', title: 'A say in what we build', body: 'We send you polls and early plans, and you can write to the four of us directly' },
  { dot: '#D97706', title: 'Notes from the team', body: 'An occasional email about what we’re working on and what we got wrong' },
];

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
