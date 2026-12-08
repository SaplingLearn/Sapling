/*
 * The constellation's names (scene.ts): the page's own elements, which the
 * scene only moves, fades and colours. Each stands just right of its
 * point's ring. Handed off (./handOff), a name the frame's real graph draws
 * goes onto the real one with its point, on the move's own curve (a
 * course's code round its hub's lower right, faded while the points cross;
 * a concept's round its point at the point's own pace), its size and its
 * colour (its face is the real one's from the start: the kit's
 * ConstellationLines `graphFaces`), so the
 * real name can take over with nothing to see change. The others fade
 * where their points go.
 */
import { codeAt, codeSeenAt, lerp, nameAt, nameTurnOf, tuckOf, type Point, type SceneHandOff, type Seat, type Seats } from './handOff';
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
}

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
    };
  });

  const write = (el: HTMLElement | null, prop: string, value: string) => {
    if (el && el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
  };

  /** As the act draws it. */
  const placeAct = (n: Name, p: NamePlace) => {
    write(n.el, 'opacity', fixed(p.shown, 3));
    write(n.el, 'transform', `translate(${fixed(p.at.x + p.reach)}px, ${fixed(p.at.y)}px) translateY(-50%)`);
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
    const way = { at: p.at, reach: p.reach, flat, label: seat, own: p.own, scale: n.scale };
    const to = n.hub ? codeAt({ ...way, width: n.w, side: n.side }) : nameAt({ ...way, width: n.w });
    // How far it has gone onto the real name (each on its own pace).
    const onto = seat ? (n.hub ? tuckOf(flat) : nameTurnOf(flat)) : 0;
    // Seated, as the real name draws (its own opacity; a code faded while
    // the points cross), else fading.
    const seen = seat ? lerp(1, seat.alpha ?? 1, flat) * (n.hub ? codeSeenAt(flat) : 1) : hand.names;
    write(n.el, 'opacity', fixed(p.shown * seen, 3));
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
    /** Places name `i` (`p` null: not shown). */
    place(i: number, p: NamePlace | null, hand: SceneHandOff | null) {
      const n = names[i];
      if (!n) return;
      if (!p) write(n.el, 'opacity', '0');
      else if (hand) placeHanded(n, p, hand);
      else placeAct(n, p);
    },
    /** Where the real graph draws each name; reads each one's box once
     *  (reads only), for the scale that makes it as wide as the real one. */
    seat(seats: Seats | null) {
      names.forEach((n, i) => {
        if (!n) return;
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
