'use client';

/**
 * The loop stage, pinned (wide windows at least 680 px tall, motion
 * allowed): one sticky screen on its own ground, the rail on the left, one
 * frame on the right with what it shows said under it (the scope), inside a
 * track 4.3 screens tall. As the page scrolls through it the rail advances
 * (Map, Ask, Check, Grow) and the frame swaps the real component it holds:
 *
 *   Map    the knowledge graph: the whole semester, as the act left it,
 *          until the scroll is part way through Map; then its camera eases
 *          onto MA 242, inside the pin, Eigenvalues ringed
 *   Ask    the tutor's chat panel, a recorded session's last reply
 *   Check  the quiz, operable (the page keeps scrolling natively)
 *   Grow   Eigenvalues and its neighbours, close up, changing in front of
 *          the reader: the visitor's result, or until they have one, a
 *          recorded run
 *   Branch Grow's graph carries on: a branch grows to the concept that
 *          builds on Eigenvalues, the ring and the camera follow it, and
 *          its card opens (BranchMove)
 *
 * The act's page becomes the frame (useHandOff): for one screen both are
 * pinned, the act's screen clipped to a card that shrinks onto the frame,
 * its map sliding onto Map's graph, which is drawn whole under it, so the
 * frame opens on the map the act left. The section's top is the end of
 * that zone (the step's scroll counts from it; the act's skip link lands
 * there); its track starts a screen above it, on the stage's moss ground.
 * Map's view mounts once the act is near (within three screens) and the
 * page is idle, so its layout has settled long before its seats are read;
 * the other three once the scroll is part way through Map (useLoopScroll
 * `warm`), after the camera's move. Above the stage's own pin (`before`,
 * the hand-off's zone) the frame is Map on the whole semester and every
 * change in it cuts, so a reader coming back from a later step finds it
 * at rest under the act's card, never mid-move.
 *
 * The frame is one surface that never moves or resizes; its views are
 * layers in it (pinnedParts Layer). The arriving view fades in and rises
 * 8 px while the leaving one fades out in place, quicker. A view that is not
 * shown is inert; if focus was in it, focus moves to the new step's button,
 * or, when the reader went on from the end of a view (its "Next" button, or
 * Tab past it), into the next view. A polite status names a step once it
 * has held for a moment.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { FRAME_SURFACE, WRAP, firstUsable, useStage } from '../../kit';
import type { ActPort } from '../../kit/constellationParts';
import { graphSummary, growTarget, nextSummary, type GrowAction } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY, useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { CAPTION_GAP_CLASS, STAGE_MAX_CLASS, PIN_PAD_CLASSES } from './checkFit';
import { LoopHeader, LoopRail } from './LoopRail';
import { Layer, OVER_ACT, PIN_PULL_UP, SkipLink, StepStatus, ZONE_TRACK } from './pinnedParts';
import { StageGraph } from './StageGraph';
import { QUIZ_SUMMARY, StageQuiz } from './StageQuiz';
import { StageTutor, TUTOR_SUMMARY } from './StageTutor';
import { LOOP_STEPS, STEP_INDEX } from './steps';
import { useLoopScroll } from './useLoopScroll';
import type { StageCheck } from './useStageQuiz';
import { useHandOff } from './useHandOff';
import { useAskReplay, useGraphMastery } from './useStageViews';

/** The frame's surface: the app's paper on the stage's moss ground. */
export const STAGE_FRAME = cn(FRAME_SURFACE, 'bg-bg-panel shadow-none');

/** Which layer shows step `i`: one each. */
const LAYER_OF = [0, 1, 2, 3, 3] as const;

/** The rail and the frame: 4.5fr | 7.5fr, and from 1280 px 4fr | 8fr, the
 *  product the larger share (a 1024 px window's rail needs its room). The
 *  gap is a variable: the section's opening reaches across it (LoopHeader). */
