'use client';

/**
 * The act (the kit's fixed copy of stack/ConstellationAct): a course's
 * concepts as points in space (lib/landing/engine/constellation) that a
 * pinned stretch of scroll gathers, joins and colours, ending on the whole
 * semester as a map. The page's one scroll-taking moment; the scroll only
 * scrubs it, and scrolling back plays it backwards.
 *
 *   - Mastery colours are the app's (MASTERY_PALETTE; each hub in its course
 *     colour, as the real graph draws it; unnamed filler points
 *     unexplored), so the act's last frame and GraphFrame agree.
 *   - The first line is on screen as the act arrives, ahead of the points:
 *     while the stage is still coming up the page, its captions ride at the
 *     foot of the window, not the foot of the stage. The points are already
 *     coloured when "Mastery is the color." lands. Names that would crowd a
 *     course code are not shown.
 *   - `runway`: `full` (220svh on a phone, 270vh from md up) or `short`
 *     (180svh, 215vh). `handoff`: the title card leaves before the pin lets
 *     go, so the page moves on from the finished map, never from a D1 title
 *     sharing a screen with the next section's statement. `handoff="frame"`
 *     (short runway): then, on a window a frame pins on (FRAME_QUERY), the
 *     pin holds FRAME_ZONE more screens for the page to move the finished
 *     map into its frame; the act hands it the screen, its parts and the
 *     scene through `port` and draws nothing of the hand-off itself.
 *   - All four lines stay in the accessibility tree (one h2 and a list); the
 *     moving copies are hidden from it; a skip link jumps past the act.
 *   - A four-tick progress mark says how much is left: at the frame's right
 *     edge, or on a phone, in a row above the captions, clear of the points.
 *   - Reduced motion: one screen, the finished map, all four lines (the
 *     pinned height applies only with motion allowed).
 */
import { useEffect, useRef, type RefObject } from 'react';
import { MASTERY_PALETTE, TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { CONSTELLATION_LABELS, type Constellation as Scene } from '@/lib/landing/engine/constellation/scene';
import { cn } from '@/lib/cn';
import { ConstellationLines, SkipLink, type ActPort } from './constellationParts';
import { BEATS, COLOUR_AT, FRAME_QUERY, FRAME_ZONE, HANDOFF_BEATS, NAMES_AT, beatShown, clamp01 } from './constellationBeats';
import { D1, D2, SENTENCE, WRAP } from './typography';

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];
const TITLE_CARD = BEATS.length - 1;
/** Names whose places crowd a course code or each other. */
const SKIP = new Set(['Graphs', 'Hashing']);

const RUNWAY = {
  full: 'motion-safe:h-[220svh] motion-safe:md:h-[270vh]',
  short: 'motion-safe:h-[180svh] motion-safe:md:h-[215vh]',
} as const;
/** The short runway and, where a frame pins (FRAME_QUERY with motion
 *  allowed), FRAME_ZONE more screens (a literal, for the class scanner; a
 *  test holds it to the two). */
export const FRAME_RUNWAY = `${RUNWAY.short} [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-[315vh]`;

export interface ConstellationProps {
  /** The section's id (default 'constellation'). */
  id?: string;
  /** Where the skip link goes: the next section's id. Without one, the
   *  element after the act. */
  skipTo?: string;
  /** How long the pinned scroll is (default full; `handoff="frame"` is
   *  always the short one). */
  runway?: 'full' | 'short';
  /** The title card leaves before the pin lets go (default false); 'frame':
   *  and the page then moves the finished map into a frame (see above). */
  handoff?: boolean | 'frame';
  /** With `handoff="frame"`: where the act hands the page its parts. */
  port?: RefObject<ActPort | null>;
}

function TierKey() {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[length:clamp(15px,_1.15vw,_17px)] text-moss-700">
      {TIERS.map((t) => (
        <li key={t} className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: MASTERY_PALETTE[t] }} />
          {TIER_LABEL[t]}
        </li>
      ))}
    </ul>
  );
}

/** The pinned scroll the beats play over, px: the whole pin, less the
 *  frame hand-off's zone where there is one (`zoned`). */
