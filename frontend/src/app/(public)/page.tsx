'use client';

import { useCallback, useEffect, useState } from 'react';
import SignInModal, { type SignInVariant } from '@/components/marketing/SignInModal';
import { useSignInErrorParam, useSignInRequestParam } from '@/components/marketing/useSignInErrorParam';
import { useGetStarted } from '@/components/marketing/useGetStarted';
import { ActGraph, RiseBand } from '@/components/landing-v5/ActGraph';
import { ActIngest } from '@/components/landing-v5/ActIngest';
import { BetaModal } from '@/components/landing-v5/BetaModal';
import { ActTutor } from '@/components/landing-v5/ActTutor';
import { FinalCta, SiteFooter } from '@/components/landing-v5/Closing';
import { Faq } from '@/components/landing-v5/Faq';
import { FeatureLab } from '@/components/landing-v5/FeatureLab';
import { Journal } from '@/components/landing-v5/Journal';
import { Gallery } from '@/components/landing-v5/Gallery';
import { Hero } from '@/components/landing-v5/Hero';
import { usePastHero, useWideHero } from '@/components/landing-v5/hero/hooks';
import { HERO_TAGLINE } from '@/components/landing-v5/hero/parts';
import { IntroOverlay } from '@/components/landing-v5/IntroOverlay';
import { Navbar } from '@/components/landing-v5/Navbar';
import { NAV_LIGHT } from '@/components/landing-v5/navTheme';
import { useLanding, type ScrambleStep } from '@/components/landing/useLanding';
import { useOpenAccess } from '@/lib/openAccess';
import { useUser } from '@/context/UserContext';

const HERO_CASCADE: ScrambleStep[] = [
  { slot: 2, text: HERO_TAGLINE, durationMs: 1200, delayMs: 200 },
];

export default function LandingPage() {
  const {
    rootRef, ambientCanvasRef, navRef,
    actCanvasRef, cinemaRef, ingestSceneRef, ingestStageRef, carouselRef, trackARef, trackBRef,
    state, set, actions,
  } = useLanding({ loadCounter: true, cascade: HERO_CASCADE });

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
  const betaLabel = openAccess ? 'Sign up' : 'Sign up for Beta Testing';

  // The document scrollbar is hidden while the landing is mounted: the page
  // is a guided scroll cinema and the bar reads as stray chrome against the
  // full-bleed grounds. Scrolling itself is untouched.
  useEffect(() => {
    document.documentElement.classList.add('ld-noscrollbar');
    return () => document.documentElement.classList.remove('ld-noscrollbar');
  }, []);

  // Both heroes keep the beta sign-up under the tagline. Over the split hero
  // (a wide window) the bar is Sign In alone, in the window's top right
  // corner; over the stacked one (phones, narrow windows) it keeps Get
  // Started.
  const split = useWideHero();
  // The split hero shows the name large on the bar's own margin, so the
  // bar's small wordmark waits until that hero has scrolled away.
  const pastHero = usePastHero();
  const navLogo = !split || pastHero;

  // Pinned light: since the graph act moved onto the light ground there is
  // no full-bleed dark section left for the bar to invert over. The dark
  // table and the scroll rule live on in navTheme.ts if one returns.
  const navTheme = NAV_LIGHT;

  return (
    <div
      ref={rootRef}
      className="landing-dc landing-v5 font-sans text-moss-900 text-base leading-[1.6] bg-[#f2f4f0] [background-image:radial-gradient(ellipse_100%_60%_at_50%_-10%,_rgba(255,255,255,0.55)_0%,_transparent_50%),_radial-gradient(ellipse_80%_50%_at_100%_40%,_rgba(255,255,255,0.2)_0%,_transparent_45%)] min-h-screen overflow-x-clip"
    >
      {/* ambient constellation, behind everything */}
      <canvas
        ref={ambientCanvasRef}
        aria-hidden="true"
        className="fixed inset-0 -z-1 w-full h-full pointer-events-none"
      />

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
        onSignIn={isAuthenticated ? () => void openApp() : () => openSignIn('signin')}
        signInLabel={isAuthenticated ? 'Open app' : 'Sign In'}
        onGetStarted={() => void getStarted()}
        getStarted={!split}
        corner={split}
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
      />

      {/* ═══ Descent band ═══
          Opaque, and exact-colour at both edges: it starts on the flat #F2F4F0
          the hero's legibility band converges to, and ends on the act stage's
          #E0E6DB edge tint. Solid-to-solid joins are the only seams that stay
          invisible — the grounds either side carry washes no flat colour can
          match. */}
      <div
        aria-hidden="true"
        className="relative h-[38vh] [background:linear-gradient(180deg,_#F2F4F0_0%,_#EFF1ED_35%,_#E9EDE4_70%,_#E0E6DB_100%)]"
      />

      <ActGraph
        actCanvasRef={actCanvasRef}
        cinemaRef={cinemaRef}
        graph={state.graph}
        exploring={state.exploring}
        expNode={state.expNode}
        onSelectNode={set.setExpNode}
        onExitExplore={actions.exitExplore}
        onQuiz={() => { actions.exitExplore(); setTimeout(() => actions.openGal(0, null), 260); }}
        onLearn={() => { actions.exitExplore(); setTimeout(() => actions.openGal(2, null), 260); }}
      />

      <RiseBand />

      <ActIngest ingestSceneRef={ingestSceneRef} ingestStageRef={ingestStageRef} />

      <ActTutor carouselRef={carouselRef} tutorMode={state.tutorMode} onSetMode={set.setTutorMode} />

      <Gallery trackARef={trackARef} trackBRef={trackBRef} onOpen={actions.openGal} />

      <Faq openFaq={state.openFaq} onToggle={set.setOpenFaq} />

      <Journal
        email={state.email}
        subscribed={state.subscribed}
        subscribing={state.subscribing}
        error={state.subscribeError}
        onEmail={set.setEmail}
        onSubscribe={actions.subscribe}
      />

      <FinalCta onGetStarted={betaCta} ctaLabel={betaLabel} />

      <SiteFooter />

      <FeatureLab
        index={state.galIdx}
        panelRef={actions.registerPanel}
        onClose={actions.closeGal}
        onPick={(i) => actions.openGal(i, null)}
      />
    </div>
  );
}
