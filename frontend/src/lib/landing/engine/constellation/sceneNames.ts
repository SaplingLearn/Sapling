/*
 * The constellation's names (scene.ts): the page's own elements, which the
 * scene only moves, fades and colours. Each stands just right of its
 * point's ring. Handed off (./handOff), a name the frame's real graph draws
 * goes onto the real one: centred on it, its size, its colour, and its face
 * (the label's twin, set in the real face, takes over before it moves; the
 * kit's ConstellationLines renders it), so the real name can take over
 * with nothing to see change. The others fade.
 */
import { lerp, mapPoint, nameAt, type Point, type SceneHandOff, type Seat, type Seats } from './handOff';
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

/** One name's place this frame: its point on screen, how far from the point
 *  its left edge stands, how visible it is, and (handed off) the point
 *  carried with its course. */
export interface NamePlace {
  at: Point;
  reach: number;
  shown: number;
  carried?: Point;
  /** Its point's slide bowing round its hub (handOff.ts bowAt). */
  bow?: Point;
  /** How far its point has slid onto its seat (handOff.ts slidOf). */
  slid?: number;
  /** Its point's seat, where the real picture has it now, and its
   *  radius as landed. */
  own?: Point & { r: number };
  /** Its course's hub's disc, which it keeps off on the way. */
  avoid?: Avoid;
}

/** A disc a name keeps off (px), and which side of it the name passes
 *  (`up`: above, where its real name ends up; fixed for the whole slide,
 *  so the name never jumps from one side to the other). */
export interface Avoid {
  x: number;
  y: number;
  r: number;
  up: boolean;
}

/** How far up or down a name (its box: centre `cx`, `cy`, half sizes
 *  `hw`, `hh`) moves to clear `hub`'s disc, px: to its side (`up`), as far
 *  as it overlaps, coming in smoothly as the name comes over the disc
 *  (never a jump); none where it is clear. */
export function clearOf(cx: number, cy: number, hw: number, hh: number, hub: Avoid): number {
  const need = hub.up ? cy + hh - (hub.y - hub.r) : hub.y + hub.r - (cy - hh);
  if (need <= 0) return 0;
  const over = Math.min(1, Math.max(0, (hub.r + hw - Math.abs(cx - hub.x)) / (hw + 8)));
  return (hub.up ? -1 : 1) * need * over * over * (3 - 2 * over);
}

interface Name {
  el: HTMLElement;
  own: HTMLElement | null;
  twin: HTMLElement | null;
  hub: boolean;
  course: number;
  ink: string;
  fontPx: number;
  seat?: Seat['label'];
  /** The name's scale on its seat. */
  scale: number;
  /** Its box as laid out, unscaled (read with the seats). */
  w: number;
  h: number;
}

const fixed = (v: number, d = 1) => v.toFixed(d);
/** The farthest a name moves off its hub's disc, px. */
const NAME_PUSH = 24;

/** A name's box on screen: centre and half sizes, px. */
interface Box {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

/** How much of `a` lies over `b`, 0..1 of its area. */
function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.hw, b.x + b.hw) - Math.max(a.x - a.hw, b.x - b.hw);
  const h = Math.min(a.y + a.hh, b.y + b.hh) - Math.max(a.y - a.hh, b.y - b.hh);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, 4 * a.hw * a.hh) : 0;
}

/** The names of `named` (in order: `labels[i]` is `named[i]`'s). Reads
 *  each name's own colour and size once, here, before anything is written. */
