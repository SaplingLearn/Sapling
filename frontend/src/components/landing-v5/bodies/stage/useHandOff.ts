'use client';

/**
 * The act's hand-off to the pinned stage (Body: the kit's Constellation with
 * `handoff="frame"`, PinnedLoop under it). The act's own page becomes the
 * stage's frame: one card, the act's picture clipped, closes from the window
 * onto the frame's graph while the 3D map, its turn running on and coming
 * to rest, flattens onto the real graph: every point the real graph draws
 * goes in a straight line onto its seat (read off the real graph by
 * readSeats), its size, ring, outline, name and lines onto the real ones,
 * on the same curve as the card. The real graph, drawn whole under the
 * card, then takes over in one frame with nothing to see change.
 *
 * Both are pinned the whole time (the act's pin holds FRAME_ZONE more
 * screens, the stage's track starts that much before its own top), so
 * nothing moves natively while the picture travels: the frame and the rail
 * are measured once (and on resize), and each frame reads only scrollY and
 * two attributes. One writer, reads first, then per-element styles, each
 * written only when it changes.
 *
 * TIMELINE. `s` is the zone's progress, 0..1 over one screen of pinned
 * scroll (900 px on a 1440 x 900 window), damped once and speed-capped
 * (handOffCard `follow`), so every input plays the same glide.
 * handOffTimeline has the numbers; before the zone the act's own motion
 * has settled (SETTLE_AT), so every visit starts from one pose.
 *
 *   s            what moves
 *   0    → 0.08  the act's ticks fade
 *   0    → 0.26  the names the real graph does not draw fade
 *   0.02 → 0.82  THE MOVE, one curve: the card from the window onto the
 *                whole frame (never short of it), its left edge
 *                leading, corners rounding, paper turning to the frame's;
 *                the picture's turn slowing to rest; every point onto its
 *                seat; the fillers fading, farthest first (by 0.5 of the
 *                move); the codes going round under their hubs with
 *                it, faded while the points cross; the act's caption
 *                riding inside the card, scaled with it, its sentence
 *                leaving by 0.3 of the move
 *   g-.02→ g+.10 "Now you can see the gaps." leaves, in the frame's foot
 *   g    → g+.08 the rail's heading, once the card's left edge has passed
 *                its words (g, the gate, about 0.55 at 1440 x 900)
 *   g+.10→ g+.19 the rest of the rail, as one block
 *   0.84         the card gives way to the real graph, in one frame
 *   0.85 → 0.93  the graph's key comes in
 *   0.93 → 1     hold, then Map's first MAP_ZOOM_AT
 *
 * The real graph is mounted and settled well before the zone (PinnedLoop),
 * its ring's breathing held while the card is over it. Its seats are read
 * whenever its camera is at rest on the whole semester, wherever the
 * reader is: Map's camera waits for that once before it first moves
 * (StageGraph). Until they are known the card holds the act's map, whose
 * points fade as it closes, and fades off itself (handOffCard).
 *
 * Before the zone the stage is not drawn and takes no pointer; in it, only
 * the card takes the pointer (its clip is its hit area), so the uncovered
 * rail is live. Keyboard focus entering the stage early (Tab from the act)
 * jumps to the zone's end, where the stage is whole; the act's skip link
 * lands there too.
 *
 * Under reduced motion and on a window that does not pin there is no zone
 * and this writes nothing: the stacked page only fades in once the act's
 * title card has gone (useStackedFade).
 */
import { useLayoutEffect, type RefObject } from 'react';
import type { Rect, Seats } from '@/lib/landing/engine/constellation/handOff';
import type { Constellation as Scene } from '@/lib/landing/engine/constellation/scene';
import type { ActPort } from '../../kit/constellationParts';
import { DAMPED, cardShown, follow } from './handOffCard';
import { fade, holdGraphMotion, laneOf, measureReveal, onKeyboardFocus, pinnedDy, styleWriter, writeReveal, type Reveal } from './handOffDom';
import { LINE_OUT, clipAt, gateAt, gone, handOffAt, insetOf, landingBox, smooth, wordsAt, type HandOffBeat } from './handOffTimeline';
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

