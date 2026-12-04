/**
 * Graph Mode's map icons: one small tile beside a concept, in Sapling's plant
 * language. Only six of the nine stages ever get a tile on the map (`ON_MAP`):
 * each one asks for something or says something new. Mastered, learning and
 * not-yet are what the node's own fill already says, so they stay off the
 * map and appear only in the hover card and the key.
 *
 * Priority, first match wins: mix-up > stuck > fading > growing > resting >
 * mastered > learning > ready > not yet.
 *
 * Mix-up, stuck, growing and resting come from review history the graph
 * payload does not carry yet; they are passed in as a `ConceptSignal` and
 * stay dark until the signals endpoint lands (docs/design/graph-mode.md,
 * "Phase 2"). Fading and ready are computed here from what every node has.
 */
import { MASTERED, type Concept } from "./model";
import { isFading } from "./forecast";

/** Review-history signals for one concept (Phase 2: GET /api/graph/{id}/signals). */
export type ConceptSignal = "knot" | "spin" | "grow" | "plateau";

export type Stage = "thorn" | "tangle" | "wilt" | "grow" | "rest" | "sprout" | "bud" | "leaf" | "seed";

export type StageDef = {
  name: string;
  /** One sentence on why a concept wears it; `one` = said of a single concept. */
  why: (one: boolean) => string;
  /** Tile colour (a CSS colour, read from tokens). */
  bg: string;
  /** Glyph stroke. */
  fg: string;
  /** Glyph fill, for the one filled glyph (mastered). */
  fill?: string;
  /** Glyph path on a 24-unit grid, stroked. */
  d: string;
  /** A pale tile (the off-map stages): drawn with a hairline border. */
  pale?: boolean;
};

export const STAGES: Record<Stage, StageDef> = {
  thorn: {
    name: "Mix-up", bg: "var(--state-struggle)", fg: "var(--ink-0)",
    why: (one) => `The same wrong idea has come up twice on ${one ? "it" : "each"}.`,
    d: "M12 21V3M12 7.5 7.5 5M12 12.5l4.5-2.5M12 17.5 7.5 15",
  },
  tangle: {
    name: "Stuck", bg: "var(--warn)", fg: "var(--ink-0)",
    why: () => "Lots of tries and no run of 3 yet, so the gap is probably underneath.",
    d: "M4 17c3 0 4.5-2.5 5.5-5.5S12 6 14.5 6 18 8 16.5 10.5 11 12 11 9.5M14 13.5c1 2.5 3 3.5 6 3.5",
  },
  wilt: {
    name: "Fading", bg: "var(--ink-400)", fg: "var(--ink-0)",
    why: () => "Not studied in a while, so recall is slipping. A short review resets the clock.",
    d: "M7 21v-9c0-4 2.6-7 6.5-7M13.5 5c3 .5 4.8 3 4.6 6.8-3-.5-4.8-3-4.6-6.8z",
  },
  grow: {
    name: "Growing", bg: "var(--positive)", fg: "var(--ink-0)",
    why: () => "Up 8 or more points this week. Keep going while it is fresh.",
    d: "M8 20V6M4.5 9.5 8 6l3.5 3.5M13 19c0-4.4 2.6-7 7-7 0 4.4-2.6 7-7 7z",
  },
  rest: {
    name: "Resting", bg: "var(--state-rest)", fg: "var(--ink-0)",
    why: (one) => `Plenty of practice and holding steady, so ${one ? "it" : "these"} can rest.`,
    d: "M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z",
  },
  sprout: {
    name: "Ready", bg: "var(--info)", fg: "var(--ink-0)",
    why: (one) => `Not started, and everything ${one ? "it needs" : "they need"} is in place. A good place to begin something new.`,
    d: "M4 20h16M12 20v-7M12 13c0-3-2-5-5.5-5 0 3 2 5 5.5 5zM12 11c0-3 2-5 5.5-5 0 3-2 5-5.5 5z",
  },
  bud: {
    name: "Learning", bg: "var(--ink-0)", fg: "var(--sap-600)", pale: true,
    why: () => "Started, not solid yet.",
    d: "M12 21v-6M12 15c-3 0-5-2.4-5-5.5 0-2 .9-3.6 2-4.5l3 2.5 3-2.5c1.1.9 2 2.5 2 4.5 0 3.1-2 5.5-5 5.5zM12 19c-1.5-1.7-3.3-2.3-5-2",
  },
  leaf: {
    name: "Mastered", bg: "var(--ink-0)", fg: "var(--sap-600)", fill: "var(--sap-300)", pale: true,
    why: () => "75% or more.",
    d: "M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l7.5-7.5",
  },
  seed: {
    name: "Not yet", bg: "var(--ink-0)", fg: "var(--ink-500)", pale: true,
    why: (one) => `Not started, and ${one ? "it waits" : "they wait"} on concepts underneath that are not solid yet.`,
    d: "M4 20h16M12 16.5c-2.2 0-3.6-1.4-3.6-3.3 0-1.8 1.5-3.7 3.6-4.7 2.1 1 3.6 2.9 3.6 4.7 0 1.9-1.4 3.3-3.6 3.3z",
  },
};

/** The stages that get a tile on the map, in the key's order. */
export const ON_MAP: readonly Stage[] = ["thorn", "tangle", "wilt", "sprout", "grow", "rest"];
const ON_MAP_SET: ReadonlySet<Stage> = new Set(ON_MAP);
export const isOnMap = (s: Stage) => ON_MAP_SET.has(s);

const FROM_SIGNAL: Record<ConceptSignal, Stage> = { knot: "thorn", spin: "tangle", grow: "grow", plateau: "rest" };

/**
 * A concept's stage. `examRisk` marks it fading because it slips before a
 * chosen exam (the By exam day lens), whatever its own clock says.
 */
export function stageOf(c: Concept, signal?: ConceptSignal | null, examRisk = false): Stage {
  if (signal === "knot" || signal === "spin") return FROM_SIGNAL[signal];
  if (examRisk || isFading(c)) return "wilt";
  if (signal) return FROM_SIGNAL[signal];
  if (c.p >= MASTERED) return "leaf";
  if (c.p >= 0.1) return "bud";
  return c.ready ? "sprout" : "seed";
}