export function nameLayer(labels: readonly (HTMLElement | null)[], named: readonly Star[]) {
  /** Each course's code where it stands now (handed off), by course. */
  const hubBoxes = new Map<number, Box>();
  const names: (Name | null)[] = named.map((star, i) => {
    const el = labels[i];
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      el, hub: Boolean(star.hub), course: star.course, ink: cs.color, fontPx: parseFloat(cs.fontSize) || 16, scale: 1, w: 0, h: 0,
      own: el.querySelector<HTMLElement>('[data-own]'), twin: el.querySelector<HTMLElement>('[data-twin]'),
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
    write(n.own, 'opacity', '');
    write(n.twin, 'opacity', '');
  };

  /** Handed off: onto its seat, or fading where its point goes. */
  const placeHanded = (n: Name, p: NamePlace, hand: SceneHandOff) => {
    const seat = n.seat && { ...n.seat, ...mapPoint(n.seat, hand.seatMap) };
    // At its landed size on the way (the picture's spacing shrinks, not it).
    const size = Math.min(1, hand.seatMap.scale);
    const to = nameAt({ at: p.carried ?? p.at, reach: p.reach, fit: hand.fit, flat: p.slid ?? hand.flat, label: seat, scale: n.scale * size, own: p.own });
    if (seat && p.bow) {
      to.x += p.bow.x;
      to.y += p.bow.y;
    }
    // A hub has no slide of its own (its course's carry seats it): its name
    // stays with its disc, as laid out round its seat.
    if (n.hub && p.carried && p.own) {
      const k = p.slid ?? hand.flat;
      to.x += k * (p.carried.x - p.own.x);
      to.y += k * (p.carried.y - p.own.y);
    }
    const box = { x: to.x + (to.shift / 100 + 0.5) * n.w, y: to.y, hw: (n.w * to.scale) / 2, hh: (n.h * to.scale) / 2 };
    // Off its hub's disc on the way (never at either end), but never far
    // from its point: what is left over it gives way (below).
    const hub = seat && p.avoid && n.w ? p.avoid : null;
    if (hub) {
      const k = smoothStep(0, 0.2, hand.group) * (1 - smoothStep(0.88, 1, hand.flat));
      const dy = k * clearOf(box.x, box.y, box.hw, box.hh, hub);
      to.y += Math.max(-NAME_PUSH, Math.min(NAME_PUSH, dy));
      box.y = to.y;
    }
    if (n.hub) hubBoxes.set(n.course, box);
    // Passing over its course's code or disc on the way, it gives way (smoothly).
    const code = !n.hub && seat && n.w ? hubBoxes.get(n.course) : undefined;
    const disc = hub ? { x: hub.x, y: hub.y, hw: hub.r, hh: hub.r } : null;
    const over = Math.max(code ? overlap(box, code) : 0, disc ? overlap(box, disc) : 0);
    const under = 1 - 0.85 * smoothStep(0, 0.2, over);
    // Seated, as the real name draws (its own opacity), else fading.
    const seen = under * (seat ? (n.hub ? 1 : hand.lead) * lerp(1, seat.alpha ?? 1, hand.flat) : hand.names);
    write(n.el, 'opacity', fixed(p.shown * seen, 3));
    write(n.el, 'transform', `translate(${fixed(to.x)}px, ${fixed(to.y)}px) translate(${fixed(to.shift)}%, -50%) scale(${fixed(to.scale, 3)})`);
    // Its colour goes to the real name's as it goes onto it.
    write(n.el, 'color', seat?.color ? `color-mix(in oklab, ${seat.color} ${fixed(hand.flat * 100, 0)}%, ${n.ink})` : '');
    // Its paper halo comes in as it slides onto the frame's paper: the real
    // one's (a stroke under the letters, as wide as drawn), else the
    // frame's paper as a soft shadow; ramped, never switched on at once.
    const paper = smoothStep(0.25, 0.75, hand.flat);
    const halo = seat?.halo && paper > 0 ? seat.halo : null;
    write(n.el, 'text-shadow', paper > 0 && !halo ? panelHalo(paper) : '');
    write(n.el, '-webkit-text-stroke', halo ? `${fixed((halo.width * size * paper) / to.scale, 2)}px ${halo.color}` : '');
    write(n.el, 'paint-order', halo ? 'stroke fill' : '');
    // Drawn at its size, not scaled from its first (crisp on its seat).
    write(n.el, 'will-change', 'auto');
    // Its face is the real one's (the twin) once the hand-off is under way.
    const face = seat?.face && n.twin ? hand.face : 0;
    write(n.own, 'opacity', face > 0 ? fixed(1 - face, 3) : '');
    write(n.twin, 'opacity', face > 0 ? fixed(face, 3) : '');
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
    /** Where the real graph draws each name. Sets each twin in its real
     *  face (all writes), then reads the twins' widths once (all reads),
     *  for the scale that makes the name as wide as the real one. */
    seat(seats: Seats | null) {
      names.forEach((n, i) => {
        if (!n) return;
        const id = named[i].id;
        n.seat = id ? seats?.nodes.get(id)?.label : undefined;
        const face = n.seat?.face;
        if (n.twin && face) {
          n.twin.style.fontFamily = face.family;
          n.twin.style.fontWeight = face.weight;
          n.twin.style.letterSpacing = face.spacing;
        }
      });
      for (const n of names) {
        if (!n?.seat) continue;
        n.w = n.el.offsetWidth;
        n.h = n.el.offsetHeight;
        const wide = n.twin && n.seat.face ? n.twin.offsetWidth : 0;
        n.scale = wide && n.seat.width ? n.seat.width / wide : n.seat.size / n.fontPx;
      }
    },
  };
}
