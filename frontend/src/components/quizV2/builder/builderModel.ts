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
