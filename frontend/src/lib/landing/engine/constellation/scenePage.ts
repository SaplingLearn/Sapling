/*
 * The constellation's page side (scene.ts): each frame, where the
 * semester's own points stand on screen (and, handed off, where they are
 * on their way to their seats, as the shaders put them), so the page's
 * names (./sceneNames) and the named lines' own layer (./sceneLinks)
 * follow the points the shaders draw.
 */
import { leadOf, paceOf, slide, type Point, type SceneHandOff, type Seats } from './handOff';
import type { ConstellationPalette } from './palette';
import { LINKS, STARS, linkInks, type Star } from './points';
import type { LineNow, lineLayer } from './sceneLinks';
import { nameLayer, type NamePlace } from './sceneNames';
import { RIM_REACH } from './shaders';
import { smooth } from './sceneView';

/** The stars the page side follows: the semester's own nodes (the named
 *  ones, the hubs, the ends of its lines). */
const NODES = STARS.flatMap((s, i) => (s.id ? [i] : []));
const NAMED = STARS.filter((s) => s.label);
const NAMED_AT = NAMED.map((s) => STARS.indexOf(s));

const haze = (depth: number) => 1 - smooth(14, 22, depth);

/** How much of a point without a seat is left at `fillers` (the shaders'
 *  `kept`: each fades over half of it, the farthest first), so a line
 *  between two such points goes with the first of its ends to go, never
 *  hanging on after its discs. */
const NEAR = 9.5, FAR = 15.5;
export const keptAt = (depth: number, fillers: number) => {
  const far = Math.min(1, Math.max(0, (depth - NEAR) / (FAR - NEAR)));
  return 1 - smooth((1 - far) * 0.5, (1 - far) * 0.5 + 0.5, fillers);
};

type Screen = { x: number; y: number; depth: number };

/** One node star this frame: where the act draws it (`p`), how far it is
 *  on its way to its seat and where it is now, and its seat. */
interface Posed {
  p: Screen;
  pace: Point;
  now: Point;
  own?: Point & { r: number };
  /** How much of it is drawn (1 with a seat; else as the fillers fade). */
  kept: number;
}

export interface PageNow {
  hand: SceneHandOff | null;
  seats: Seats | null;
  through: number;
  lines: ReturnType<typeof lineLayer> | null;
  pixelsPerUnit: number;
  /** How much of the act's own bob is left. */
  bob: number;
  /** The scene has no clock of its own (reduced motion): it draws only
   *  when the scroll moves. */
  still: boolean;
}

interface PageSideOptions {
  labels: readonly (HTMLElement | null)[];
  palette: ConstellationPalette;
  namesAt: readonly [number, number];
  /** A star on screen, px, and its depth (`bob`: how much of its bob). */
  toScreen: (s: Star, bob?: number) => Screen;
  /** The scene's state this frame. */
  now: () => PageNow;
}

export function pageSide({ labels, palette, namesAt, toScreen, now }: PageSideOptions) {
  const names = nameLayer(labels, NAMED);
  const inks = linkInks(palette);

  /** Each node star's place; handed off, on its way onto its seat in a
   *  straight line (a named concept's x leading: handOff.ts leadOf). */
  const pose = (hand: SceneHandOff | null, seats: Seats | null, bob: number) => {
    const placed = new Map<number, Posed>();
    for (const i of NODES) {
      const star = STARS[i];
      const p = toScreen(star, bob);
      const seat = hand && star.id ? seats?.nodes.get(star.id) : undefined;
      if (!hand || !seat) {
        placed.set(i, { p, pace: { x: 0, y: 0 }, now: p, kept: hand ? keptAt(p.depth, hand.fillers) : 1 });
        continue;
      }
      const pace = paceOf(leadOf(Boolean(star.hub), Boolean(seat.label)), hand.flat);
      placed.set(i, { p, pace, now: slide(p, seat, pace), own: { x: seat.x, y: seat.y, r: seat.r }, kept: 1 });
    }
    return placed;
  };

  // The course codes come in with the lines, the concepts' with the colours.
  const placeNames = (placed: Map<number, Posed>, hand: SceneHandOff | null, through: number, pixelsPerUnit: number) => {
    const hubs = smooth(0.3, 0.44, through);
    const concepts = smooth(namesAt[0], namesAt[1], through);
    const places = NAMED.map((star, i): NamePlace | null => {
      const v = placed.get(NAMED_AT[i]);
      if (!v) return null;
      const shown = (star.hub ? hubs : concepts) * (1 - smooth(14, 20, v.p.depth));
      const reach = (star.size * RIM_REACH * pixelsPerUnit) / v.p.depth / 2 + 8;
      return { at: v.now, reach, shown, own: v.own };
    });
    names.placeAll(places, hand, now().still);
  };

  /** The named lines as the scene has them, for their own layer. */
  const drawLines = (placed: Map<number, Posed>, hand: SceneHandOff | null, lines: ReturnType<typeof lineLayer>) => {
    const out = new Map<number, LineNow>();
    if (hand) {
      LINKS.forEach((l, i) => {
        const a = placed.get(l.a), b = placed.get(l.b);
        if (!a || !b || !lines.drawn(i)) return;
        const alpha = l.strength * haze((a.p.depth + b.p.depth) / 2);
        out.set(i, { a: a.p, b: b.p, paceA: a.pace, paceB: b.pace, nowA: a.now, nowB: b.now, alpha, kept: Math.min(a.kept, b.kept), colors: inks[i] });
      });
    }
    lines.draw(hand, out);
  };

  return {
    /** A name is still on its way (./sceneNames `settling`). */
    settling: () => names.settling(),
    draw() {
      const { hand, seats, through, lines, pixelsPerUnit, bob } = now();
      const placed = pose(hand, seats, bob);
      placeNames(placed, hand, through, pixelsPerUnit);
      if (lines) drawLines(placed, hand, lines);
    },
    seat(seats: Seats | null) {
      names.seat(seats);
      now().lines?.seat(seats);
    },
  };
}