/** The card's paper, `k` of the way from the page's to the frame's. */
const paperOf = (k: number) => `color-mix(in oklab, var(--bg-panel) ${(k * 100).toFixed(1)}%, var(--ld-page))`;

/** The frame hand-off's writer (see above). */
function useFrameHandOff(sectionRef: RefObject<HTMLElement | null>, parts: HandOffParts | undefined) {
  useLayoutEffect(() => {
    const section = sectionRef.current, track = parts?.track.current, screen = parts?.screen.current, frame = parts?.frame.current;
    if (!parts || !section || !track || !screen || !frame) return;
    const set = styleWriter();
    let raf = 0;
    let zoneStart = 0, zoneLen = 1;
    let view = { width: 1, height: 1 };
    // The card on the frame, its corners, and the gate the card's left
    // edge sets for the words.
    let land: Rect = { left: 0, top: 0, width: 1, height: 1 };
    let radius = 0, gate = 1, labelGate = 1;
    let reveal: Reveal = { label: [], heading: [], rest: [], right: 0, labelRight: 0, foot: null };
    let ground: HTMLElement | null = null;
    // The act's title card's sentence (it leaves first: too small to read
    // once the caption rides into the frame).
    let line: HTMLElement | null = null;
    // What the real graph draws (read whenever it comes to rest on the
    // semester, wherever the reader is), and the scene they were given to.
    let stale = true;
    let seats: Seats | null = null;
    let gave: { scene: Scene; seats: Seats } | null = null;
    // The zone's clock: where the move is, and whether it is still gliding.
    let shown = 0, last = 0, gliding = false, started = false, snap = false;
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
      ground = port?.screen.querySelector<HTMLElement>('[data-act-ground]') ?? null;
      line = port?.foot?.querySelector<HTMLElement>('[data-title-line]') ?? null;
      const fr = frame.getBoundingClientRect();
      radius = Math.max(0, (parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0) - 1);
      reveal = measureReveal(screen, frame);
      land = landingBox({ left: fr.left, top: fr.top - top, width: fr.width, height: fr.height });
      gate = gateAt(reveal.right, land.left);
      labelGate = reveal.label.length ? gateAt(reveal.labelRight, land.left) : gate;
      stale = true;
      queue();
    };

    /** Reads what the graph draws, once it is at rest on the semester and
     *  has changed (reads, before any write). */
    const readLane = () => {
      const { lane, settled } = laneOf(frame);
      home = lane?.dataset.course === '';
      if (!settled || !lane || !stale) return;
      holdGraphMotion(frame, lane, true);
      const next = readSeats(lane, pinnedDy(screen, frame, lane));
      stale = false;
      if (next) seats = next;
    };

    /** Gives the scene the seats it has not had. */
    const give = (scene: Scene | null) => {
      if (!scene || !seats || (gave?.scene === scene && gave.seats === seats)) return;
      scene.setSeats(seats);
      gave = { scene, seats };
    };

    const resetAct = (port: ActPort | null, hide: boolean) => {
      set(port?.section, 'zIndex', '');
      set(port?.section, 'pointerEvents', '');
      set(port?.screen, 'pointerEvents', '');
      set(port?.screen, 'clipPath', '');
      set(port?.screen, 'backgroundColor', '');
      set(port?.screen, 'translate', '');
      // Gone: not drawn (opacity, not visibility, which a part may override).
      set(port?.screen, 'opacity', hide ? '0' : '');
      set(ground, 'backgroundColor', '');
      fade(set, ground, 1);
      fade(set, port?.ticks, 1);
      fade(set, port?.foot, 1, -6);
      set(port?.foot, 'scale', '');
      set(port?.foot, 'transformOrigin', '');
      fade(set, line, 1);
    };

    /** The act's caption ("Now you can see the gaps.") inside the card at every
     *  moment: the act's screen, caption and all, scaled into the card as
     *  it closes (about the window's foot, onto the card's foot), so no
     *  card edge ever crosses a word; it leaves at the gate, in the frame's
     *  foot, where nothing is drawn until the card has given way. */
    const rideCaption = (foot: HTMLElement | null, clip: Rect, shown: number, b: HandOffBeat) => {
      const k = clip.width / view.width;
      const dx = clip.left + clip.width / 2 - view.width / 2;
      const dy = clip.top + clip.height - view.height - (1 - shown) * 6;
      set(foot, 'transformOrigin', '50% 100%');
      set(foot, 'scale', k >= 0.9999 ? '' : k.toFixed(4));
      set(foot, 'translate', `${dx.toFixed(1)}px ${dy.toFixed(1)}px`);
      set(foot, 'opacity', shown >= 1 ? '' : shown.toFixed(3));
      fade(set, line, 1 - smooth(LINE_OUT[0], LINE_OUT[1], b.e));
    };

    /** Inside the zone: the card at `s` (the scroll at `h`), the scene in
     *  it, the words round it. */
    const writeIn = (s: number, h: number, port: ActPort) => {
      const b = handOffAt(s);
      const clip = clipAt(view, land, b.e);
      const scene = port.scene;
      const card = cardShown(s, Boolean(scene && gave?.scene === scene));
      const paper = paperOf(b.paper);
      ground ??= port.screen.querySelector<HTMLElement>('[data-act-ground]');
      // Over the stage; only the card takes the pointer (its clip is its
      // hit area): round it, the stage's rail is live.
      set(port.section, 'zIndex', '2');
      set(port.section, 'pointerEvents', 'none');
      set(port.screen, 'pointerEvents', card > 0 ? 'auto' : 'none');
      set(port.screen, 'clipPath', b.e > 0 ? insetOf(clip, view, radius * b.e) : '');
      set(port.screen, 'backgroundColor', paper);
      set(port.screen, 'opacity', card >= 1 ? '' : card.toFixed(3));
      // Past the zone's end, still gliding onto the frame: the act's pin
      // has let go, so the card is held where the pin had it.
      set(port.screen, 'translate', h > 1 ? `0 ${((h - 1) * zoneLen).toFixed(1)}px` : '');
      set(ground, 'backgroundColor', paper);
      fade(set, ground, b.ground);
      fade(set, port.ticks, b.parts);
      const words = wordsAt(s, gate, labelGate);
      rideCaption(port.foot, clip, words.caption, b);
      writeReveal(set, reveal, { label: words.label, heading: words.heading, rail: words.rail, chrome: b.chrome, key: home });
      scene?.handOff({ clip, turn: b.turn, flat: b.e, fillers: b.fillers, names: b.names, lines: b.lines, drawn: card > 0 });
    };

    const write = (s: number, h: number, port: ActPort | null) => {
      const state = s <= 0 ? 'before' : s >= 1 ? 'after' : 'in';
      // Before the zone the stage, rising under the act, is not drawn and
      // takes no pointer (opacity, as its views set visibility).
      set(section, 'opacity', state === 'before' ? '0' : '');
      set(section, 'pointerEvents', state === 'before' ? 'none' : '');
      // Held for the first time (a new graph): read it there.
      if (holdGraphMotion(frame, laneOf(frame).lane, state !== 'after')) {
        stale = true;
        queue();
      }
      if (state === 'in' && port) writeIn(s, h, port);
      else {
        resetAct(port, state === 'after');
        writeReveal(set, reveal, null);
      }
      if (state !== 'in' && state !== handing) port?.scene?.handOff(state === 'after' ? gone(land) : null);
      handing = state;
    };

    const tick = () => {
      raf = 0;
      const now = performance.now();
      const h = (window.scrollY - zoneStart) / zoneLen;
      // The clock: from the scroll at once on the first frame (and after a
      // keyboard jump); else a frame on from where it was.
      const dt = !started || snap ? 0 : gliding ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      shown = follow(shown, h, dt);
      started = true;
      snap = false;
      last = now;
      gliding = shown !== Math.min(1, Math.max(0, h)) && h > DAMPED[0] && h < DAMPED[1];
      const port = parts.act.current;
      readLane();
      give(port?.scene ?? null);
      write(shown, h, port);
      if (gliding) queue();
    };
    function queue() {
      if (!raf) raf = requestAnimationFrame(tick);
    }

    // A keyboard reaching the stage before it is shown: to where it is
    // whole (the zone's end), not to a control under the act.
    const offFocus = onKeyboardFocus(section, () => {
      const end = zoneStart + zoneLen;
      if (window.scrollY >= end - 1) return;
      window.scrollTo({ top: end, behavior: 'instant' });
      snap = true;
      queue();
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
