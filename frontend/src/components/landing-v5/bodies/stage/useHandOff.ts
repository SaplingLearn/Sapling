'use client';

/**
 * The act's hand-off to the pinned stage (Body: the kit's Constellation with
 * `handoff="frame"`, PinnedLoop under it). The act's own page becomes the
 * stage's frame: one card, the act's screen clipped, shrinks from the window
 * onto the frame with the act's map inside it, the map fitted as it goes and
 * its named points sliding onto the places the frame's real graph draws
 * them, so the real graph takes over with nothing to see change.
 *
 * Both are pinned the whole time (the act's pin holds FRAME_ZONE more
 * screens, the stage's track starts that much before its own top), so
 * nothing moves natively while the picture travels: the frame is measured
 * once, and each frame reads only scrollY. One writer, reads first, then
 * per-element opacity, clip and transform (no CSS variables on a section).
 *
 * TIMELINE. `h` is the zone's progress, 0..1 over one screen of pinned
 * scroll (900 px on a 1440 x 900 window; handOffTimeline has the numbers):
 *
 *   h           scroll*   what moves                          easing
 *   ≤ 0                   the act: its finished map, the title card gone
 *                         (CARD_GONE); the stage under it is not drawn
 *   0    → 0.10   0–90    the act's ticks and captions' foot fade      smoothstep
 *   0    → 0.14   0–126   the scene's own motion stops (turn, lean,    smoothstep
 *                         bob, drag), so the picture is one still image
 *   0.02 → 0.56  18–504   THE MOVE (lead): the card's clip goes from   in-out cubic
 *                         the window to the frame, its corners round
 *                         to the frame's; the map inside is fitted as
 *                         one image from its own box to its seats' box
 *                         (the same eased value, so the map never
 *                         leaves the card); the card's paper turns
 *                         from the page's to the frame's (e .2→.9)
 *   0.04 → 0.34  36–306   the unnamed filler points and their lines    smoothstep
 *                         fade; the names the real graph does not
 *                         draw fade (→ 0.26)
 *   0.12 → 0.56 108–504   the named points slide onto their seats,     in-out cubic
 *                         their rings going, their discs taking the
 *                         real nodes' size; MA 242, CS 112, STAT 101
 *                         and Eigenvalues' names onto the real names
 *   0.56 → 0.62 504–558   landed: still
 *   0.62 → 0.78 558–702   the card fades out over the real graph,      smoothstep
 *                         already drawn under it: the same picture
 *   0.78 → 1    702–900   hold, then Map's first 0.1 screen (MAP_ZOOM_AT): one more
 *                         held breath before the camera eases onto MA 242 (timed)
 *
 *   * px of scroll at 900 px.
 *
 * Support is carried by the lead, not timed: the stage (its moss ground,
 * the rail, the frame and its graph, the scope line) is drawn whole under
 * the card from h > 0, and the card's edges uncover it as they pass. The
 * card always contains the frame, so the frame is never seen outside it,
 * and the rail is either covered by the card or shown: the left column is
 * never empty. The real graph is mounted and settled before the zone
 * (PinnedLoop), and its seats are read on the way in.
 *
 * Before the zone the stage (rising under the act) is not drawn and takes
 * no pointer; in it, only the card takes the pointer (its clip is its hit
 * area), so the uncovered rail is live. Focus entering the stage before its
 * zone has ended (Tab from the act) scrolls to the zone's end, where the
 * stage is whole; the act's skip link lands there too (the section's top).
 *
 * Reversible: every value is a function of `h`; the only one-way things
 * are the graph's mount and the seats' read. Under reduced motion and on a
 * window that does not pin there is no zone and this writes nothing: the
 * stacked page (StackedLoop) only fades in once the act's title card has
 * gone (`useHandOff` without parts, as before).
 */
import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { boxOf, type Rect, type Seat } from '@/lib/landing/engine/constellation/handOff';
import type { ActPort } from '../../kit/constellationParts';
import { clamp01 } from '../../kit/constellationBeats';
import { CARD_GONE, clipAt, fitAt, handOffAt, insetOf, stackedShownAt } from './handOffTimeline';

