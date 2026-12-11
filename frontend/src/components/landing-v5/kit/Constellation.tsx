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
 *     coloured when "Quizzes color your map" lands. Names that would crowd a
 *     course code are not shown.
 *   - `runway`: `full` (220svh on a phone, 270vh from md up) or `short`
 *     (180svh, 215vh). `handoff`: the title card leaves before the pin lets
 *     go, so the page moves on from the finished map, never from a title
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
import type { Seats } from '@/lib/landing/engine/constellation/handOff';
import { readSeats } from '../bodies/stage/readSeats';
import {
  BEATS, COLOUR_AT, FRAME_QUERY, FRAME_ZONE, HANDOFF_BEATS, NAMES_AT, PHONE_CAPTION_GAP, PHONE_CENTRE, PHONE_FOCUS, PHONE_SETTLE_AT, PHONE_ZONE,
  SETTLE_AT, beatShown, clamp01, type Beat,
} from './constellationBeats';
import styles from './Constellation.module.css';
import { D2, SENTENCE, WRAP } from './typography';
import { fitOneLine } from './oneLine';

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
export const FRAME_RUNWAY = 'motion-safe:h-[260svh] motion-safe:md:h-[295vh] [@media(min-width:1024px)_and_(min-height:680px)_and_(prefers-reduced-motion:no-preference)]:h-[315vh]';

/** The ground under the captions: the page's colour at the foot, gone by
 *  44% up. With a frame hand-off it sits in the card, in the card's paper
 *  (the hand-off writes its colour), masked rather than painted, so it is
 *  never drawn outside the card. */
const GROUND = '[background:linear-gradient(0deg,_var(--ld-page)_0%,_var(--ld-page)_30%,_transparent_100%)]';
/** How far the captions stand off the window's foot: a phone keeps them
 *  low, under the points; from 640 px they sit centred and clear of the
 *  floor (the owner found them stuck to it). `captionFoot` is the same
 *  value in pixels, for the lift below. */
const CAPTION_FOOT = 'bottom-[clamp(20px,_4vh,_64px)] sm:bottom-[clamp(56px,_12vh,_128px)]';
const captionFoot = (vh: number) =>
  window.innerWidth >= 640 ? Math.min(128, Math.max(56, 0.12 * vh)) : Math.min(64, Math.max(20, 0.04 * vh));
const CARD_GROUND = 'pointer-events-none absolute inset-x-0 bottom-0 h-[44%] bg-[var(--ld-page)] [mask-image:linear-gradient(0deg,_black_30%,_transparent_100%)] motion-reduce:hidden';

/** Whether the browser holds the captions at the window's foot itself
 *  (Constellation.module.css: a scroll-driven animation, on the
 *  compositor). Where it cannot, the script writes the hold each frame. */
const cssRide = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('animation-timeline: view()');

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
    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 sm:justify-center text-[length:clamp(15px,_1.15vw,_17px)] text-moss-700">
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
 *  hand-off's zone (`zone` screens) where there is one. */
function beatsSpan(height: number, vh: number, zone: number): number {
  return Math.max(1, height - vh - zone * vh);
}

/** `v` a damped step toward `target`, `dt` seconds on (0.12 s, at most
 *  1.4 a second), there when near. */
function approach(v: number, target: number, dt: number): number {
  const step = (target - v) * (1 - Math.exp(-dt / 0.12));
  const next = v + Math.max(-1.4 * dt, Math.min(1.4 * dt, step));
  return Math.abs(target - next) < 1e-4 ? target : next;
}

const smoothIn = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** While the act is still coming up the page, its first line rides at the
 *  window's foot, and the act's top edge (where the section above ends)
 *  crosses it. The line waits until that edge is SEAM_CLEAR px above it,
 *  then comes in over SEAM_RAMP of a screen: it is never drawn cut by the
 *  edge, nor under the hero's own fade. */
const SEAM_CLEAR = 24;
const SEAM_RAMP = 0.1;
/** The act's top edge, while it comes up, is softened by a band of the
 *  page's colour this tall (a share of the screen), going as it pins. */
const SEAM_SOFT = 0.2;

