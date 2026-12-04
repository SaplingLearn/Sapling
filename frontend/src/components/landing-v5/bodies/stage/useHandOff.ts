'use client';

/**
 * The act's hand-off to the pinned stage (Body: the kit's Constellation with
 * `handoff="frame"`, PinnedLoop under it). The act's own page becomes the
 * stage's frame: one card, the act's screen clipped, shrinks from the window
 * onto the frame with the act's map inside it; the map is fitted as one
 * image, each course is carried as one piece to where the frame's real
 * graph draws it, and its named points, their names, rings and lines slide
 * onto what the real graph draws for them (readSeats), so the real graph,
 * drawn whole under the card, takes over with nothing to see change.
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
 *   h            scroll*   what moves
 *   ≤ 0                    the act: its finished map, the title card gone
 *   0    → 0.10    0–90    the act's ticks and captions' foot fade
 *   0    → 0.12    0–108   the scene's own motion stops (turn, lean, bob)
 *   0.02 → 0.58   18–522   THE MOVE (lead): the card's clip from the window
 *                          to the frame (1 px inside its border), corners
 *                          rounding to the frame's, the map fitted with it;
 *                          the card's paper turns to the frame's
 *   0.04 → 0.32   36–288   the filler points and their lines fade; the
 *                          names the real graph does not draw, by 0.2
 *   0.06 → 0.44   54–396   each course carried, as one piece, onto its place
 *   0.10 → 0.18            the concept names leave (back on their seats,
 *                          0.48 → 0.58), so no name crosses another
 *   0.20 → 0.58  180–522   the named points onto their seats: the real
 *                          sizes, rings, lines (width, colour, dashes);
 *                          the names onto the real names, in the real face
 *                          (0.22 → 0.42), size and colour
 *   0.58 → 0.64            landed: still
 *   0.64 → 0.80  576–720   the card fades off the real graph: the same picture
 *   0.80 → 1     720–900   hold, then Map's first MAP_ZOOM_AT: one more held
 *                          breath before the camera eases onto MA 242
 *
 *   * px of scroll at 900 px.
 *
 * The rail is uncovered by the card's left edge, each block (the label,
 * the heading, the chip, each step's name, each step's line) coming in,
 * rising 8 px, only once the edge has passed its last letter, so no word is
 * ever cut; the scope line under the frame comes in as the card lands.
 *
 * The real graph is mounted and settled well before the zone (PinnedLoop),
 * its ring's breathing held while the card is over it. Its seats are read
 * once its camera is at rest on the semester (StageGraph `data-settled`),
 * and again whenever that changes; seats that arrive while the reader is in
 * the zone are blended in over 220 ms, never snapped. While the graph is
 * not at rest (a reader coming back from a later step faster than its
 * views settle) the card does not fade further, and once it is, the card
 * eases back to where the scroll has it.
 *
 * Before the zone the stage is not drawn and takes no pointer; in it, only
 * the card takes the pointer (its clip is its hit area), so the uncovered
 * rail is live: a step clicked mid-move scrolls there smoothly, through the
 * rest of the hand-off. Keyboard focus entering the stage early (Tab from
 * the act) jumps to the zone's end, where the stage is whole; the act's
 * skip link lands there too.
 *
 * Under reduced motion and on a window that does not pin there is no zone
 * and this writes nothing: the stacked page only fades in once the act's
 * title card has gone (useStackedFade).
 */
import { useLayoutEffect, type RefObject } from 'react';
import { boxOf, lerp, type Fit, type Rect, type SceneHandOff, type Seats } from '@/lib/landing/engine/constellation/handOff';
import type { ActPort } from '../../kit/constellationParts';
import { holdGraphMotion, laneOf, measureReveal, onKeyboardFocus, styleWriter, writeReveal, type Reveal } from './handOffDom';
import { clipAt, fitAt, handOffAt, insetOf, landingBox, smooth } from './handOffTimeline';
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

/** Seats arriving mid-zone blend in over this; a held card eases back over that. */
const ARRIVE_MS = 220;
const RELEASE_MS = 250;