export interface HandOffParts {
  /** The act's parts (Body: the kit's Constellation `port`). */
  act: RefObject<ActPort | null>;
  /** The stage's track: its top is where the zone starts. */
  track: RefObject<HTMLElement | null>;
  /** The stage's pinned screen and its frame. */
  screen: RefObject<HTMLElement | null>;
  frame: RefObject<HTMLElement | null>;
}

/** An SVG text box's height over its font size (the faces' ascent and
 *  descent), for the real names' size. */
const BOX_TO_FONT = 1.22;

/** Where the frame's real graph draws its semester (pinned window px: `dy`
 *  is how far the stage's screen is from its pinned place). */
function readSeats(lane: Element, dy: number): Map<string, Seat> | null {
  const seats = new Map<string, Seat>();
  for (const g of lane.querySelectorAll<SVGGElement>('[data-testid="graph-node"][data-node-id]')) {
    const mark = g.querySelector('[data-testid="graph-node-circle"]')?.getBoundingClientRect();
    if (!mark?.width) continue;
    const seat: Seat = { x: mark.left + mark.width / 2, y: mark.top + mark.height / 2 - dy, r: (mark.width + mark.height) / 4 };
    const text = g.querySelector('text');
    if (text && Number(getComputedStyle(text).opacity) > 0.5) {
      const t = text.getBoundingClientRect();
      seat.label = { x: t.left + t.width / 2, y: t.top + t.height / 2 - dy, size: t.height / BOX_TO_FONT, color: getComputedStyle(text).fill };
    }
    seats.set(g.dataset.nodeId ?? '', seat);
  }
  return seats.size ? seats : null;
}

