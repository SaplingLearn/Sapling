'use client';

/**
 * The act's hand-off to the pinned stage (Body: the kit's Constellation with
 * `handoff="frame"`, PinnedLoop under it). The act's own page becomes the
 * stage's frame: one card, the act's screen clipped, shrinks from the window
 * onto the frame's graph. While it is still large, each course is carried as
 * one piece to where the real graph's picture stands (that picture, read off
 * the real graph by readSeats, scaled to the card), and its named points,
 * names, rings and lines slide onto what the real graph draws for them; the
 * rest of the move is one shrink of that picture with the card, so the real
 * graph, drawn whole under the card, takes over with nothing to see change.
 *
 * Both are pinned the whole time (the act's pin holds FRAME_ZONE more
 * screens, the stage's track starts that much before its own top), so
 * nothing moves natively while the picture travels: the frame and the rail
 * are measured once (and on resize), and each frame reads only scrollY and
 * two attributes. One writer, reads first, then per-element styles, each
 * written only when it changes.
 *
 * TIMELINE. `h` is the zone's progress, 0..1 over one screen of pinned
 * scroll (900 px on a 1440 x 900 window; handOffTimeline has the numbers).
 * Every move is a smoothstep, still where it starts and lands:
 *
 *   h            what moves
 *   0    → 0.08  the scene's own motion stops; the act's ticks and foot fade;
 *                at 0.01, before anything moves, the names take the real
 *                graph's face (a cut: FACE_AT)
 *   0.02 → 0.58  THE MOVE: the card's clip from the window to the frame's
 *                graph (1 px inside its border, its foot at the graph's
 *                key), corners rounding, paper turning to the frame's; its
 *                left edge leads (0.02 → 0.26), clearing the rail's column
 *   0.02 → 0.18  the filler points and lines fade (the names the real graph
 *                does not draw, by 0.12); the concept names stay up
 *   0.02 → 0.20  each course carried, as one piece, to its place, its hub
 *                taking its seat's size as it goes, its named points kept
 *                clear of the hub as the course draws in
 *   0.05 → 0.29  the named points onto their seats, one a little after
 *                another, a slide that would pass over its hub bowing
 *                round it: the real sizes (never larger), rings, lines;
 *                the names onto the real ones, keeping to their points,
 *                giving way where they pass over their hub's disc or code
 *   ~0.14 → 0.58 the rail, one block after another in reading order, each
 *                once the card's left edge has passed its words' right edge
 *                (wholly clear of the card); by the landing, the
 *                scope line and the graph's key, under the card's foot
 *   0.64 → 0.80  the card fades off the real graph: the same picture
 *   0.80 → 1     hold, then Map's first MAP_ZOOM_AT
 *
 * The real graph is mounted and settled well before the zone (PinnedLoop),
 * its ring's breathing held while the card is over it. Its seats are read
 * whenever its camera is at rest on the whole semester, wherever the
 * reader is: Map's camera waits for that once before it first moves
 * (StageGraph), so a page loaded below the stage has them before the reader
 * comes back up. What the card does while they are not known, or the graph
 * is not at rest on them, is handOffCard's: never two pictures at once.
 *
 * Before the zone the stage is not drawn and takes no pointer; in it, only
 * the card takes the pointer (its clip is its hit area), so the uncovered
 * rail is live: a step clicked mid-move scrolls there smoothly. Keyboard
 * focus entering the stage early (Tab from the act) jumps to the zone's
 * end, where the stage is whole; the act's skip link lands there too.
 *
 * Under reduced motion and on a window that does not pin there is no zone
 * and this writes nothing: the stacked page only fades in once the act's
 * title card has gone (useStackedFade).
 */
import { useLayoutEffect, type RefObject } from 'react';
import { boxOf, type Rect, type Seats } from '@/lib/landing/engine/constellation/handOff';
import type { Constellation as Scene } from '@/lib/landing/engine/constellation/scene';
import type { ActPort } from '../../kit/constellationParts';
import { cardClock } from './handOffCard';
import { holdGraphMotion, laneOf, measureReveal, onKeyboardFocus, pinnedDy, styleWriter, writeReveal, type Reveal } from './handOffDom';
import { clipAt, fitAt, footed, gone, handOffAt, insetOf, landingBox, mapRect, mixFit, railGates, seatMapAt, smooth, type HandOffBeat } from './handOffTimeline';
import { readSeats } from './readSeats';
import { useStackedFade } from './useStackedFade';

export interface HandOffParts {
  /** The act's parts (Body: the kit's Constellation `port`). */
  act: RefObject<ActPort | null>;
  /** The stage's track: its top is where the zone starts. */
  track: RefObject<HTMLElement | null>;
  /** The stage's pinned screen and its frame. */
  screen: RefObject<HTMLElement | null>;
  frame: RefObject<HTMLElement | null>;
}

/** Seats arriving while the card shows the stand-in fit blend in over this. */
const ARRIVE_MS = 220;

