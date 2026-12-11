'use client';

import { useCallback, useState } from 'react';
import SignInModal, { type SignInVariant } from '@/components/marketing/SignInModal';
import { useSignInErrorParam, useSignInRequestParam } from '@/components/marketing/useSignInErrorParam';
import { useGetStarted } from '@/components/marketing/useGetStarted';
import { BetaModal } from '@/components/landing-v5/BetaModal';
import { Body } from '@/components/landing-v5/bodies/stage/Body';
import { SiteFooter } from '@/components/landing-v5/Closing';
import { Hero } from '@/components/landing-v5/Hero';
import { usePastHero, useWideHero } from '@/components/landing-v5/hero/hooks';
import { HERO_TAGLINE } from '@/components/landing-v5/hero/parts';
import { IntroOverlay } from '@/components/landing-v5/IntroOverlay';
import { Navbar } from '@/components/landing-v5/Navbar';
import { PhoneNavBar } from '@/components/landing-v5/PhoneNavBar';
import { usePhoneLanding } from '@/components/landing-v5/bodies/stage/usePinnedLoop';
import { NAV_DARK, NAV_LIGHT, useNavDark } from '@/components/landing-v5/navTheme';
import { useSmoothScroll } from '@/components/landing-v5/useSmoothScroll';
import { useLanding, type ScrambleStep } from '@/components/landing/useLanding';
import { useOpenAccess } from '@/lib/openAccess';
import { useUser } from '@/context/UserContext';
import type { Post } from '@/lib/landing/content';

const HERO_CASCADE: ScrambleStep[] = [
  { slot: 2, text: HERO_TAGLINE, durationMs: 1200, delayMs: 200 },
];

/**
 * The landing page: the intro, the nav, the tree hero, then the stage body
 * (landing-v5/bodies/stage: the semester's constellation, the study loop,
 * the dashboard reel, the map turning into Exam 2's study guide, the
 * journal, the answers and the call to action) and the footer. The page
 * runs none of the old scroll cinema, so useLanding keeps only the intro,
 * the nav and the sign-up state.
 *
 * The client half of `/`: page.tsx reads the journal on the server and
 * passes its latest three stories in as `posts`.
 */
