'use client';

/**
 * The stacked page's frames (StackedLoop), each its own ProductFrame, each
 * starting its one motion when it is half in view and showing its end state
 * under reduced motion:
 *
 *   MapFrame    the whole semester easing onto MA 242 (on a phone, MA 242
 *               alone, framed to fill the screen's width): Monday's map.
 *   AskFrame    the recorded session, its last reply played once (on a
 *               phone, cropped to the last question and that reply).
 *   CheckFrame  the quiz (StageQuiz at the question screen's own spacing;
 *               on a phone, its air closed up), scored by the app's rule;
 *               once submitted its primary button is "See it on the map",
 *               down to Grow, and Start again is a quiet link.
 *   GrowFrame   Eigenvalues and its neighbours, close up, taking the
 *               visitor's result or the recording's: not the same picture
 *               as Map.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ProductFrame, type StageState } from '../../kit';
import { graphSummary, growTarget, nextSummary, type GrowAction } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY, useThreadMastery } from '@/lib/landing/thread';
import { THREAD_TOPIC } from '@/lib/landing/threadSessions';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { cn } from '@/lib/cn';
import { FULL_BLEED } from './StageChapter';

import { StageGraph } from './StageGraph';
import { QUIZ_SUMMARY, StageQuiz } from './StageQuiz';
import { StageTutor, TUTOR_SUMMARY } from './StageTutor';
import { SETTLE_MS } from './useStageViews';
import type { StageCheck } from './useStageQuiz';

/** A frame on the stage's ground: the app's paper on the moss. */
const ON_GROUND = cn(FULL_BLEED, 'bg-bg-panel shadow-none');

const live = (stage: StageState) => stage === 'visible' || stage === 'static';

const PHONE_QUERY = '(max-width: 639px)';
function subscribePhone(onChange: () => void) {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
/** A phone's window: the map is one course, framed to the width. */
function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}

/** Scrolls to a chapter and gives its statement focus. */
export function goToChapter(id: string, smooth: boolean) {
  const heading = document.getElementById(`${id}-title`);
  if (!heading) return;
  heading.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  heading.focus({ preventScroll: true });
}

/** Eases onto MA 242 the first time it is half in view, and stays there. */
function MapStage({ view, stage }: { view: 'semester' | 'course'; stage: StageState }) {
  const [zoomed, setZoomed] = useState(false);
  if (live(stage) && !zoomed) setZoomed(true);
  return <StageGraph view={view} mastery={THREAD_START_MASTERY} zoomed={zoomed} foot="map" />;
}

export function MapFrame() {
  const phone = usePhone();
  const view = phone ? 'course' : 'semester';
  return (
    <ProductFrame
      name="Knowledge graph"
      summary={graphSummary(view, THREAD_START_MASTERY)}
      role="operable"
      touch="scroll-through"
      offscreen="keep"
      reserve="h-[clamp(520px,_68svh,_660px)] max-sm:h-[min(560px,_126vw)]"
      className={ON_GROUND}
      testid="landing-stage-map-frame"
    >
      {(stage) => <MapStage view={view} stage={stage} />}
    </ProductFrame>
  );
}

/** On a phone, the tutor cropped to its detail: the title row (the topic,
 *  "Recorded session" and the replay's control) over the last question and
 *  the reply that plays, with no composer. A turn is hidden when a
 *  student's turn (the chat's `self-end`) follows it in the log's column,
 *  so the crop holds in every phase of the replay, in the unseen finished
 *  copy that holds the panel's height too: the question alone, then the
 *  search, then the reply arriving under it. Class names with underscores
 *  are never named here (Tailwind reads an underscore in a variant as a
 *  space). stackedFrames.test pins the markup these selectors read. */
export const ASK_CROP = [
  'flex min-h-0 flex-1 flex-col',
  'max-sm:[&_[role=log]>div:first-child>:has(~.self-end)]:hidden max-sm:[&_[role=log]~*]:hidden',
].join(' ');

/** What the cropped tutor holds, for a reader who cannot see it. */
export const TUTOR_SUMMARY_PHONE = `A replay of a recorded tutor session on ${THREAD_TOPIC.topic}: the student's last question, and the tutor's reply after it searches the student's notes.`;

/** Played once seen half in view; finished once it has been left, and
 *  under reduced motion. */
function TutorStage({ stage }: { stage: StageState }) {
  const [played, setPlayed] = useState(false);
  if (stage === 'visible' && !played) setPlayed(true);
  return (
    <div className={ASK_CROP} data-testid="landing-stage-ask-crop">
      <StageTutor fill="grow" run={stage === 'visible'} finished={stage === 'static' || (played && stage !== 'visible')} />
    </div>
  );
}

export function AskFrame() {
  const phone = usePhone();
  return (
    <ProductFrame
      name="Tutor"
      summary={phone ? TUTOR_SUMMARY_PHONE : TUTOR_SUMMARY}
      role="operable"
      touch="interactive"
      size="grow"
      reserve="min-h-[clamp(480px,_60svh,_580px)] max-sm:min-h-[320px]"
      className={ON_GROUND}
      testid="landing-stage-tutor-frame"
    >
      {(stage) => <TutorStage stage={stage} />}
    </ProductFrame>
  );
}