function beatsSpan(height: number, vh: number, zoned: boolean): number {
  return Math.max(1, height - vh - (zoned ? FRAME_ZONE * vh : 0));
}

/** Where the reader is, written to the scene, the captions and the ticks
 *  (to the nodes: no React state per scroll frame). The scene is fetched
 *  when the act is within a screen of the window. With a frame hand-off,
 *  the parts it moves are handed to the page through `port`. */
function useAct(beats: typeof BEATS, frame: boolean, port: RefObject<ActPort | null> | undefined) {
  const sectionRef = useRef<HTMLElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const ticksRef = useRef<HTMLDivElement>(null);
  const beatRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ticks = useRef<(HTMLSpanElement | null)[]>([]);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const section = sectionRef.current, stage = stageRef.current, screen = screenRef.current;
    if (!section || !stage || !screen) return;
    let raf = 0;
    let loading = false;
    let cancelled = false;
    let scene: Scene | null = null;
    const handed: ActPort = { section, screen, ticks: ticksRef.current, foot: footRef.current, scene: null };
    const pins = window.matchMedia(FRAME_QUERY);
    if (port) port.current = handed;
    // The section's place on the page, measured on mount and whenever the
    // page's size changes: each frame then reads only scrollY.
    let place = { top: 0, height: 0, vh: 1 };
    const remeasure = () => {
      place = { top: section.getBoundingClientRect().top + window.scrollY, height: section.offsetHeight, vh: window.innerHeight };
      queue();
    };
    const measure = () => {
      raf = 0;
      const top = place.top - window.scrollY;
      const rect = { top, bottom: top + place.height, height: place.height };
      const vh = place.vh;
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const enter = still ? 1 : clamp01(1 - rect.top / vh);
      const through = still ? 1 : clamp01(-rect.top / beatsSpan(rect.height, vh, frame && pins.matches));
      if (!loading && rect.top < vh * 2 && rect.bottom > -vh) {
        loading = true;
        void import('@/lib/landing/engine/constellation/scene').then(({ mountConstellation }) => {
          if (cancelled) return;
          scene = mountConstellation(stage, labels.current, { palette: 'app', colourAt: COLOUR_AT, namesAt: NAMES_AT });
          handed.scene = scene;
          queue();
        });
      }
      scene?.set(enter, through);
      // While the stage is still coming up the page, its foot (captions and
      // their ground) rides at the foot of the window.
      if (footRef.current) footRef.current.style.transform = still || rect.top <= 0 ? '' : `translateY(${(-rect.top).toFixed(1)}px)`;
      let current = 0;
      beats.forEach((beat, i) => {
        const shown = beatShown(beat, i, enter, through);
        if (shown > 0.5) current = i;
        const el = beatRefs.current[i];
        if (!el) return;
        el.style.opacity = shown.toFixed(3);
        el.style.transform = `translateY(${((1 - shown) * 14).toFixed(1)}px)`;
        el.style.visibility = shown < 0.01 ? 'hidden' : 'visible';
      });
      ticks.current.forEach((t, i) => t?.toggleAttribute('data-on', i <= current && enter > 0.2));
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(measure);
    }
    const ro = new ResizeObserver(remeasure);
    ro.observe(document.documentElement);
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', remeasure);
    remeasure();
    return () => {
      cancelled = true;
      ro.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', remeasure);
      cancelAnimationFrame(raf);
      if (port?.current === handed) port.current = null;
      scene?.dispose();
    };
  }, [beats, frame, port]);

  return { sectionRef, screenRef, stageRef, footRef, ticksRef, beatRefs, ticks, labels };
}

