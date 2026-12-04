/*
 * The constellation's page side (scene.ts): each frame, where the
 * semester's own points stand on screen (and, handed off, where they are
 * carried with their course), so the page's names (./sceneNames) and the
 * named lines' own layer (./sceneLinks) follow the points the shaders draw.
 */
import { HUB_CLEAR, bowAt, carried, lerp, mapPoint, slidOf, type Point, type SceneHandOff, type Seats, type Turn } from './handOff';
import type { ConstellationPalette } from './palette';
import { HUBS, LINKS, STARS, linkInks, type Star } from './points';
import type { LineNow, lineLayer } from './sceneLinks';
import { nameLayer, type Avoid, type NamePlace } from './sceneNames';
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

  /** How far the hubs reach now (px): each one's disc, or the act's ring
   *  round it while that is still drawn (going as the hub takes its seat,
   *  with its course's carry); the farthest, which the slides keep clear
   *  of (the shaders' uHubReach: set before each draw). */
  let reach = 0;
  const hubReach = (hand: SceneHandOff | null, seats: Seats | null, pixelsPerUnit: number) => {
    reach = 0;
    if (!hand) return reach;
    for (const hub of HUBS) {
      const seat = hub?.id ? seats?.nodes.get(hub.id) : undefined;
      if (!seat) continue;
      const ring = ((hub.size * RING_SPREAD * pixelsPerUnit) / toScreen(hub, hand.ambient).depth / 2) * hand.fit.scale;
      reach = Math.max(reach, lerp(Math.max(ring, seat.r), seat.r, hand.group));
    }
    return reach;
  };

  /** Each node star's place, carried with its course when handed off,
   *  and its slide's bow round its hub (handOff.ts bowAt, as the shaders). */
  const pose = (hand: SceneHandOff | null, seats: Seats | null, turns: readonly Turn[], pixelsPerUnit: number) => {
    const placed = new Map<number, { p: Screen; carried?: Point; bow?: Point; avoid?: Avoid; own?: Point & { r: number }; slid: number }>();
    for (const i of NODES) placed.set(i, { p: toScreen(STARS[i], hand ? hand.ambient : 1), slid: hand ? (STARS[i].hub ? hand.group : slidOf(hand.flat, STARS[i].seed)) : 0 });
    if (!hand) return placed;
    for (const [i, v] of placed) {
      const course = STARS[i].course;
      const hub = HUBS[course];
      const hubAt = hub ? placed.get(HUB_AT[course])?.p ?? null : null;
      const hubSeat = hub?.id ? seats?.nodes.get(hub.id) : undefined;
      const seat = hubSeat ? mapPoint(hubSeat, hand.seatMap) : null;
      // A point with a seat of its own kept clear of its hub (the shaders').
      const own = !STARS[i].hub && STARS[i].id && seats?.nodes.has(STARS[i].id as string);
      const clear = own && hubSeat ? Math.max(hubSeat.r, reach) + HUB_CLEAR : 0;
      v.carried = carried(v.p, hand.fit, hubAt, seat, hand.group, turns[course], hand.seatMap.scale, clear);
    }
    for (const [i, v] of placed) {
      const star = STARS[i], hub = HUBS[star.course];
      const own = star.id ? seats?.nodes.get(star.id) : undefined;
      const hubSeat = hub?.id ? seats?.nodes.get(hub.id) : undefined;
      const from = placed.get(HUB_AT[star.course])?.carried;
      if (own) v.own = { ...mapPoint(own, hand.seatMap), r: own.r };
      if (star.hub || !own || !hubSeat || !from || !v.carried) continue;
      const to = mapPoint(own, hand.seatMap), hubTo = mapPoint(hubSeat, hand.seatMap);
      const a = { x: v.carried.x - from.x, y: v.carried.y - from.y };
      v.bow = bowAt(a, { x: to.x - hubTo.x, y: to.y - hubTo.y }, Math.max(hubSeat.r, reach) + HUB_CLEAR, v.slid);
      // Its hub's disc now, for its name to keep off (and the act's ring
      // round it, going as the points take their seats).
      const hubAt = placed.get(HUB_AT[star.course]);
      const ring = hubAt ? ((hub.size * RING_SPREAD * pixelsPerUnit) / hubAt.p.depth / 2) * hand.fit.scale : 0;
      const up = (own.label?.y ?? own.y) < hubSeat.y;
      v.avoid = { x: from.x, y: from.y, r: lerp(Math.max(ring, hubSeat.r), hubSeat.r, hubAt?.slid ?? 1) + 6, up };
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
      const place: NamePlace = { at: v.p, reach, shown, carried: v.carried, bow: v.bow, avoid: v.avoid, own: v.own, slid: v.slid };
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
        // A hub's end is where its disc is: the carry's (no slide of its own).
        const slid = (at: number, v: typeof a) => (STARS[at].hub ? 0 : v.slid);
        out.set(i, { a: a.carried, b: b.carried, bowA: a.bow, bowB: b.bow, slidA: slid(l.a, a), slidB: slid(l.b, b), alpha: l.strength * haze((a.p.depth + b.p.depth) / 2), colors: inks[i] });
      });
    }
    lines.draw(hand, out);
  };

  return {
    draw() {
      const { hand, seats, turns, through, lines, pixelsPerUnit } = now();
      const placed = pose(hand, seats, turns, pixelsPerUnit);
      placeNames(placed, hand, through, pixelsPerUnit);
      if (lines) drawLines(placed, hand, lines);
    },
    /** The hubs' reach this frame (before the scene draws). */
    hubReach() {
      const { hand, seats, pixelsPerUnit } = now();
      return hubReach(hand, seats, pixelsPerUnit);
    },
    seat(seats: Seats | null) {
      names.seat(seats);
      now().lines?.seat(seats);
    },
  };
}