/** The frame hand-off's writer (see above). */
function useFrameHandOff(sectionRef: RefObject<HTMLElement | null>, parts: HandOffParts | undefined) {
  useLayoutEffect(() => {
    const section = sectionRef.current, track = parts?.track.current, screen = parts?.screen.current, frame = parts?.frame.current;
    if (!parts || !section || !track || !screen || !frame) return;
    const set = styleWriter();
    let raf = 0;
    let zoneStart = 0, zoneLen = 1;
    let view = { width: 1, height: 1 };
    // The frame, the card on it, and the card's foot once landed (the key's top).
    let box: Rect = { left: 0, top: 0, width: 1, height: 1 };
    let onFrame = box, land = box;
    let radius = 0;
    let reveal: Reveal = { blocks: [], lefts: [], gates: [], scope: null, foot: null };
    // What the real graph draws (read whenever it comes to rest on the
    // semester, wherever the reader is), the scene those seats were given
    // to, and the scene last drawn without them (on the stand-in fit).
    let stale = true;
    let seats: Seats | null = null;
    let gave: { scene: Scene; seats: Seats } | null = null;
    let unseated: Scene | null = null;
    let seatBox: Rect | null = null, spread: number | null = null;
    let arrive: { at: number; act: Rect | null } | null = null;
    const card = cardClock();
    let shown = 1;
    // Back in the zone from below, the graph not yet at rest.
    let reentered = false;
    let handing: 'before' | 'in' | 'after' = 'before';
    // The graph's camera on (or heading home to) the whole semester: its
    // key is the semester's, so it may show (never MA 242's under the card).
    let home = false;

    const measure = () => {
      const top = screen.getBoundingClientRect().top;
      zoneStart = track.getBoundingClientRect().top + window.scrollY;
      zoneLen = Math.max(1, section.getBoundingClientRect().top + window.scrollY - zoneStart);
      const port = parts.act.current;
      view = { width: port?.screen.clientWidth || window.innerWidth, height: port?.screen.clientHeight || window.innerHeight };
      const fr = frame.getBoundingClientRect();
      box = { left: fr.left, top: fr.top - top, width: fr.width, height: fr.height };
      radius = Math.max(0, (parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0) - 1);
      reveal = measureReveal(screen, frame, top);
      onFrame = landingBox(box);
      land = landingBox(box, reveal.foot?.top);
      reveal.gates = railGates(reveal.lefts, onFrame.left);
      stale = true;
      spread = null;
      queue();
    };

    /** Reads what the graph draws, once it is at rest on the semester and
     *  has changed (reads, before any write); says whether it is at rest. */
    const readLane = (): boolean => {
      const { lane, settled } = laneOf(frame);
      home = lane?.dataset.course === '';
      if (!settled || !lane) return false;
      if (stale) {
        holdGraphMotion(frame, lane, true);
        const next = readSeats(lane, pinnedDy(screen, frame, lane));
        stale = false;
        if (next) seats = next;
      }
      return true;
    };

    /** Gives the scene the seats it has not had; if it was showing the
     *  stand-in fit, the picture blends from it onto them. */
    const give = (scene: Scene | null, h: number, now: number) => {
      if (!scene || !seats || (gave?.scene === scene && gave.seats === seats)) return;
      const from = unseated === scene ? scene.restBox() : null;
      scene.setSeats(seats);
      gave = { scene, seats };
      unseated = null;
      seatBox = boxOf([...seats.nodes.values()]);
      spread = null;
      if (from && shown > 0 && h > 0 && h < 1 && handOffAt(h).e < 0.98) arrive = { at: now, act: from };
    };

    const resetAct = (port: ActPort | null, hide: boolean) => {
      set(port?.section, 'zIndex', '');
      set(port?.section, 'pointerEvents', '');
      set(port?.screen, 'pointerEvents', '');
      set(port?.screen, 'clipPath', '');
      set(port?.screen, 'backgroundColor', '');
      // Gone: not drawn (opacity, not visibility, which a part may override).
      set(port?.screen, 'opacity', hide ? '0' : '');
      set(port?.ticks, 'opacity', '');
      set(port?.foot, 'opacity', '');
    };

    /** The scene in the card at this moment of the move. */
    const drawScene = (scene: Scene, b: HandOffBeat, over: Rect, clip: Rect, now: number) => {
      const seated = gave?.scene === scene;
      unseated = seated ? null : scene;
      const blend = arrive ? smooth(0, ARRIVE_MS, now - arrive.at) : 1;
      // The real graph's picture at the card's size, now; the act's map
      // fitted onto it as the courses are carried there.
      const seatMap = seatMapAt(over, onFrame);
      const onto = seated && seatBox ? mapRect(seatBox, seatMap) : null;
      if (seated) spread ??= scene.restSpread();
      let fit = fitAt(scene.restBox(), onto, onFrame, b.group, seated && spread ? spread * seatMap.scale : null);
      if (arrive && blend < 1) fit = mixFit(fitAt(arrive.act, null, onFrame, b.group), fit, blend);
      else arrive = null;
      const { ambient, fillers, names, lead, face, lines } = b;
      scene.handOff({ ambient, clip, fit, seatMap, group: b.group * blend, flat: b.flat * blend, fillers, names, lead, face, lines, drawn: shown > 0 });
    };

    /** Inside the zone: the card at `h`, the scene in it, the rail round it. */
    const writeIn = (h: number, port: ActPort, ready: boolean, now: number) => {
      const b = handOffAt(h);
      // The card over the whole frame, then its foot rising to the key's top.
      const over = clipAt(view, onFrame, b.e, b.left, 1);
      const clip = footed(over, land.top + land.height, b.foot);
      const scene = port.scene;
      shown = card.at({ act: b.act, h, seats: Boolean(scene && gave?.scene === scene), ready, whole: reentered, now });
      // Over the stage; only the card takes the pointer (its clip is its
      // hit area): round it, the stage's rail is live.
      set(port.section, 'zIndex', '2');
      set(port.section, 'pointerEvents', 'none');
      set(port.screen, 'pointerEvents', shown > 0 ? 'auto' : 'none');
      set(port.screen, 'clipPath', b.e > 0 || b.left > 0 ? insetOf(clip, view, radius * b.e) : '');
      set(port.screen, 'backgroundColor', `color-mix(in oklab, var(--bg-panel) ${(b.paper * 100).toFixed(1)}%, var(--ld-page))`);
      set(port.screen, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
      set(port.ticks, 'opacity', b.parts.toFixed(3));
      set(port.foot, 'opacity', b.parts.toFixed(3));
      writeReveal(set, reveal, { h, e: b.e, clip, key: home });
      if (scene) drawScene(scene, b, over, clip, now);
    };

    const write = (h: number, port: ActPort | null, ready: boolean, now: number) => {
      const state = h <= 0 ? 'before' : h >= 1 ? 'after' : 'in';
      // Before the zone the stage, rising under the act, is not drawn and
      // takes no pointer (opacity, as its views set visibility).
      set(section, 'opacity', state === 'before' ? '0' : '');
      set(section, 'pointerEvents', state === 'before' ? 'none' : '');
      // Held for the first time (a new graph): read it there.
      if (holdGraphMotion(frame, laneOf(frame).lane, state !== 'after')) {
        stale = true;
        queue();
      }
      // Back into the zone from below: the card is whole until the
      // graph is at rest on the semester again (handOffCard).
      if (state === 'in' && handing === 'after' && !ready) reentered = true;
      if (state !== 'in' || ready) reentered = false;
      if (state === 'in' && port) writeIn(h, port, ready, now);
      else {
        resetAct(port, state === 'after');
        writeReveal(set, reveal, null);
        shown = state === 'after' ? 0 : 1;
        card.reset(shown);
        arrive = null;
      }
      if (state !== 'in' && state !== handing) port?.scene?.handOff(state === 'after' ? gone(land) : null);
      handing = state;
    };

    const tick = () => {
      raf = 0;
      const now = performance.now();
      const h = (window.scrollY - zoneStart) / zoneLen;
      const port = parts.act.current;
      const ready = readLane() && Boolean(seats);
      give(port?.scene ?? null, h, now);
      write(h, port, ready, now);
      // Still blending in seats, or the card on its own clock: next frame too.
      if (h > 0 && h < 1 && (arrive || card.busy())) queue();
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(tick);
    }

    // A keyboard reaching the stage before it is shown: to where it is
    // whole (the zone's end), not to a control under the act.
    const offFocus = onKeyboardFocus(section, () => {
      const end = zoneStart + zoneLen;
      if (window.scrollY < end - 1) window.scrollTo({ top: end, behavior: 'instant' });
    });
    // The graph coming to rest, or moving again: measure (its key is there
    // once it is drawn) and read its seats anew.
    const mo = new MutationObserver(measure);
    mo.observe(frame, { subtree: true, attributes: true, attributeFilter: ['data-settled', 'data-course'] });
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    ro.observe(document.documentElement);
    window.addEventListener('scroll', queue, { passive: true });
    measure();
    tick();
    return () => {
      ro.disconnect();
      mo.disconnect();
      offFocus();
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
      const port = parts.act.current;
      section.style.opacity = '';
      section.style.pointerEvents = '';
      resetAct(port, false);
      writeReveal(set, reveal, null);
      holdGraphMotion(frame, laneOf(frame).lane, false);
      if (handing !== 'before') port?.scene?.handOff(null);
    };
  }, [sectionRef, parts]);
}

/** With `parts` (the pinned stage): the frame hand-off. Without (the
 *  stacked page): the stage fades in once the act's title card has gone. */
export function useHandOff(sectionRef: RefObject<HTMLElement | null>, parts?: HandOffParts, actId = 'constellation') {
  useFrameHandOff(sectionRef, parts);
  useStackedFade(sectionRef, !parts, actId);
}