export function Constellation({ id = 'constellation', skipTo, runway = 'full', handoff = false, port }: ConstellationProps) {
  const beats = handoff ? HANDOFF_BEATS : BEATS;
  const frame = handoff === 'frame';
  const { sectionRef, screenRef, stageRef, footRef, ticksRef, beatRefs, ticks, labels } = useAct(beats, frame, port);

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-labelledby={`${id}-title`}
      data-testid="landing-constellation"
      data-runway={frame ? 'short' : runway}
      className={cn('relative z-1 min-h-svh', frame ? FRAME_RUNWAY : RUNWAY[runway])}
    >
      <SkipLink sectionRef={sectionRef} skipTo={skipTo} />
      {/* What the act says, for every reader: the four lines in order. */}
      <div className="sr-only">
        <h2 id={`${id}-title`}>{BEATS[TITLE_CARD].text}</h2>
        <ol>
          {BEATS.map((beat) => (
            <li key={beat.text}>{beat.line ? `${beat.text} ${beat.line}` : beat.text}</li>
          ))}
        </ol>
      </div>

      <div ref={screenRef} className="sticky top-0 h-svh overflow-hidden motion-reduce:relative motion-reduce:h-[62svh]">
        <div ref={stageRef} aria-hidden className="absolute inset-0" />
        <ConstellationLines labels={CONSTELLATION_LABELS} refs={labels} skip={SKIP} graphFaces={frame} />

        {/* The four-tick progress mark: how much of the act is left. */}
        <div
          ref={ticksRef}
          aria-hidden
          className="pointer-events-none absolute right-[max(4.2vw,_22px)] top-1/2 flex -translate-y-1/2 flex-col gap-2 motion-reduce:hidden max-sm:left-[22px] max-sm:right-auto max-sm:top-[calc(100%_-_clamp(150px,_24vh,_230px)_-_clamp(20px,_4vh,_64px)_-_28px)] max-sm:translate-y-0 max-sm:flex-row"
        >
          {beats.map((beat, i) => (
            <span
              key={beat.text}
              ref={(el) => { ticks.current[i] = el; }}
              className="block h-6 w-0.5 rounded-full bg-moss-200 [transition:background-color_var(--dur-slow)_var(--ease-out)] data-[on]:bg-moss-700 max-sm:h-0.5 max-sm:w-6"
            />
          ))}
        </div>

        <div ref={footRef} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] motion-reduce:hidden">
          <div className="absolute inset-0 [background:linear-gradient(0deg,_var(--ld-page)_0%,_var(--ld-page)_30%,_transparent_100%)]" />
          {/* The moving captions (hidden from assistive technology: the list
              above says the same). */}
          <div className={cn(WRAP, 'absolute inset-x-0 bottom-[clamp(20px,_4vh,_64px)]')}>
            <div className="relative h-[clamp(150px,_24vh,_230px)]">
              {beats.map((beat, i) => {
                const title = i === TITLE_CARD;
                return (
                  <div
                    key={beat.text}
                    ref={(el) => { beatRefs.current[i] = el; }}
                    className={cn('invisible absolute inset-x-0 bottom-0 flex flex-col opacity-0', title ? 'items-center gap-4 text-center' : 'gap-3')}
                  >
                    <p className={title ? D1 : D2}>{beat.text}</p>
                    {beat.line && <p className={SENTENCE}>{beat.line}</p>}
                    {beat.key && <TierKey />}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {/* Reduced motion keeps the ground under the map's foot. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[30%] [background:linear-gradient(0deg,_var(--ld-page)_0%,_var(--ld-page)_30%,_transparent_100%)] motion-reduce:block" />
      </div>

      {/* Reduced motion: the finished map above, all four lines under it. */}
      <div aria-hidden className={cn(WRAP, 'hidden flex-col gap-6 pb-[clamp(48px,_8vh,_96px)] motion-reduce:flex')}>
        {BEATS.slice(0, TITLE_CARD).map((beat) => (
          <div key={beat.text} className="flex flex-col gap-2">
            <p className={cn(SENTENCE, 'font-semibold text-moss-900')}>{beat.text}</p>
            {beat.line && <p className={SENTENCE}>{beat.line}</p>}
            {beat.key && <TierKey />}
          </div>
        ))}
        <p className={cn(D1, 'mt-4')}>{BEATS[TITLE_CARD].text}</p>
        <p className={SENTENCE}>{BEATS[TITLE_CARD].line}</p>
      </div>
    </section>
  );
}
