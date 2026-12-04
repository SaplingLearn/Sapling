'use client';

import { useCallback, useEffect, useState } from 'react';
import SignInModal, { type SignInVariant } from '@/components/marketing/SignInModal';
import { useSignInErrorParam, useSignInRequestParam } from '@/components/marketing/useSignInErrorParam';
import { useGetStarted } from '@/components/marketing/useGetStarted';
import { BetaModal } from '@/components/landing-v5/BetaModal';
import { LandingBody } from '@/components/landing-v5/bodies/LandingBody';
import { ClassicSections } from '@/components/landing-v5/ClassicSections';
import { SiteFooter } from '@/components/landing-v5/Closing';
import { Hero } from '@/components/landing-v5/Hero';
import { useHeroDesign, usePastHero, useWideHero } from '@/components/landing-v5/hero/hooks';
import { HERO_TAGLINE } from '@/components/landing-v5/hero/parts';
import { IntroOverlay } from '@/components/landing-v5/IntroOverlay';
import { Navbar } from '@/components/landing-v5/Navbar';
import { NAV_LIGHT } from '@/components/landing-v5/navTheme';
import { useLandingLayout, type LandingLayout } from '@/components/landing-v5/useLandingLayout';
import { useLanding, type ScrambleStep } from '@/components/landing/useLanding';
import { cn } from '@/lib/cn';
import { useOpenAccess } from '@/lib/openAccess';

const HERO_CASCADE: ScrambleStep[] = [
  { slot: 2, text: HERO_TAGLINE, durationMs: 1200, delayMs: 200 },
];

/**
 * The landing page. Two bodies share the intro, the nav, the hero and the
 * footer: the stacked page (the default: three live pieces of the product
 * and little else) and the earlier scroll-cinema page, kept at
 * `/?page=classic` while the two are compared. Below the hero, the stacked
 * page is itself one of several bodies under comparison
 * (landing-v5/bodies, `/?body=<key>`); the default is the shipped one.
 * Keyed by layout: the scroll engine is set up once per mount, and only the
 * classic page runs it.
 */
export default function LandingPage() {
  const layout = useLandingLayout();
  return <Landing key={layout} layout={layout} />;
}

function Landing({ layout }: { layout: LandingLayout }) {
  const classic = layout === 'classic';
  const landing = useLanding({ loadCounter: true, cascade: HERO_CASCADE, engine: classic });
  const { rootRef, ambientCanvasRef, navRef, state, set, actions } = landing;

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
  // Open access (docs/design/open-access-gate.md): with the waitlist lifted,
  // the beta CTAs say "Sign up" and go straight to sign-in, which lets anyone
  // in. Otherwise they open the waitlist dialog.
  const openAccess = useOpenAccess();
  const betaCta = openAccess ? () => void getStarted() : () => setBetaOpen(true);
  const betaLabel = openAccess ? 'Sign up' : 'Sign up for Beta Testing';

  // The document scrollbar is hidden while the classic landing is mounted:
  // that page is a guided scroll cinema and the bar reads as stray chrome
  // against the full-bleed grounds. Scrolling itself is untouched. The
  // stacked page is an ordinary page and keeps its scrollbar.
  useEffect(() => {
    if (!classic) return;
    document.documentElement.classList.add('ld-noscrollbar');
    return () => document.documentElement.classList.remove('ld-noscrollbar');
  }, [classic]);

  // The centred and stage heroes have no button of their own on a wide
  // window: the beta sign-up is in the bar, top right. The split hero and the
  // stacked one (phones, narrow windows) keep it under the tagline, and the
  // split's bar is then Sign In alone.
  const wideHero = useWideHero();
  const [heroDesign, pickHeroDesign, heroDesignAsked] = useHeroDesign();
  const split = wideHero && heroDesign === 'a';
  // The split hero shows the name large on the bar's own margin, so the
  // bar's small wordmark waits until that hero has scrolled away.
  const pastHero = usePastHero();
  const navLogo = !split || pastHero;

  // Pinned light: neither body has a full-bleed dark section for the bar to
  // invert over. The dark table and the scroll rule live on in navTheme.ts
  // if one returns.
  const navTheme = NAV_LIGHT;

  return (
    <div
      ref={rootRef}
      className={cn(
        'landing-dc landing-v5 font-sans text-moss-900 text-base leading-[1.6] bg-[#f2f4f0] min-h-screen overflow-x-clip',
        // The classic page's ground carries two soft highlights sized to its
        // height. The stacked page's is flat: its sections meet on one colour,
        // which is what lets the ending's scene fade into it without a seam.
        classic && '[background-image:radial-gradient(ellipse_100%_60%_at_50%_-10%,_rgba(255,255,255,0.55)_0%,_transparent_50%),_radial-gradient(ellipse_80%_50%_at_100%_40%,_rgba(255,255,255,0.2)_0%,_transparent_45%)]',
      )}
    >
      {/* ambient constellation, behind everything (the scroll engine draws it) */}
      {classic && (
        <canvas
          ref={ambientCanvasRef}
          aria-hidden="true"
          className="fixed inset-0 -z-1 w-full h-full pointer-events-none"
        />
      )}

      <IntroOverlay
        heroMounted={state.heroMounted}
        introGone={state.introGone}
        loadPct={state.loadPct}
      />

      <Navbar
        navRef={navRef}
        heroMounted={state.heroMounted}
        exploring={state.exploring}
        theme={navTheme}
        onLogoClick={actions.scrollTop}
        onSignIn={() => openSignIn('signin')}
        onGetStarted={() => void getStarted()}
        beta={wideHero && !split ? { label: betaLabel, onClick: betaCta } : undefined}
        getStarted={!split}
        logo={navLogo}
      />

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
        design={heroDesign}
        onDesign={pickHeroDesign}
        asked={heroDesignAsked}
      />

      {classic ? (
        <ClassicSections landing={landing} onBeta={betaCta} ctaLabel={betaLabel} />
      ) : (
        <LandingBody onBeta={betaCta} ctaLabel={betaLabel} openAccess={openAccess} />
      )}

      <SiteFooter />
    </div>
  );
}
