/**
 * What the Quiz Builder shows (Phase 3 step 12; `Quiz Launcher 7.dc.html`).
 *
 * Pure, and separate from the screen, because the Builder is mostly
 * arithmetic over a list — which concepts are on which shelf, how far along
 * each shelf is, what a search leaves — and every one of those is a claim a
 * student can check against their own course.
 *
 * The shelves are the COURSE OUTLINE's, the same ones the Study hub's
 * roadmap draws. A second grouping of one course is a second mental model of
 * it, and the student should only have to learn theirs once.
 */

import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { TIER_LABEL, flagOf, tierOf } from "../setup/ConceptCard";

/** Where a concept with no unit goes. Named rather than hidden: a course
 *  with no outline yet still has concepts worth quizzing. */
export const UNSHELVED = "All concepts";

export interface Shelf {
  /** The unit's name, and its key. */
  name: string;
  tiles: QuizV2ConceptTile[];
  /** Mean mastery across the shelf, 0..1 — the bar beside the title. */
  progress: number;
  /** The exams any of its concepts are on, deduped, in first-seen order. */
  exams: string[];
}

/**
 * The course, by unit.
 *
 * Units appear in the order their first concept does, which is `need` order
 * — so the shelf the learner model would have picked is the one at the top
 * of the page rather than wherever the alphabet puts it.
 */
export function shelves(tiles: QuizV2ConceptTile[]): Shelf[] {
  const out: Shelf[] = [];
  for (const tile of tiles) {
    const name = tile.unit?.trim() || UNSHELVED;
    const found = out.find((s) => s.name === name);
    if (found) found.tiles.push(tile);
    else out.push({ name, tiles: [tile], progress: 0, exams: [] });
  }
  for (const shelf of out) {
    shelf.progress =
      shelf.tiles.reduce((sum, t) => sum + (t.mastery || 0), 0) / shelf.tiles.length;
    for (const tile of shelf.tiles) {
      for (const exam of tile.exams ?? []) {
        if (!shelf.exams.includes(exam)) shelf.exams.push(exam);
      }
    }
  }
  return out;
}

/** Every exam named anywhere in the course, for the "Focus on" filter. */
export function examsIn(tiles: QuizV2ConceptTile[]): string[] {
  const out: string[] = [];
  for (const tile of tiles) {
    for (const exam of tile.exams ?? []) {
      if (!out.includes(exam)) out.push(exam);
    }
  }
  return out;
}

/**
 * The concepts a search and a focus leave.
 *
 * Search matches the NAME and the unit, because "cell" should find the Cell
 * Division shelf's concepts as well as the ones with "cell" in their name —
 * a student searching by topic is usually searching by unit.
 */
export function filtered(
  tiles: QuizV2ConceptTile[],
  query: string,
  exam: string | null,
): QuizV2ConceptTile[] {
  const needle = query.trim().toLowerCase();
  return tiles.filter((tile) => {
    if (exam && !(tile.exams ?? []).includes(exam)) return false;
    if (!needle) return true;
    return (
      tile.name.toLowerCase().includes(needle) ||
      (tile.unit ?? "").toLowerCase().includes(needle)
    );
  });
}

/**
 * The line under a concept's name.
 *
 * Its tier, and the one thing about it worth acting on. The handoff writes
 * "Struggling · practiced yesterday"; we do not record when a concept was
 * last practised on a tile, so this says what we DO know rather than
 * guessing at a date — a wrong date on a study screen is worse than none.
 */
export function statusLine(tile: QuizV2ConceptTile): string {
  const tier = TIER_LABEL[tierOf(tile.mastery)];
  const flag = flagOf(tile);
  if (!flag) return tier;
  if (flag.label === "Ready to learn") return flag.label;
  return `${tier} · ${flag.label}`;
}

/** Everything on a shelf, for its "Quiz unit" button. */
export function idsOf(shelf: Shelf): string[] {
  return shelf.tiles.map((t) => t.concept_id);
}

/** "1 concept", "4 concepts". */
export function conceptCount(n: number): string {
  return `${n} ${n === 1 ? "concept" : "concepts"}`;
}

export interface FocusOption {
  /** The exam's title, or null for "All material". */
  key: string | null;
  label: string;
  sub: string;
}

