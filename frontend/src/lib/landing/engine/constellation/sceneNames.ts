/*
 * The constellation's names (scene.ts): the page's own elements, which the
 * scene only moves, fades and colours. Each stands just right of its
 * point's ring, unless there it would cover a name already standing or
 * another named point: then on its left, right-aligned, if that side is
 * clear. The followed concept (Eigenvalues) stands first, then the course
 * codes, then the other concepts in order; a concept with neither side
 * clear fades out (a code or the followed concept keeps its side). A name
 * picks its side while it is unseen; once seen it keeps it while it is
 * clear, and slides across, or fades, in a few frames; on a narrow window
 * a code and the concept beside it (STAT 101 and Probability) would
 * otherwise stand on each other. Handed off (./handOff), a name the frame's real graph draws
 * goes onto the real one with its point, on the move's own curve (a
 * course's code round its hub's lower right, faded while the points cross;
 * a concept's round its point at the point's own pace), its size and its
 * colour (its face is the real one's from the start: the kit's
 * ConstellationLines `graphFaces`), so the
 * real name can take over with nothing to see change. The others fade
 * where their points go.
 */
import { codeAt, codeSeenAt, lerp, nameAt, nameTurnOf, tuckOf, type Point, type SceneHandOff, type Seat, type Seats } from './handOff';
import { SAMPLE_QUIZ } from '@/lib/landing/sampleCourse';
import type { Star } from './points';

/** A name's paper halo on the frame's paper (the kit draws it on the
 *  page's), `k` of the way in. */
const panelHalo = (k: number) => {
  const ink = `color-mix(in oklab, var(--bg-panel) ${(k * 100).toFixed(0)}%, transparent)`;
  return `0 0 6px ${ink}, 0 0 2px ${ink}`;
};
const smoothStep = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** One name's place this frame: its point on screen now (handed off: on
 *  its way to its seat), how far from the point its left edge stands in
 *  the act, how visible it is, and (handed off) its point's seat and
 *  radius there. */
export interface NamePlace {
  at: Point;
  reach: number;
  shown: number;
  own?: Point & { r: number };
}

interface Name {
  el: HTMLElement;
  hub: boolean;
  ink: string;
  fontPx: number;
  seat?: Seat['label'];
  /** The name's scale on its seat. */
  scale: number;
  /** Its width as laid out, unscaled (read with the seats). */
  w: number;
  /** A course code whose course has a concept name the real graph draws:
   *  it keeps to its hub's left mid-move (handOff.ts CODE_SIDE). */
  side: boolean;
  /** How far its letters' middle stands above its box's, unscaled px
   *  (the real graph's text box is its letters'). */
  rise: number;
  /** Its box in the act, px (read once it is first seen, and again after
   *  the seats are read, which follows a resize). */
  box: { w: number; h: number } | null;
  /** The side it wants (1: its point's left) and how far it stands there. */
  want: 0 | 1;
  flip: number;
  /** Whether it has room, and how far it is shown for it (0..1). */
  fits: boolean;
  room: number;
  /** It never gives up its place: a code, or the followed concept. */
  kept: boolean;
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** How fast a seen name slides across its point, or fades for room, per frame. */
const FLIP_RATE = 0.22;
/** A named point's half size as another name keeps off it, px. */
const DOT = 5;
const ease = (from: number, to: number) => (Math.abs(to - from) < 0.01 ? to : from + (to - from) * FLIP_RATE);

const fixed = (v: number, d = 1) => v.toFixed(d);

/** How far the letters of `el` (their box, as the real graph's text box
 *  is) stand above its box's middle, unscaled px. */
function riseOf(el: HTMLElement): number {
  const box = el.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(el);
  const t = range.getBoundingClientRect();
  const k = box.height / (el.offsetHeight || 1);
  return k > 0 && t.height > 0 ? (box.top + box.height / 2 - (t.top + t.height / 2)) / k : 0;
}

/** The names of `named` (in order: `labels[i]` is `named[i]`'s). Reads
 *  each name's own colour and size once, here, before anything is written. */
export function nameLayer(labels: readonly (HTMLElement | null)[], named: readonly Star[]) {
  const names: (Name | null)[] = named.map((star, i) => {
    const el = labels[i];
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      el, hub: Boolean(star.hub), ink: cs.color, fontPx: parseFloat(cs.fontSize) || 16, scale: 1, w: 0, rise: 0, side: false,
      box: null, want: 0, flip: 0, fits: true, room: 1, kept: Boolean(star.hub) || star.id === SAMPLE_QUIZ.conceptId,
    };
  });