export const STAGE_GRID =
  'grid-cols-[minmax(0,_4.5fr)_minmax(0,_7.5fr)] [--stage-gap:--spacing(14)] gap-x-[var(--stage-gap)] xl:grid-cols-[minmax(0,_4fr)_minmax(0,_8fr)] xl:[--stage-gap:--spacing(12)]';
/** Where the section's opening stands (LoopHeader): on a window taller
 *  than 820 px a row of its own over the steps and the frame, the width of
 *  the stage; on a shorter one over the steps, the frame running the whole
 *  height beside both (the quiz needs every pixel of it). Its measures are
 *  checkFit's HEAD_ROW. */
export const STAGE_AREAS =
  "grid-rows-[auto_minmax(0,_1fr)] [grid-template-areas:'head_head'_'rail_frame'] gap-y-[clamp(20px,_3svh,_36px)] [@media(max-height:820px)]:[grid-template-areas:'head_frame'_'rail_frame'] [@media(max-height:820px)]:gap-y-4";

/** Moves focus as the step changes: into the step's view when the reader
 *  asked for it (the returned `intoView`, called before the step changes),
 *  else off a view going inert to its step's button. */
function useStepFocus(index: number, frame: RefObject<HTMLElement | null>, layers: RefObject<(HTMLElement | null)[]>, buttons: RefObject<(HTMLButtonElement | null)[]>) {
  const wanted = useRef<number | null>(null);
  useLayoutEffect(() => {
    const asked = wanted.current;
    wanted.current = null;
    const layer = layers.current[LAYER_OF[index]];
    if (asked === index && layer) {
      // Its first control, or, a view with none (Grow once the visitor's
      // quiz has lifted the concept), the view itself: named and described.
      const into = firstUsable(layer) ?? layer;
      if (into === layer) layer.setAttribute('tabindex', '-1');
      into.focus({ preventScroll: true });
      return;
    }
    const el = document.activeElement;
    if (el instanceof HTMLElement && frame.current?.contains(el) && el.closest('[inert]')) {
      buttons.current[index]?.focus({ preventScroll: true });
    }
  }, [index, frame, layers, buttons]);
  return useCallback((step: number) => {
    wanted.current = step;
  }, []);
}

/** True once `el` is within `margin` of the window (once: never false again). */
function useNear(el: RefObject<HTMLElement | null>, margin: string): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = el.current;
    if (near || !node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: margin });
    io.observe(node);
    return () => io.disconnect();
  }, [el, margin, near]);
  return near;
}

/** True once `on` and the page has been idle a moment (Map's graph: its
 *  layout's one long task kept off a scroll). */
function useIdle(on: boolean): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!on || idle) return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => setIdle(true), { timeout: 1200 });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(() => setIdle(true), 200);
    return () => clearTimeout(id);
  }, [on, idle]);
  return idle;
}

/** `next`: the id past the stage (its skip link). `check`: the page's quiz
 *  and its recording (Body), shared with the stacked page. `act`: the act's parts, for
 *  the hand-off (the kit's Constellation `port`). */
