/*
 * The constellation's names (scene.ts): the page's own elements, which the
 * scene only moves, fades and colours. Each stands just right of its
 * point's ring. Handed off (./handOff), a name the frame's real graph draws
 * goes onto the real one: centred on it, its size, its colour, and its face
 * (the label's twin, set in the real face, takes over as it moves; the
 * kit's ConstellationLines renders it), so the real name can take over
 * with nothing to see change. The others fade.
 */
import { lerp, mapPoint, nameAt, type Point, type SceneHandOff, type Seat, type Seats } from './handOff';
import type { Star } from './points';

/** A name's paper halo on the frame's paper (the kit draws it on the page's). */
const PANEL_HALO = '0 0 6px var(--bg-panel), 0 0 2px var(--bg-panel)';

/** One name's place this frame: its point on screen, how far from the point
 *  its left edge stands, how visible it is, and (handed off) the point
 *  carried with its course. */
export interface NamePlace {
  at: Point;
  reach: number;
  shown: number;
  carried?: Point;
}

interface Name {
  el: HTMLElement;
  own: HTMLElement | null;
  twin: HTMLElement | null;
  hub: boolean;
  ink: string;
  fontPx: number;
  seat?: Seat['label'];
  /** The name's scale on its seat. */
  scale: number;
}

const fixed = (v: number, d = 1) => v.toFixed(d);

/** The names of `named` (in order: `labels[i]` is `named[i]`'s). Reads
 *  each name's own colour and size once, here, before anything is written. */
export function nameLayer(labels: readonly (HTMLElement | null)[], named: readonly Star[]) {
  const names: (Name | null)[] = named.map((star, i) => {
    const el = labels[i];
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      el, hub: Boolean(star.hub), ink: cs.color, fontPx: parseFloat(cs.fontSize) || 16, scale: 1,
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
    const to = nameAt(p.carried ?? p.at, p.reach, hand.fit, hand.flat, seat, n.scale * hand.seatMap.scale);
    // Seated, as the real name draws (its own opacity), else fading.
    const seen = seat ? (n.hub ? 1 : hand.lead) * lerp(1, seat.alpha ?? 1, hand.flat) : hand.names;
    write(n.el, 'opacity', fixed(p.shown * seen, 3));
    write(n.el, 'transform', `translate(${fixed(to.x)}px, ${fixed(to.y)}px) translate(${fixed(to.shift)}%, -50%) scale(${fixed(to.scale, 3)})`);
    // Its colour goes to the real name's as it goes onto it.
    write(n.el, 'color', seat?.color ? `color-mix(in oklab, ${seat.color} ${fixed(hand.flat * 100, 0)}%, ${n.ink})` : '');
    // Its paper halo goes to the frame's paper with the card's, then to the
    // real one's (a stroke under the letters, as wide as drawn).
    const halo = seat?.halo && hand.flat > 0.5 ? seat.halo : null;
    write(n.el, 'text-shadow', hand.flat > 0.5 && !halo ? PANEL_HALO : '');
    write(n.el, '-webkit-text-stroke', halo ? `${fixed((halo.width * hand.seatMap.scale) / to.scale, 2)}px ${halo.color}` : '');
    write(n.el, 'paint-order', halo ? 'stroke fill' : '');
    // Drawn at its size, not scaled from its first (crisp on its seat).
    write(n.el, 'will-change', 'auto');
    // Its face goes to the real one's (the twin), while it moves.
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
        const wide = n.twin && n.seat.face ? n.twin.offsetWidth : 0;
        n.scale = wide && n.seat.width ? n.seat.width / wide : n.seat.size / n.fontPx;
      }
    },
  };
}