/**
 * The "Focus on" menu: everything, then each exam the course has.
 *
 * The prototype also prints each exam's date ("Fri, Nov 20"); the setup
 * payload carries titles only, so the line under an exam says how many
 * concepts it covers and nothing about when.
 */
export function focusOptions(tiles: QuizV2ConceptTile[]): FocusOption[] {
  return [
    { key: null, label: "All material", sub: "Every concept in the course" },
    ...examsIn(tiles).map((name) => ({
      key: name,
      label: name,
      sub: conceptCount(tiles.filter((t) => (t.exams ?? []).includes(name)).length),
    })),
  ];
}

/** The rows under the search box: concepts whose NAME matches, in course
 *  order. Units are left to the shelves below, which filter on them. */
export function nameMatches(
  tiles: QuizV2ConceptTile[],
  query: string,
  limit = 6,
): QuizV2ConceptTile[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return tiles.filter((t) => t.name.toLowerCase().includes(needle)).slice(0, limit);
}

/** "Midterm 2 and the Final": the line under a concept's detail. */
export function appearsOn(exams: string[]): string {
  const named = exams.map((e) => (/^final\b/i.test(e) ? `the ${e}` : e));
  if (named.length <= 1) return named.join("");
  return `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
}

/** What the course's graph says about one concept, when the screen has it. */
export interface BuilderDetail {
  /** One or two sentences from the learner model ("Where you stand"). */
  standing?: string;
  prerequisites?: { concept_id: string; name: string; mastery: number }[];
}

/** A course in the header's menu. */
export interface BuilderCourse {
  id: string;
  /** "BIO 201". */
  label: string;
  /** "Cell Biology". */
  name?: string;
  /** "Midterm 2 in 9 days". */
  exam?: string;
  /** The dot's colour, as any CSS colour. */
  color?: string;
}

export interface MapMark {
  tile: QuizV2ConceptTile;
  x: number;
  y: number;
}

export interface MapUnit {
  name: string;
  x: number;
  y: number;
  marks: MapMark[];
}

export interface MapLayout {
  width: number;
  height: number;
  units: MapUnit[];
}

const MAP_COLS = 4;
const MAP_STEP_X = 84;
const MAP_STEP_Y = 92;
const MAP_UNIT_W = MAP_COLS * MAP_STEP_X + 36;
const MAP_UNIT_HEAD = 44;
const MAP_PAD = 24;
const MAP_UNITS_PER_ROW = 3;

/**
 * The Map: one cluster per unit, three clusters to a row.
 *
 * The setup payload has no prerequisite edges and no graph positions, so
 * this is NOT the knowledge graph; it is the course's units laid out the
 * way the prototype draws the map's groups, and the marks are the same
 * ones the graph uses. Pure so the layout can be asserted.
 */
export function mapLayout(racks: Shelf[]): MapLayout {
  const units: MapUnit[] = [];
  let rowTop = MAP_PAD;
  let width = MAP_PAD * 2;
  for (let start = 0; start < racks.length; start += MAP_UNITS_PER_ROW) {
    const row = racks.slice(start, start + MAP_UNITS_PER_ROW);
    let rowHeight = 0;
    row.forEach((shelf, col) => {
      const x = MAP_PAD + col * MAP_UNIT_W;
      const marks = shelf.tiles.map((tile, i) => ({
        tile,
        x: x + 18 + (i % MAP_COLS) * MAP_STEP_X + MAP_STEP_X / 2,
        y: rowTop + MAP_UNIT_HEAD + Math.floor(i / MAP_COLS) * MAP_STEP_Y + MAP_STEP_Y / 2,
      }));
      units.push({ name: shelf.name, x, y: rowTop, marks });
      rowHeight = Math.max(
        rowHeight,
        MAP_UNIT_HEAD + Math.ceil(shelf.tiles.length / MAP_COLS) * MAP_STEP_Y,
      );
      width = Math.max(width, MAP_PAD * 2 + (col + 1) * MAP_UNIT_W);
    });
    rowTop += rowHeight + MAP_PAD;
  }
  return { width, height: Math.max(rowTop, MAP_PAD * 2), units };
}