  const write = (el: HTMLElement | null, prop: string, value: string) => {
    if (el && el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
  };

  /** Each act name's side this frame (module doc): `places[i]` is name
   *  `i`'s. */
  const pickSides = (places: readonly (NamePlace | null)[], snap: boolean) => {
    const standing: Box[] = [];
    const seen = (p: NamePlace | null): p is NamePlace => Boolean(p && p.shown > 0.01);
    const dots = places.map((p) => (seen(p) ? { x0: p.at.x - DOT, x1: p.at.x + DOT, y0: p.at.y - DOT, y1: p.at.y + DOT } : null));
    const rank = (n: Name | null) => (!n ? 3 : n.kept && !n.hub ? 0 : n.hub ? 1 : 2);
    const order = names.map((_, i) => i).sort((a, b) => rank(names[a]) - rank(names[b]));
    for (const i of order) {
      const n = names[i], p = places[i];
      if (!n || !seen(p)) continue;
      n.box ??= { w: n.el.offsetWidth, h: n.el.offsetHeight };
      const { w, h } = n.box;
      const y0 = p.at.y - h / 2, y1 = p.at.y + h / 2;
      const sides = [
        { x0: p.at.x + p.reach, x1: p.at.x + p.reach + w, y0, y1 },
        { x0: p.at.x - p.reach - w, x1: p.at.x - p.reach, y0, y1 },
      ];
      const clear = sides.map((b) => !standing.some((s) => overlaps(s, b)) && !dots.some((d, j) => d && j !== i && overlaps(d, b)));
      // A still scene (reduced motion) draws only when the scroll moves, so
      // a name takes its side at once rather than a step at a time.
      const fresh = snap || p.shown < 0.05;
      // Unseen: the first clear side. Seen: its own while clear, else the other.
      const pick = fresh ? (clear[0] || !clear[1] ? 0 : 1) : clear[n.want] || !clear[1 - n.want] ? n.want : ((1 - n.want) as 0 | 1);
      n.want = pick;
      n.fits = n.kept || clear[pick];
      n.flip = fresh ? n.want : ease(n.flip, n.want);
      n.room = fresh ? Number(n.fits) : ease(n.room, Number(n.fits));
      if (n.fits) standing.push(sides[pick]);
    }
  };

  /** As the act draws it. */
  const placeAct = (n: Name, p: NamePlace) => {
    const f = n.flip;
    write(n.el, 'opacity', fixed(p.shown * n.room, 3));
    write(n.el, 'transform', `translate(${fixed(p.at.x + p.reach * (1 - 2 * f))}px, ${fixed(p.at.y)}px) translate(${fixed(-100 * f)}%, -50%)`);
    write(n.el, 'color', '');
    write(n.el, 'text-shadow', '');
    write(n.el, '-webkit-text-stroke', '');
    write(n.el, 'paint-order', '');
    write(n.el, 'will-change', '');
  };

  /** Handed off: onto its seat with its point, or fading where it goes. */
  const placeHanded = (n: Name, p: NamePlace, hand: SceneHandOff) => {
    const seat = n.seat;
    const flat = hand.flat;
    const way = { at: p.at, reach: p.reach, flat, label: seat, own: p.own, scale: n.scale, flip: n.flip };
    const to = n.hub ? codeAt({ ...way, width: n.w, side: n.side }) : nameAt({ ...way, width: n.w });
    // How far it has gone onto the real name (each on its own pace).
    const onto = seat ? (n.hub ? tuckOf(flat) : nameTurnOf(flat)) : 0;
    // Seated, as the real name draws (its own opacity; a code faded while
    // the points cross), else fading.
    const seen = seat ? lerp(1, seat.alpha ?? 1, flat) * (n.hub ? codeSeenAt(flat) : 1) : hand.names;
    // A name the act had no room for comes in with the move.
    write(n.el, 'opacity', fixed(p.shown * seen * lerp(n.room, 1, flat), 3));
    // Its letters' middle onto the real name's as it goes onto it.
    const y = to.y + onto * n.rise * to.scale;
    write(n.el, 'transform', `translate(${fixed(to.x)}px, ${fixed(y)}px) translate(${fixed(to.shift)}%, -50%) scale(${fixed(to.scale, 3)})`);
    // Its colour goes to the real name's as it goes onto it.
    write(n.el, 'color', seat?.color ? `color-mix(in oklab, ${seat.color} ${fixed(flat * 100, 0)}%, ${n.ink})` : '');
    // Its paper halo comes in as it goes onto the frame's paper: the real
    // one's (a stroke under the letters, as wide as drawn), else the
    // frame's paper as a soft shadow; ramped, never switched on at once.
    const paper = smoothStep(0.25, 0.75, flat);
    const halo = seat?.halo && paper > 0 ? seat.halo : null;
    write(n.el, 'text-shadow', paper > 0 && !halo ? panelHalo(paper) : '');
    write(n.el, '-webkit-text-stroke', halo ? `${fixed((halo.width * paper) / to.scale, 2)}px ${halo.color}` : '');
    write(n.el, 'paint-order', halo ? 'stroke fill' : '');
    // Drawn at its size, not scaled from its first (crisp on its seat).
    write(n.el, 'will-change', 'auto');
  };

  return {
    /** Whether a name is still sliding to its side or fading for room: the
     *  scene keeps drawing until each has arrived (else a name that turned
     *  on the last frame stops a step into its slide, over its point). */
    settling: () => names.some((n) => n && (Math.abs(n.flip - n.want) > 0.01 || Math.abs(n.room - Number(n.fits)) > 0.01)),
    /** Places every name (`places[i]` is name `i`'s; null: not shown). In
     *  the act each picks its side first; handed off, each starts from the
     *  side it stood on. `still`: the scene draws only when the scroll
     *  moves, so each takes its side at once. */
    placeAll(places: readonly (NamePlace | null)[], hand: SceneHandOff | null, still = false) {
      if (!hand) pickSides(places, still);
      places.forEach((p, i) => {
        const n = names[i];
        if (!n) return;
        if (!p) write(n.el, 'opacity', '0');
        else if (hand) placeHanded(n, p, hand);
        else placeAct(n, p);
      });
    },
    /** Where the real graph draws each name; reads each one's box once
     *  (reads only), for the scale that makes it as wide as the real one. */
    seat(seats: Seats | null) {
      names.forEach((n, i) => {
        if (!n) return;
        n.box = null;
        const id = named[i].id;
        n.seat = id ? seats?.nodes.get(id)?.label : undefined;
        if (!n.seat) return;
        n.w = n.el.offsetWidth;
        n.rise = riseOf(n.el);
        n.scale = n.w && n.seat.width ? n.seat.width / n.w : n.seat.size / n.fontPx;
      });
      names.forEach((n, i) => {
        if (n?.hub) n.side = names.some((m, j) => m && !m.hub && m.seat && named[j].course === named[i].course);
      });
    },
  };
}
