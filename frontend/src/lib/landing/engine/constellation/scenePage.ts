/*
 * The constellation's page side (scene.ts): each frame, where the
 * semester's own points stand on screen (and, handed off, where they are
 * carried with their course), so the page's names (./sceneNames) and the
 * named lines' own layer (./sceneLinks) follow the points the shaders draw.
 */
import { carried, mapPoint, type Point, type SceneHandOff, type Seats, type Turn } from './handOff';
import type { ConstellationPalette } from './palette';
import { HUBS, LINKS, STARS, linkInks, type Star } from './points';
import type { LineNow, lineLayer } from './sceneLinks';
import { nameLayer, type NamePlace } from './sceneNames';
import { RING_SPREAD } from './shaders';
import { smooth } from './sceneView';

/** The stars the page side follows: the semester's own nodes (the named
 *  ones, the hubs, the ends of its lines). */
const NODES = STARS.flatMap((s, i) => (s.id ? [i] : []));
const NAMED = STARS.filter((s) => s.label);
const NAMED_AT = NAMED.map((s) => STARS.indexOf(s));
const HUB_AT = HUBS.map((h) => STARS.indexOf(h));

const haze = (depth: number) => 1 - smooth(14, 22, depth);

type Screen = { x: number; y: number; depth: number };

interface PageSideOptions {
  labels: readonly (HTMLElement | null)[];
  palette: ConstellationPalette;
  namesAt: readonly [number, number];
  /** A star on screen, px, and its depth (`bob`: how much of its bob). */
  toScreen: (s: Star, bob?: number) => Screen;
  /** The scene's state this frame. */
  now: () => { hand: SceneHandOff | null; seats: Seats | null; turns: readonly Turn[]; through: number; lines: ReturnType<typeof lineLayer> | null; pixelsPerUnit: number };
}

export function pageSide({ labels, palette, namesAt, toScreen, now }: PageSideOptions) {
  const names = nameLayer(labels, NAMED);
  const inks = linkInks(palette);

  /** Each node star's place, carried with its course when handed off. */
  const pose = (hand: SceneHandOff | null, seats: Seats | null, turns: readonly Turn[]) => {
    const placed = new Map<number, { p: Screen; carried?: Point }>();
    for (const i of NODES) placed.set(i, { p: toScreen(STARS[i], hand ? hand.ambient : 1) });
    if (!hand) return placed;
    for (const [i, v] of placed) {
      const course = STARS[i].course;
      const hub = HUBS[course];
      const hubAt = hub ? placed.get(HUB_AT[course])?.p ?? null : null;
      const hubSeat = hub?.id ? seats?.nodes.get(hub.id) : undefined;
      const seat = hubSeat ? mapPoint(hubSeat, hand.seatMap) : null;
      v.carried = carried(v.p, hand.fit, hubAt, seat, hand.group, turns[course], hand.seatMap.scale);
    }
    return placed;
  };

  // The course codes come in with the lines, the concepts' with the colours.
  const placeNames = (placed: ReturnType<typeof pose>, hand: SceneHandOff | null, through: number, pixelsPerUnit: number) => {
    const hubs = smooth(0.3, 0.44, through);
    const concepts = smooth(namesAt[0], namesAt[1], through);
    NAMED.forEach((star, i) => {
      const v = placed.get(NAMED_AT[i]);
      if (!v) return names.place(i, null, hand);
      const shown = (star.hub ? hubs : concepts) * (1 - smooth(14, 20, v.p.depth));
      const reach = (star.size * RING_SPREAD * pixelsPerUnit) / v.p.depth / 2 + 7;
      const place: NamePlace = { at: v.p, reach, shown, carried: v.carried };
      names.place(i, place, hand);
    });
  };

  /** The named lines as the scene has them, for their own layer. */
  const drawLines = (placed: ReturnType<typeof pose>, hand: SceneHandOff | null, lines: ReturnType<typeof lineLayer>) => {
    const out = new Map<number, LineNow>();
    if (hand) {
      LINKS.forEach((l, i) => {
        const a = placed.get(l.a), b = placed.get(l.b);
        if (!a?.carried || !b?.carried || !lines.drawn(i)) return;
        out.set(i, { a: a.carried, b: b.carried, alpha: l.strength * haze((a.p.depth + b.p.depth) / 2), colors: inks[i] });
      });
    }
    lines.draw(hand, out);
  };

  return {
    draw() {
      const { hand, seats, turns, through, lines, pixelsPerUnit } = now();
      const placed = pose(hand, seats, turns);
      placeNames(placed, hand, through, pixelsPerUnit);
      if (lines) drawLines(placed, hand, lines);
    },
    seat(seats: Seats | null) {
      names.seat(seats);
      now().lines?.seat(seats);
    },
  };
}