/** The act's top edge at `top` px down a `vh` window (the first line's top
 *  `firstUp` px above its foot): writes the soft band's opacity to `soft`
 *  and gives the share of the first line the edge allows. */
function seamAt(top: number, vh: number, firstUp: number, still: boolean, soft: HTMLElement | null): number {
  const away = still || top <= 0;
  if (soft) soft.style.opacity = away ? '0' : smoothIn(0, SEAM_SOFT * vh, top).toFixed(3);
  return away ? 1 : smoothIn(SEAM_CLEAR, SEAM_CLEAR + SEAM_RAMP * vh, vh - firstUp - top);
}

/** `el`'s top inside `ancestor`, px, as laid out (transforms aside). */
function offsetWithin(el: HTMLElement, ancestor: HTMLElement): number {
  let y = 0;
  let at: HTMLElement | null = el;
  while (at && at !== ancestor) {
    y += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  return y;
}

/** A phone's ticks come in over this stretch of the act's way up the
 *  window (`enter`): after its screen has passed the riding caption. */
const TICKS_IN = [0.86, 1] as const;

/** On a phone the followed concept's name comes in over this stretch of
 *  the flatten (it is not drawn in the act there). */
const LEAD_NAME_IN = [0.15, 0.32] as const;

/** The stacked stage's first graph on a phone (MA 242 alone). */
const PHONE_LANE = '#loop [data-landing-graph-lane][data-view="course"]';

/** The stacked stage's first graph (a phone's Map: MA 242 alone), as it
 *  draws it, centred PHONE_CENTRE down a window `vh` tall, for the act to
 *  close on in place; null until that graph has come to rest. */
function phoneSeats(vh: number): Seats | null {
  const lane = document.querySelector<HTMLElement>(PHONE_LANE);
  if (!lane || !lane.hasAttribute('data-settled')) return null;
  const top = lane.getBoundingClientRect().top;
  const raw = readSeats(lane, top);
  if (!raw) return null;
  let lo = Infinity, hi = -Infinity;
  raw.nodes.forEach((n) => {
    lo = Math.min(lo, n.y - n.r, n.label ? n.label.y - n.label.size : Infinity);
    hi = Math.max(hi, n.y + n.r, n.label ? n.label.y + n.label.size : -Infinity);
  });
  return readSeats(lane, top - (PHONE_CENTRE * vh - (lo + hi) / 2));
}

/** Where the reader is in the act (its box `rect` in a `vh` window):
 *  `enter` how far it has come up the window, `through` how far through
 *  its beats, `atPlace` whether a frame hand-off happens in place (no frame
 *  pins, motion allowed) and `z` how far through it (share of PHONE_ZONE). */
function actProgress(rect: { top: number; height: number }, vh: number, still: boolean, frame: boolean, pinned: boolean) {
  const enter = still ? 1 : clamp01(1 - rect.top / vh);
  const atPlace = frame && !pinned && !still;
  const span = beatsSpan(rect.height, vh, frame && pinned ? FRAME_ZONE : atPlace ? PHONE_ZONE : 0);
  const through = still ? 1 : clamp01(-rect.top / span);
  const z = atPlace ? clamp01((-rect.top - span) / (PHONE_ZONE * vh)) : 0;
  return { enter, through, atPlace, z };
}

/** The captions' foot's transform: `ride` while the stage is still coming
 *  up the page (it rides at the window's foot); in place, the stage's
 *  ground, rising over the act's end, carries the caption up before it
 *  (its band, `band` px down the window, starts 4% of a screen under its
 *  top). The band's edge is in the act's screen, which scrolls on once the
 *  pin lets go (the act's foot `bottom` px down): the lift then holds. */
function footTransform(ride: string, band: number | undefined, bottom: number, vh: number): string {
  if (ride || band === undefined) return ride;
  const lift = footLift(band, bottom, vh);
  return lift < 0 ? `translateY(${lift.toFixed(1)}px)` : '';
}

/** How far the stage's ground has lifted the captions' foot (px, up is
 *  negative; 0 until its band reaches the caption). */
function footLift(band: number, bottom: number, vh: number): number {
  const screenTop = Math.min(0, bottom - vh);
  return Math.min(0, band - screenTop + 0.04 * vh - PHONE_CAPTION_GAP - (vh - captionFoot(vh)));
}

/** A window this short (a phone held sideways) has no room over the
 *  caption: the map fills it down to the caption's own line. Lifted there,
 *  the caption rode up over the map's names. So in such a window it goes
 *  as the ground reaches it, gone within SHORT_FADE_PX of lift. */
const SHORT_WINDOW_PX = 520;
const SHORT_FADE_PX = 36;

/** The caption's opacity under a lift, in a window `vh` tall ('' leaves
 *  it as the stylesheet has it). */
export function footOpacity(lift: number, vh: number): string {
  if (vh >= SHORT_WINDOW_PX || lift >= 0) return '';
  return Math.max(0, 1 + lift / SHORT_FADE_PX).toFixed(3);
}

/** Writes each caption's share shown to its node (the first's held by
 *  the seam, `firstClear`); gives the last more than half shown. */
function showBeats(beats: readonly Beat[], els: readonly (HTMLDivElement | null)[], enter: number, through: number, firstClear: number): number {
  let current = 0;
  beats.forEach((beat, i) => {
    const shown = beatShown(beat, i, enter, through) * (i ? 1 : firstClear);
    if (shown > 0.5) current = i;
    const el = els[i];
    if (!el) return;
    el.style.opacity = shown.toFixed(3);
    el.style.transform = `translateY(${((1 - shown) * 14).toFixed(1)}px)`;
    el.style.visibility = shown < 0.01 ? 'hidden' : 'visible';
  });
  return current;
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
  const groundRef = useRef<HTMLDivElement>(null);
  const seamRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const ticksRef = useRef<HTMLDivElement>(null);
  const beatRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ticks = useRef<(HTMLSpanElement | null)[]>([]);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    const section = sectionRef.current, stage = stageRef.current, screen = screenRef.current, card = cardRef.current;
    if (!section || !stage || !screen || !card) return;
    let raf = 0;
    let loading = false;
    let cancelled = false;
    let scene: Scene | null = null;
    // The page moves the card (the picture, its names, its ground); the
    // captions stay over it.
    const handed: ActPort = { section, screen: card, ticks: ticksRef.current, foot: footRef.current, scene: null };
    const pins = window.matchMedia(FRAME_QUERY);
    const rideInCss = cssRide();
    if (port) port.current = handed;
    // The hand-off in place (no frame pins): the graph it closes on, the
    // scene it was given to, and whether the scene is handed off.
    let seats: Seats | null = null;
    let gave: Scene | null = null;
    let inPlace = false;
    let lastZ = -1;
    // Its clock: the move shown, damped once (so a graph that comes to rest
    // late, mid-zone, is glided onto, never jumped to) and speed-capped.
    let flatShown = 0, placeT = 0, placeStarted = false, placeGliding = false;
    // The followed concept's name (a phone draws only the course codes in
    // the act): shown as the map lands on the stage's graph, which names it.
    const leadName = labels.current[CONSTELLATION_LABELS.findIndex((l) => l.lead)] ?? null;
    const loop = () => document.getElementById('loop');
    // The section's place on the page, measured on mount and whenever the
    // page's size changes: each frame then reads only scrollY.
    let place = { top: 0, height: 0, vh: 1 };
    // The first line's top, px above the window's foot while it rides there.
    let firstUp = 0;
    const remeasure = () => {
      place = { top: section.getBoundingClientRect().top + window.scrollY, height: section.offsetHeight, vh: window.innerHeight };
      const foot = footRef.current, first = beatRefs.current[0];
      firstUp = foot && first ? foot.offsetHeight - offsetWithin(first, foot) : 0;
      queue();
    };
    /** The hand-off in place at `z` (share of PHONE_ZONE): the map turns
     *  face-on and closes on the stacked stage's first graph, the other
     *  courses fading, farthest first; nothing until that graph is known. */
    const inPlaceAt = (z: number, vh: number) => {
      if (!scene) return;
      const want = smoothIn(PHONE_FOCUS[0], PHONE_FOCUS[1], z);
      if (want > 0 && !seats) seats = phoneSeats(vh);
      const target = seats ? want : 0;
      const now = performance.now();
      const dt = placeStarted ? Math.min(0.1, (now - placeT) / 1000) : 0;
      placeT = now;
      placeStarted = true;
      flatShown = dt > 0 ? approach(flatShown, target, dt) : target;
      placeGliding = flatShown !== target;
      const flat = flatShown;
      if (leadName) {
        leadName.style.display = flat > 0 ? 'inline' : '';
        // In once MA 242's code has gone round under its hub (it starts
        // where this name would), then whole the rest of the way onto the
        // stage's graph.
        leadName.style.filter = flat > 0 && flat < LEAD_NAME_IN[1] ? `opacity(${smoothIn(LEAD_NAME_IN[0], LEAD_NAME_IN[1], flat).toFixed(3)})` : '';
      }
      if (flat <= 0 || !seats) {
        if (inPlace) scene.handOff(null);
        inPlace = false;
        return;
      }
      if (gave !== scene) {
        scene.setSeats(seats);
        gave = scene;
      }
      const clip = { left: 0, top: 0, width: card.clientWidth || window.innerWidth, height: card.clientHeight || vh };
      scene.handOff({ clip, turn: 0, flat, fillers: clamp01(flat * 1.4), names: 1 - smoothIn(0, 0.35, flat), lines: 1, drawn: true });
      inPlace = true;
    };

    /** The scene, fetched once the act is within a screen of the window. */
    const load = (rect: { top: number; bottom: number }, vh: number) => {
      if (loading || rect.top >= vh * 2 || rect.bottom <= -vh) return;
      loading = true;
      void import('@/lib/landing/engine/constellation/scene').then(({ mountConstellation }) => {
        if (cancelled) return;
        scene = mountConstellation(stage, labels.current, {
          palette: 'app', colourAt: COLOUR_AT, namesAt: NAMES_AT, settleAt: frame ? (pins.matches ? SETTLE_AT : PHONE_SETTLE_AT) : undefined,
        });
        handed.scene = scene;
        queue();
      });
    };
    /** The hand-off in place at `z`: only when it moves, or while the graph
     *  it closes on is awaited (a phone's, in view or near). */
    const stepInPlace = (atPlace: boolean, z: number, bottom: number, vh: number) => {
      const awaiting = atPlace && z > PHONE_FOCUS[0] && !seats && bottom > 0 && Boolean(document.querySelector(PHONE_LANE));
      if ((atPlace || inPlace) && (z !== lastZ || placeGliding || awaiting)) inPlaceAt(z, vh);
      lastZ = z;
      if (placeGliding || awaiting) queue();
    };
    /** The captions' foot, the act's ticks and the card's ground. The ride
     *  (the hold at the window's foot) is the stylesheet's where it can be. */
    const placeFoot = (atPlace: boolean, z: number, enter: number, rect: { top: number; bottom: number }, vh: number, still: boolean) => {
      const ride = still || rect.top <= 0 || rideInCss ? '' : `translateY(${(-rect.top).toFixed(1)}px)`;
      const band = atPlace ? loop()?.getBoundingClientRect().top : undefined;
      if (footRef.current) footRef.current.style.transform = footTransform(ride, band, rect.bottom, vh);
      // Only in place: where a frame pins, the page's hand-off owns the foot.
      if (atPlace && footRef.current) footRef.current.style.opacity = ride || band === undefined ? '' : footOpacity(footLift(band, rect.bottom, vh), vh);
      // A phone's ticks stand in a row just over the captions' box. While
      // the act comes up the page they come up with its screen, through
      // the caption riding at the window's foot (a short rule struck under
      // its first word): they wait until the screen is nearly in place.
      const phone = window.innerWidth < 640;
      if (ticksRef.current && (atPlace || phone)) {
        const arriving = phone && !still && enter < 1 ? smoothIn(TICKS_IN[0], TICKS_IN[1], enter) : 1;
        const leaving = atPlace && z > 0 ? 1 - smoothIn(0, PHONE_FOCUS[0] + 0.12, z) : 1;
        ticksRef.current.style.opacity = arriving < 1 || leaving < 1 ? Math.min(arriving, leaving).toFixed(3) : '';
      }
      if (frame && groundRef.current) groundRef.current.style.transform = ride;
    };

    const measure = () => {
      raf = 0;
      const top = place.top - window.scrollY;
      const rect = { top, bottom: top + place.height, height: place.height };
      const vh = place.vh;
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const { enter, through, atPlace, z } = actProgress(rect, vh, still, frame, pins.matches);
      load(rect, vh);
      scene?.set(enter, through);
      stepInPlace(atPlace, z, rect.bottom, vh);
      placeFoot(atPlace, z, enter, rect, vh, still);
      const seamClear = seamAt(rect.top, vh, firstUp, still, seamRef.current);
      // Where the frame pins, the title card stays until the page hands
      // it over (useHandOff); elsewhere it leaves before the pin lets go.
      const current = showBeats(frame ? BEATS : beats, beatRefs.current, enter, through, seamClear);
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

  return { sectionRef, screenRef, cardRef, stageRef, footRef, groundRef, seamRef, ticksRef, beatRefs, ticks, labels };
}

export function Constellation({ id = 'constellation', skipTo, runway = 'full', handoff = false, port }: ConstellationProps) {
  const beats = handoff ? HANDOFF_BEATS : BEATS;
  const frame = handoff === 'frame';
  const { sectionRef, screenRef, cardRef, stageRef, footRef, groundRef, seamRef, ticksRef, beatRefs, ticks, labels } = useAct(beats, frame, port);

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-labelledby={`${id}-title`}
      data-testid="landing-constellation"
      data-runway={frame ? 'short' : runway}
      className={cn('relative z-1 min-h-svh', styles.act, frame ? FRAME_RUNWAY : RUNWAY[runway])}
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
        {/* The card: what a frame hand-off clips and moves. */}
        <div ref={cardRef} className="absolute inset-0">
          <div ref={stageRef} aria-hidden className="absolute inset-0" />
          <ConstellationLines labels={CONSTELLATION_LABELS} refs={labels} skip={SKIP} graphFaces={frame} />
          {frame && <div ref={groundRef} aria-hidden data-act-ground className={cn(CARD_GROUND, styles.ride)} />}
        </div>

        {/* The act's top edge, softened while it comes up the page (useAct). */}
        <div ref={seamRef} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[20%] opacity-0 [background:linear-gradient(180deg,_var(--ld-page)_0%,_var(--ld-page)_12%,_transparent_100%)] motion-reduce:hidden" />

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

        <div ref={footRef} aria-hidden className={cn('pointer-events-none absolute inset-x-0 bottom-0 h-[44%] motion-reduce:hidden', styles.ride)}>
          {!frame && <div className={cn('absolute inset-0', GROUND)} />}
          {/* The moving captions (hidden from assistive technology: the list
              above says the same). */}
          <div className={cn(WRAP, 'absolute inset-x-0', CAPTION_FOOT)}>
            <div className="relative h-[clamp(150px,_24vh,_230px)]">
              {beats.map((beat, i) => {
                const title = i === TITLE_CARD;
                return (
                  <div
                    key={beat.text}
                    ref={(el) => { beatRefs.current[i] = el; }}
                    className={cn('invisible absolute inset-x-0 bottom-0 flex flex-col opacity-0', title ? 'items-center gap-4 text-center' : 'gap-3 sm:items-center sm:text-center')}
                  >
                    {/* The title card at its lines' size, not D1: the loop's
                        opening just after it is the page's main idea, and a
                        larger line before it made it read as a caption
                        (owner, 2026-12-09). */}
                    <p ref={fitOneLine} className={D2}>{beat.text}</p>
                    {beat.line && <p data-title-line={title || undefined} className={SENTENCE}>{beat.line}</p>}
                    {beat.key && <TierKey />}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {/* Reduced motion keeps the ground under the map's foot. */}
        <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 bottom-0 hidden h-[30%] motion-reduce:block', GROUND)} />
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
        <p ref={fitOneLine} className={cn(D2, 'mt-4')}>{BEATS[TITLE_CARD].text}</p>
        <p className={SENTENCE}>{BEATS[TITLE_CARD].line}</p>
      </div>
    </section>
  );
}