/** On a phone, the quiz at its tightest honest size: every question, answer,
 *  standing line and control stays, the air between them closes up. The
 *  stem's air 24 to 16 px; the verdict's held line (empty until a verdict
 *  lands, which replaces the standing line under it) 44 to 12 px; the answer
 *  rows 62 to 54 px (still past a 44 px target), 8 px apart; and the pager
 *  shares the button's row instead of a row of its own (the footer is the
 *  quiz column's last child; its empty placeholder goes). The question
 *  screen's own variables where it has them; utilities beat its component
 *  layer. */
export const CHECK_TIGHT = [
  'flex flex-1 flex-col',
  'max-sm:[&_[data-testid=landing-quiz-screen]]:[--quiz-q-stem-my:16px]',
  'max-sm:[&_[data-testid=landing-quiz-screen]]:[--quiz-q-feedback-mt:12px]',
  'max-sm:[&_[data-testid=landing-quiz-screen]]:[--quiz-q-feedback-mh:0px]',
  'max-sm:[&_[role=radiogroup]]:gap-2 max-sm:[&_[role=radio]]:py-3',
  'max-sm:[&_[data-testid=landing-quiz-screen]>div>div:last-child]:flex max-sm:[&_[data-testid=landing-quiz-screen]>div>div:last-child]:justify-between',
  'max-sm:[&_[data-testid=landing-quiz-screen]>div>div:last-child>span:empty]:hidden',
].join(' ');

/** The quiz, its state held by the page (StackedLoop), so Grow's "Try
 *  again" can start it over; its recording plays while the frame is half
 *  in view. */
export function CheckFrame({ check, growId }: { check: StageCheck; growId: string }) {
  const reduced = usePrefersReducedMotion();
  return (
    <ProductFrame
      name="Quiz"
      summary={QUIZ_SUMMARY}
      role="operable"
      touch="interactive"
      size="grow"
      reserve="min-h-[clamp(500px,_60svh,_580px)] max-sm:min-h-[500px]"
      className={ON_GROUND}
      testid="landing-quiz"
    >
      {(stage) => (
        <div className={CHECK_TIGHT} data-testid="landing-stage-check-tight">
          <StageQuiz
            fit="grow"
            state={check.quiz}
            recording={check.recording}
            playing={stage === 'visible'}
            onTake={check.take}
            opening={THREAD_START_MASTERY}
            onSeeMap={() => goToChapter(growId, !reduced)}
          />
        </div>
      )}
    </ProductFrame>
  );
}

/** Grow's mastery as drawn: Monday's until the frame is half in view, then
 *  (a moment later) the result. A new result met out of sight starts again
 *  from Monday, so the change is never played backwards. */
function useGrowShown(stage: StageState, store: number) {
  const target = growTarget(store);
  const [state, setState] = useState({ target, shown: THREAD_START_MASTERY });
  if (state.target !== target) setState({ target, shown: THREAD_START_MASTERY });
  useEffect(() => {
    if (!live(stage) || state.shown === target) return;
    const id = setTimeout(() => setState((s) => ({ ...s, shown: target })), stage === 'static' ? 0 : SETTLE_MS);
    return () => clearTimeout(id);
  }, [stage, target, state.shown]);
  return { shown: state.shown, grown: state.shown === target };
}

function GrowStage({ stage, onAction }: { stage: StageState; onAction: (a: GrowAction) => void }) {
  const { shown, grown } = useGrowShown(stage, useThreadMastery());
  return <StageGraph view="neighbourhood" mastery={shown} foot="grow" grown={grown && live(stage)} onAction={onAction} />;
}

/** `onAction`: Grow's next steps (Your turn, See the tutor, Try again). */
export function GrowFrame({ onAction }: { onAction: (a: GrowAction) => void }) {
  const store = useThreadMastery();
  return (
    <ProductFrame
      name="Knowledge graph"
      summary={graphSummary('neighbourhood', growTarget(store))}
      role="operable"
      touch="scroll-through"
      offscreen="keep"
      reserve="h-[clamp(460px,_58svh,_580px)] max-sm:h-[min(480px,_120vw)]"
      className={ON_GROUND}
      testid="landing-stage-grow-frame"
    >
      {(stage) => <GrowStage stage={stage} onAction={onAction} />}
    </ProductFrame>
  );
}

/** Branch: the close-up after the change; in view, the branch grows to
 *  the concept that comes next and its card opens (BranchMove). */
export function BranchFrame() {
  const store = useThreadMastery();
  return (
    <ProductFrame
      name="Knowledge graph"
      summary={nextSummary(store)}
      role="operable"
      touch="scroll-through"
      offscreen="keep"
      reserve="h-[clamp(460px,_58svh,_580px)] max-sm:h-[min(480px,_120vw)]"
      className={ON_GROUND}
      testid="landing-stage-branch-frame"
    >
      {(stage) => <StageGraph view="neighbourhood" mastery={growTarget(store)} foot={live(stage) ? 'branch' : 'grow'} branchScope="landing-stage-branch-graph" instant={stage === 'static'} />}
    </ProductFrame>
  );
}