export function LandingPage({ posts }: { posts: Post[] }) {
  const { rootRef, navRef, state, set, actions } = useLanding({ loadCounter: true, cascade: HERO_CASCADE, engine: false });
  // Lenis: the wheel glides the page (useSmoothScroll).
  useSmoothScroll();

  // Carried over from the page this replaced: the nav's Sign In still opens
  // the real OAuth modal rather than scrolling somewhere.
  const [signInOpen, setSignInOpen] = useState(false);
  const [signInVariant, setSignInVariant] = useState<SignInVariant>('signin');
  // #756: a failed sign-in lands here as `/?error=<code>`; open the modal
  // with that error's copy (e.g. account_deleted) instead of saying nothing.
  const [signInError, clearSignInError] = useSignInErrorParam();
  // `/?signin=1`: the companion pages' Sign In, or onboarding with no one
  // signed in, asks for the box.
  const [signInAsked, clearSignInAsked] = useSignInRequestParam();
  // Added by request. The design scrolls both beta CTAs down to the
  // newsletter section instead; they open this dialog now.
  const [betaOpen, setBetaOpen] = useState(false);

  const openSignIn = useCallback((variant: SignInVariant) => {
    setSignInVariant(variant);
    setSignInOpen(true);
  }, []);
  // Sign in first (owner decision, 2026-11-12): Get Started opens the sign-in
  // box ("Get started."), and onboarding follows sign-in. A signed-in visitor
  // goes straight to /onboarding or /dashboard.
  const getStarted = useGetStarted(useCallback(() => openSignIn('start'), [openSignIn]));
  // A visitor who is already signed in is normally sent on to the app by the
  // middleware before this page renders; one who still sees it (an account
  // not let in yet, or a /me check that could not answer) gets "Open app",
  // which routes like Get Started — and opens the sign-in box ("Welcome
  // back.") if the session turns out to be dead.
  const { isAuthenticated } = useUser();
  const openApp = useGetStarted(useCallback(() => openSignIn('signin'), [openSignIn]));
  // Open access (docs/design/open-access-gate.md): with the waitlist lifted,
  // the beta CTAs say "Sign up" and go straight to sign-in, which lets anyone
  // in. Otherwise they open the waitlist dialog.
  const openAccess = useOpenAccess();
  const betaCta = openAccess ? () => void getStarted() : () => setBetaOpen(true);
  const betaLabel = openAccess ? 'Sign up' : 'Join the beta';

  // Both heroes keep the beta sign-up under the tagline. Over the split hero
  // (a wide window) the bar is Sign In alone, in the window's top right
  // corner; over the stacked one on a tablet or a narrow window it keeps Get
  // Started.
  const split = useWideHero();
  // Both heroes show the name large, right under the bar's row (on it, in a
  // short window), so the bar's small wordmark is not drawn over either:
  // over the split hero it waits until that hero has scrolled away; over the
  // stacked one the row scrolls away with the hero, so there the small
  // wordmark only ever stood a few px above the large one, or beside it on
  // a short window's top row.
  const pastHero = usePastHero();
  const navLogo = split && pastHero;
  // A phone has a bar of its own (PhoneNavBar): none over the hero, then the
  // wordmark and Sign In when the visitor scrolls back up.
  const phone = usePhoneLanding();

  // Pale over the body's dark colour bands (the journal, the ending), dark
  // everywhere else: the ground under the bar's row decides (navTheme.ts).
  const navTheme = useNavDark() ? NAV_DARK : NAV_LIGHT;

  return (
    <div
      ref={rootRef}
      // One ground under every section but the body's colour bands, which
      // paint their own over it (bodies/stage/bands.module.css).
      className="landing-dc landing-v5 font-sans text-moss-900 text-base leading-[1.6] bg-[#f2f4f0] min-h-screen overflow-x-clip"
    >

      <IntroOverlay
        heroMounted={state.heroMounted}
        introGone={state.introGone}
        loadPct={state.loadPct}
      />

      {phone ? (
        <PhoneNavBar
          pastHero={pastHero}
          onLogoClick={actions.scrollTop}
          onSignIn={isAuthenticated ? () => void openApp() : () => openSignIn('signin')}
          signInLabel={isAuthenticated ? 'Open app' : 'Sign In'}
        />
      ) : (
        <Navbar
          navRef={navRef}
          heroMounted={state.heroMounted}
          exploring={state.exploring}
          theme={navTheme}
          onLogoClick={actions.scrollTop}
          onSignIn={isAuthenticated ? () => void openApp() : () => openSignIn('signin')}
          signInLabel={isAuthenticated ? 'Open app' : 'Sign In'}
          onGetStarted={() => void getStarted()}
          getStarted={!split}
          corner={split}
          logo={navLogo}
          condensed={!split && pastHero}
        />
      )}

      <SignInModal
        open={signInOpen || signInError !== null || signInAsked}
        onClose={() => {
          setSignInOpen(false);
          clearSignInError();
          clearSignInAsked();
        }}
        errorCode={signInError}
        variant={signInVariant}
      />

      <BetaModal
        open={betaOpen}
        email={state.email}
        subscribed={state.subscribed}
        subscribing={state.subscribing}
        error={state.subscribeError}
        onEmail={set.setEmail}
        onSubscribe={actions.subscribe}
        onClose={() => setBetaOpen(false)}
      />

      <Hero
        heroMounted={state.heroMounted}
        heroText2={state.heroText2}
        onBeta={betaCta}
        ctaLabel={betaLabel}
      />

      {/* With open access on, the body says the page's "Sign up" too;
          otherwise its own sentence-case "Join the beta". The footer
          shares the last screen with the body's call to action. */}
      <Body onBeta={betaCta} ctaLabel={openAccess ? betaLabel : undefined} footer={<SiteFooter />} posts={posts} />
    </div>
  );
}
