/**
 * Graph Mode's status icons, built on the Study page's own concept states so
 * a concept reads the same on both screens (and in the study guide and
 * flashcards, which reuse them):
 *
 *  - The four base statuses ARE the Study page's `Status`
 *    (`components/study/studyModel.ts`): the same keys, mapped from the
 *    map's `mastery_tier` by the same `TIER` table, with the same fills
 *    (`TC`, the `--state-*` tokens). The map is on the learner model's skill
 *    (`backend/services/graph_mode/skill.py`), as the dashboard is, so the
 *    labels are the one ladder's (`stLabel(st, true)`, `lib/levels.ts`):
 *    Proficient (80% and up), Developing, Getting started (under 30%), Not
 *    started. "Mastered" is a badge there, never a level.
 *  - Three more are derived from data the Study page already reads, by its
 *    rules:
 *      ready    Not started, and everything it rests on is Proficient: the
 *               Study page's "no gap" (`gapFor`), coloured like its
 *               "Unlocks" tag.
 *      fading   studied, and not seen for REVIEW_AFTER_DAYS (7): the stale
 *               rule of Quick Reviews and the topic checklist's Needs review.
 *      growing  up 8+ points this week: the Study page's "+N% this week"
 *               (`week_delta`).
 *
 * The map shows a tile only for the four that ask for something or say
 * something new (`ON_MAP`). Proficient, Developing and Not started are already
 * what the node's own fill says, so they appear in the key and hover card.
 *
 * Priority, first match wins: Getting started > Fading > Growing > Proficient >
 * Developing > Ready > Not started.
 */
import { REVIEW_AFTER_DAYS, TC, stLabel, type Status } from "@/components/study/studyModel";
import { BAND_DEVELOP_MAX, BAND_NOVICE_MAX } from "@/lib/levels";
import type { Concept } from "./model";

export type Stage = Status | "ready" | "fading" | "growing";

export type StageDef = {
  name: string;
  /** One sentence on why a concept wears it; `one` = said of a single concept. */
  why: (one: boolean) => string;
  /** Tile colour (a CSS colour, read from tokens). */
  bg: string;
  /** Glyph path on a 24-unit grid, stroked white. */
  d: string;
};

/** A week's gain at or above this (0..1 units) counts as growing. */
export const GROWING_WEEK = 0.08;

const GLYPH = {
  leaf: "M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l7.5-7.5",
  bud: "M12 21v-6M12 15c-3 0-5-2.4-5-5.5 0-2 .9-3.6 2-4.5l3 2.5 3-2.5c1.1.9 2 2.5 2 4.5 0 3.1-2 5.5-5 5.5zM12 19c-1.5-1.7-3.3-2.3-5-2",
  thorn: "M12 21V3M12 7.5 7.5 5M12 12.5l4.5-2.5M12 17.5 7.5 15",
  seed: "M4 20h16M12 16.5c-2.2 0-3.6-1.4-3.6-3.3 0-1.8 1.5-3.7 3.6-4.7 2.1 1 3.6 2.9 3.6 4.7 0 1.9-1.4 3.3-3.6 3.3z",
  sprout: "M4 20h16M12 20v-7M12 13c0-3-2-5-5.5-5 0 3 2 5 5.5 5zM12 11c0-3 2-5 5.5-5 0 3-2 5-5.5 5z",
  wilt: "M7 21v-9c0-4 2.6-7 6.5-7M13.5 5c3 .5 4.8 3 4.6 6.8-3-.5-4.8-3-4.6-6.8z",
  grow: "M8 20V6M4.5 9.5 8 6l3.5 3.5M13 19c0-4.4 2.6-7 7-7 0 4.4-2.6 7-7 7z",
};

/** The ladder's two cuts as whole percents, for the sentences below. */
const LOW = Math.round(BAND_NOVICE_MAX * 100);
const HIGH = Math.round(BAND_DEVELOP_MAX * 100);

export const STAGES: Record<Stage, StageDef> = {
  review: {
    name: stLabel("review", true), bg: TC.review, d: GLYPH.thorn,
    why: (one) => `Studied, but still under ${LOW}%. Focus on ${one ? "it" : "these"} to improve.`,
  },
  fading: {
    name: "Fading", bg: "var(--ink-400)", d: GLYPH.wilt,
    why: (one) => `Not studied in ${REVIEW_AFTER_DAYS}+ days, so recall is slipping. A quick review resets the clock${one ? "" : " on each"}.`,
  },
  growing: {
    name: "Growing", bg: "var(--accent)", d: GLYPH.grow,
    why: () => `Up ${Math.round(GROWING_WEEK * 100)} or more points this week. Keep going while it is fresh.`,
  },
  ready: {
    name: "Ready", bg: "var(--info)", d: GLYPH.sprout,
    why: (one) => `Not started, and you're proficient in everything ${one ? "it builds" : "they build"} on. A good place to begin.`,
  },
  mastered: { name: stLabel("mastered", true), bg: TC.mastered, d: GLYPH.leaf, why: () => `${HIGH}% or more.` },
  progress: { name: stLabel("progress", true), bg: TC.progress, d: GLYPH.bud, why: () => `Started, between ${LOW}% and ${HIGH}%.` },
  new: {
    name: stLabel("new", true), bg: TC.new, d: GLYPH.seed,
    why: (one) => `Not started, and ${one ? "it builds" : "they build"} on concepts you're not proficient in yet.`,
  },
};

/** The stages that get a tile on the map, then the base statuses, in the key's order. */
export const ON_MAP: readonly Stage[] = ["review", "fading", "growing", "ready"];
export const KEY_ORDER: readonly Stage[] = [...ON_MAP, "mastered", "progress", "new"];
const ON_MAP_SET: ReadonlySet<Stage> = new Set(ON_MAP);
export const isOnMap = (s: Stage) => ON_MAP_SET.has(s);

/** Studied and unseen for REVIEW_AFTER_DAYS: due a review. */
export function isFading(c: Pick<Concept, "st" | "ago">): boolean {
  return c.st !== "new" && c.ago != null && c.ago >= REVIEW_AFTER_DAYS;
}

/**
 * A concept's stage. `examRisk` marks it fading because it slips before the
 * exam picked in the By exam day lens, whatever its own clock says.
 */
export function stageOf(c: Concept, examRisk = false): Stage {
  if (c.st === "review") return "review";
  if (examRisk || isFading(c)) return "fading";
  if (c.st !== "new" && c.weekDelta >= GROWING_WEEK) return "growing";
  if (c.st !== "new") return c.st;
  return c.ready ? "ready" : "new";
}