export function PinnedLoop({ next, check, act }: { next: string; check: StageCheck; act: RefObject<ActPort | null> }) {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const fillsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const layersRef = useRef<(HTMLDivElement | null)[]>([]);
  const frameRef = useRef<HTMLDivElement>(null);
  // The steps count from the section's top: the zone's end.
  const { index, enteredAt, jumping, jump, zoomed, warm, before } = useLoopScroll(sectionRef, fillsRef);
  const { seen } = useStage(frameRef);
  const mapReady = useIdle(useNear(trackRef, '300% 0px'));
  const store = useThreadMastery();
  const key = LOOP_STEPS[index].key;
  const graph = useGraphMastery(key, store);
  const ask = useAskReplay(key, enteredAt);
  const intoView = useStepFocus(index, frameRef, layersRef, buttonsRef);
  const parts = useMemo(() => ({ act, track: trackRef, screen: screenRef, frame: frameRef }), [act]);
  useHandOff(sectionRef, parts);

  /** To step `to`, focus going into its view. */
  const goTo = (to: number) => {
    intoView(to);
    jump(to);
  };
  /** "Next" from the end of view `i`. */
  const onward = (i: number) => (i + 1 < LOOP_STEPS.length ? { name: LOOP_STEPS[i + 1].name, go: () => goTo(i + 1) } : undefined);
  const onGrowAction = (action: GrowAction) => {
    if (action === 'try-again') check.quiz.restart();
    if (action === 'your-turn') check.take();
    goTo(action === 'ask-tutor' ? STEP_INDEX.ask : STEP_INDEX.check);
  };
  const layer = (i: number) => (el: HTMLDivElement | null) => { layersRef.current[i] = el; };

  return (
    <section ref={sectionRef} id="loop" aria-labelledby="loop-title" data-testid="landing-stage" data-step={key} className={cn(OVER_ACT, PIN_PULL_UP, 'flow-root')}>
      <SkipLink to={next} />
      <StepStatus index={index} jumping={jumping} />
      <div ref={trackRef} className={cn('relative bg-moss-75', ZONE_TRACK)}>
        <div ref={screenRef} className={cn('sticky top-0 flex h-svh flex-col', PIN_PAD_CLASSES)}>
          <div className={cn(WRAP, 'my-auto grid min-h-0 flex-1', STAGE_GRID, STAGE_AREAS, STAGE_MAX_CLASS)}>
            <LoopHeader cut={before} />
            <LoopRail active={index} fillsRef={fillsRef} buttonsRef={buttonsRef} onPick={jump} frameId="loop-frame" cut={before} />
            <div className={cn('flex min-h-0 flex-col [grid-area:frame]', CAPTION_GAP_CLASS)}>
              <div id="loop-frame" ref={frameRef} data-stage-frame className={cn('relative isolate min-h-0 flex-1 overflow-clip', STAGE_FRAME)}>
                {mapReady && (
                  <Layer on={key === 'map'} cut={before} name="Knowledge graph" summary={graphSummary(zoomed ? 'course' : 'semester', THREAD_START_MASTERY)} testid="landing-stage-graph" layerRef={layer(0)} next={onward(0)}>
                    <StageGraph view="semester" mastery={THREAD_START_MASTERY} zoomed={zoomed} foot="map" shown={key === 'map'} instant={before} />
                  </Layer>
                )}
                {seen && warm && (
                  <>
                    <Layer on={key === 'ask'} cut={before} name="Tutor" summary={TUTOR_SUMMARY} testid="landing-stage-tutor" layerRef={layer(1)} next={onward(1)}>
                      <StageTutor run={ask.run} finished={ask.finished} />
                    </Layer>
                    <Layer on={key === 'check'} cut={before} name="Quiz" summary={QUIZ_SUMMARY} testid="landing-stage-quiz" layerRef={layer(2)} next={onward(2)}>
                      <StageQuiz
                        state={check.quiz}
                        recording={check.recording}
                        playing={key === 'check'}
                        onTake={check.take}
                        opening={THREAD_START_MASTERY}
                        onSeeMap={() => goTo(STEP_INDEX.grow)}
                      />
                    </Layer>
                    {/* Grow and Branch: one graph, so Branch's move carries
                        on from Grow's picture (BranchMove). */}
                    <Layer
                      on={key === 'grow' || key === 'branch'}
                      cut={before}
                      name="Knowledge graph"
                      summary={key === 'branch' ? nextSummary(store) : graphSummary('neighbourhood', growTarget(store))}
                      testid="landing-stage-grow-graph"
                      layerRef={layer(3)}
                      next={key === 'grow' ? onward(3) : undefined}
                    >
                      <StageGraph view="neighbourhood" mastery={graph.mastery} foot={key === 'branch' ? 'branch' : 'grow'} branchScope="landing-stage-branch-graph" grown={graph.grown} cut={graph.cut} onAction={onGrowAction} />
                    </Layer>
                  </>
                )}
              </div>
              {/* The caption row under the frame (checkFit CAPTION_ROW), kept
                  as air so the frame and the rail keep their measures. */}
              <div aria-hidden className="min-h-7" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