/** Inline styles written only when they change. */
function styleWriter() {
  const last = new Map<HTMLElement, Record<string, string>>();
  return (el: HTMLElement | null | undefined, prop: 'opacity' | 'zIndex' | 'pointerEvents' | 'clipPath' | 'backgroundColor', value: string) => {
    if (!el) return;
    const was = last.get(el) ?? {};
    if (was[prop] === value) return;
    el.style[prop] = value;
    last.set(el, { ...was, [prop]: value });
  };
}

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
    let seated: { act: Rect | null; seats: Rect | null } | null = null;
    let handing: 'before' | 'in' | 'after' = 'before';

    const measure = () => {
      const port = parts.act.current;
      zoneStart = track.getBoundingClientRect().top + window.scrollY;
      zoneLen = Math.max(1, section.getBoundingClientRect().top + window.scrollY - zoneStart);
      view = { width: port?.screen.clientWidth || window.innerWidth, height: port?.screen.clientHeight || window.innerHeight };
      const fr = frame.getBoundingClientRect();
      box = { left: fr.left, top: fr.top - screen.getBoundingClientRect().top, width: fr.width, height: fr.height };
      radius = parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0;
      seated = null;
      queue();
    };

    /** The seats, read on the way in (reads, before any write). */
    const seat = (port: ActPort) => {
      const lane = frame.querySelector('[data-landing-graph-lane][data-view="semester"]');
      const seats = lane && (lane as HTMLElement).dataset.course === '' ? readSeats(lane, screen.getBoundingClientRect().top) : null;
      if (!seats || !port.scene) return;
      port.scene.setSeats(seats);
      seated = { act: port.scene.restBox(), seats: boxOf([...seats.values()]) };
    };

    /** The scene's last picture, not drawn: the frame's graph has it. */
    const gone = () => ({ ambient: 0, clip: box, fit: { scale: 1, x: 0, y: 0 }, flat: 1, fillers: 0, names: 0, drawn: false });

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

    /** Inside the zone: the card at `h`, and the scene in it. */
    const writeIn = (h: number, port: ActPort) => {
      const b = handOffAt(h);
      const clip = clipAt(view, box, b.e);
      // Over the stage; only the card takes the pointer (its clip is its
      // hit area): round it, the stage's rail is live.
      set(port.section, 'zIndex', '2');
      set(port.section, 'pointerEvents', 'none');
      set(port.screen, 'pointerEvents', 'auto');
      set(port.screen, 'clipPath', insetOf(clip, view, radius * b.e));
      set(port.screen, 'backgroundColor', `color-mix(in oklab, var(--bg-panel) ${(b.paper * 100).toFixed(1)}%, var(--ld-page))`);
      set(port.screen, 'opacity', b.act >= 1 ? '' : b.act.toFixed(3));
      set(port.ticks, 'opacity', b.parts.toFixed(3));
      set(port.foot, 'opacity', b.parts.toFixed(3));
      const scene = port.scene;
      if (!scene) return;
      const fit = fitAt(seated?.act ?? scene.restBox(), seated?.seats ?? null, box, b.e);
      scene.handOff({ ambient: b.ambient, clip, fit, flat: seated ? b.flat : 0, fillers: b.fillers, names: b.names, drawn: b.act > 0 });
    };

    const write = (h: number, port: ActPort | null) => {
      const state = h <= 0 ? 'before' : h >= 1 ? 'after' : 'in';
      // Before the zone the stage, rising under the act, is not drawn and
      // takes no pointer (opacity, as its views set visibility; focus that
      // enters it brings it in whole, below).
      set(section, 'opacity', state === 'before' ? '0' : '');
      set(section, 'pointerEvents', state === 'before' ? 'none' : '');
      if (state === 'in' && port) writeIn(h, port);
      else resetAct(port, state === 'after');
      if (state !== 'in' && state !== handing) port?.scene?.handOff(state === 'after' ? gone() : null);
      handing = state;
    };

    const tick = () => {
      raf = 0;
      const h = (window.scrollY - zoneStart) / zoneLen;
      const port = parts.act.current;
      if (h <= 0) seated = null;
      else if (!seated && h < 1 && port) seat(port);
      write(h, port);
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(tick);
    }

    // A keyboard reaching the stage before it is shown: to where it is
    // whole (the zone's end), not to a control under the act.
    const onFocus = () => {
      const end = zoneStart + zoneLen;
      if (window.scrollY < end - 1) window.scrollTo({ top: end, behavior: 'instant' });
    };
    section.addEventListener('focusin', onFocus);

    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    ro.observe(document.documentElement);
    window.addEventListener('scroll', queue, { passive: true });
    measure();
    tick();
    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', queue);
      cancelAnimationFrame(raf);
      const port = parts.act.current;
      section.style.opacity = '';
      section.style.pointerEvents = '';
      section.removeEventListener('focusin', onFocus);
      resetAct(port, false);
      if (handing !== 'before') port?.scene?.handOff(null);
    };
  }, [sectionRef, parts]);
}

/** The stacked stage (no frame): it fades in once the act's title card has
 *  gone, over the first stretch of its rise. */
function useStackedFade(sectionRef: RefObject<HTMLElement | null>, on: boolean, actId: string) {
  useEffect(() => {
    const section = sectionRef.current;
    const act = document.getElementById(actId);
    if (!on || !section || !act) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const measure = () => {
      raf = 0;
      if (still.matches) {
        section.style.opacity = '';
        return;
      }
      const r = act.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const past = -r.top - CARD_GONE * span;
      const p = clamp01(past / Math.max(1, section.getBoundingClientRect().top + past));
      const shown = stackedShownAt(clamp01(-r.top / span), p);
      section.style.opacity = shown >= 0.999 ? '' : shown.toFixed(3);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    still.addEventListener('change', queue);
    queue();
    return () => {
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      still.removeEventListener('change', queue);
      cancelAnimationFrame(raf);
      section.style.opacity = '';
    };
  }, [sectionRef, on, actId]);
}

/** With `parts` (the pinned stage): the frame hand-off. Without (the
 *  stacked page): the stage fades in once the act's title card has gone. */
export function useHandOff(sectionRef: RefObject<HTMLElement | null>, parts?: HandOffParts, actId = 'constellation') {
  useFrameHandOff(sectionRef, parts);
  useStackedFade(sectionRef, !parts, actId);
}