const mixFit = (a: Fit, b: Fit, t: number): Fit => ({ scale: lerp(a.scale, b.scale, t), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

/** The scene's last picture, not drawn: the frame's graph has it. */
const gone = (clip: Rect): SceneHandOff => ({
  ambient: 0, clip, fit: { scale: 1, x: 0, y: 0 }, group: 1, flat: 1, fillers: 0, names: 0, lead: 1, face: 1, lines: 1, drawn: false,
});

/** The frame hand-off's writer (see above). */
function useFrameHandOff(sectionRef: RefObject<HTMLElement | null>, parts: HandOffParts | undefined) {
  useLayoutEffect(() => {
    const section = sectionRef.current, track = parts?.track.current, screen = parts?.screen.current, frame = parts?.frame.current;
    if (!parts || !section || !track || !screen || !frame) return;
    const set = styleWriter();
    let raf = 0;
    let zoneStart = 0, zoneLen = 1;
    let view = { width: 1, height: 1 };
    let box: Rect = { left: 0, top: 0, width: 1, height: 1 };
    let radius = 0;
    let reveal: Reveal = { blocks: [], scope: null };
    // What the card lands on, and whether it must be read again.
    let stale = true;
    let seats: Seats | null = null;
    let actBox: Rect | null = null, seatBox: Rect | null = null, spread: number | null = null;
    let arrive: { at: number; act: Rect | null } | null = null;
    // The card held while the graph is not at rest, and since when it is again.
    let held: number | null = null, readyAt: number | null = null;
    let handing: 'before' | 'in' | 'after' = 'before';

    const measure = () => {
      const port = parts.act.current;
      const top = screen.getBoundingClientRect().top;
      zoneStart = track.getBoundingClientRect().top + window.scrollY;
      zoneLen = Math.max(1, section.getBoundingClientRect().top + window.scrollY - zoneStart);
      view = { width: port?.screen.clientWidth || window.innerWidth, height: port?.screen.clientHeight || window.innerHeight };
      const fr = frame.getBoundingClientRect();
      box = { left: fr.left, top: fr.top - top, width: fr.width, height: fr.height };
      radius = Math.max(0, (parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0) - 1);
      reveal = measureReveal(screen, top);
      stale = true;
      actBox = null;
      queue();
    };

    /** Reads what the graph draws when it is at rest and has changed (reads,
     *  before any write); says whether the card may fade off it. */
    const seat = (port: ActPort, h: number, now: number): boolean => {
      const { lane, settled } = laneOf(frame);
      if (!settled || !lane || !port.scene) return false;
      if (stale) {
        holdGraphMotion(lane, true);
        const next = readSeats(lane, screen.getBoundingClientRect().top);
        stale = false;
        if (next) {
          const before = seats ? null : actBox ?? port.scene.restBox();
          port.scene.setSeats(next);
          if (before && h > 0 && h < 1) arrive = { at: now, act: before };
          seats = next;
          actBox = port.scene.restBox();
          seatBox = boxOf([...next.nodes.values()]);
          spread = port.scene.restSpread();
        }
      }
      return Boolean(seats);
    };

    /** The card's opacity: the scroll's, but never fading further while the
     *  graph is not at rest, and easing back to the scroll's once it is. */
    const cardAt = (act: number, ready: boolean, now: number) => {
      if (!ready) {
        held = Math.max(act, held ?? act);
        readyAt = null;
        return held;
      }
      if (held === null) return act;
      readyAt ??= now;
      const k = smooth(0, RELEASE_MS, now - readyAt);
      const card = Math.max(act, held * (1 - k));
      if (k >= 1) held = null;
      return card;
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

    /** Inside the zone: the card at `h`, the scene in it, the rail round it. */
    const writeIn = (h: number, port: ActPort, ready: boolean, now: number) => {
      const b = handOffAt(h);
      const land = landingBox(box);
      const clip = clipAt(view, land, b.e);
      const card = cardAt(b.act, ready, now);
      // Over the stage; only the card takes the pointer (its clip is its
      // hit area): round it, the stage's rail is live.
      set(port.section, 'zIndex', '2');
      set(port.section, 'pointerEvents', 'none');
      set(port.screen, 'pointerEvents', 'auto');
      set(port.screen, 'clipPath', insetOf(clip, view, radius * b.e));
      set(port.screen, 'backgroundColor', `color-mix(in oklab, var(--bg-panel) ${(b.paper * 100).toFixed(1)}%, var(--ld-page))`);
      set(port.screen, 'opacity', card >= 1 ? '' : card.toFixed(3));
      set(port.ticks, 'opacity', b.parts.toFixed(3));
      set(port.foot, 'opacity', b.parts.toFixed(3));
      writeReveal(set, reveal, { clip, frame: box, e: b.e });
      const scene = port.scene;
      if (!scene) return;
      const blend = arrive ? smooth(0, ARRIVE_MS, now - arrive.at) : 1;
      let fit = fitAt(actBox ?? scene.restBox(), seats ? seatBox : null, land, b.e, spread);
      if (arrive && blend < 1) fit = mixFit(fitAt(arrive.act, null, land, b.e), fit, blend);
      else arrive = null;
      const { ambient, fillers, names, lead, face, lines } = b;
      scene.handOff({ ambient, clip, fit, group: b.group * blend, flat: b.flat * blend, fillers, names, lead, face, lines, drawn: card > 0 });
    };

    const write = (h: number, port: ActPort | null, ready: boolean, now: number) => {
      const state = h <= 0 ? 'before' : h >= 1 ? 'after' : 'in';
      // Before the zone the stage, rising under the act, is not drawn and
      // takes no pointer (opacity, as its views set visibility).
      set(section, 'opacity', state === 'before' ? '0' : '');
      set(section, 'pointerEvents', state === 'before' ? 'none' : '');
      holdGraphMotion(laneOf(frame).lane, state !== 'after');
      if (state === 'in' && port) writeIn(h, port, ready, now);
      else {
        resetAct(port, state === 'after');
        writeReveal(set, reveal, null);
        held = null;
      }
      if (state !== 'in' && state !== handing) port?.scene?.handOff(state === 'after' ? gone(landingBox(box)) : null);
      handing = state;
    };

    const tick = () => {
      raf = 0;
      const now = performance.now();
      const h = (window.scrollY - zoneStart) / zoneLen;
      const port = parts.act.current;
      const ready = port ? seat(port, h, now) : false;
      write(h, port, ready, now);
      // Still blending in seats, or easing a held card back: next frame too.
      if (h > 0 && h < 1 && (arrive || held !== null)) queue();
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
    // The graph coming to rest, or moving again: read its seats anew.
    const mo = new MutationObserver(() => {
      stale = true;
      queue();
    });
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
      holdGraphMotion(laneOf(frame).lane, false);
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
