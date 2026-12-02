'use client';

/**
 * Everything under the hero on the earlier landing page: the three
 * scroll-scrubbed acts, the gallery rails, the FAQ, the journal and the final
 * CTA, all driven by the scroll engine (`useLanding` with its engine on).
 *
 * Kept, at `/?page=classic`, while the stacked page (stack/StackSections) is
 * being judged against it. Delete with `useLandingLayout` once one is chosen.
 */
import type { useLanding } from '@/components/landing/useLanding';
import { ActGraph, RiseBand } from './ActGraph';
import { ActIngest } from './ActIngest';
import { ActTutor } from './ActTutor';
import { FinalCta } from './Closing';
import { Faq } from './Faq';
import { FeatureLab } from './FeatureLab';
import { Gallery } from './Gallery';
import { Journal } from './Journal';

export function ClassicSections({
  landing,
  onBeta,
  ctaLabel,
}: {
  landing: ReturnType<typeof useLanding>;
  onBeta: () => void;
  ctaLabel: string;
}) {
  const {
    actCanvasRef, cinemaRef, ingestSceneRef, ingestStageRef, carouselRef, trackARef, trackBRef,
    state, set, actions,
  } = landing;

  return (
    <>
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

      <FinalCta onGetStarted={onBeta} ctaLabel={ctaLabel} />

      <FeatureLab
        index={state.galIdx}
        panelRef={actions.registerPanel}
        onClose={actions.closeGal}
        onPick={(i) => actions.openGal(i, null)}
      />
    </>
  );
}
