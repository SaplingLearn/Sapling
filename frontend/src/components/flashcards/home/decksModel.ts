/**
 * Pure derivations behind the Flashcards LIST: the decks its rows show, and
 * the example prompts and figures of Make cards.
 *
 * A DECK is what the list shows for something reviewable:
 *   - "due":  the cards due today, when due dates are tracked and some are due;
 *   - "all":  everything on the course's map, made for the student (not stored);
 *   - "set":  each saved set.
 * A deck is a list of concept NAMES (a set stores names; see flashcardsModel),
 * so two or more can be mixed by taking the union of their names.
 *
 * The list's rows (listModel.ts) say what a deck holds: its cards, its
 * concepts and how many are due.
 *
 * Playing a saved set generates cards for its concepts that have none, like
 * Start in the builder. The "all" deck never generates: one press would pay to
 * make cards for every concept of the course that has none.
 */
import type { FlashcardSet } from "@/lib/flashcardSetsApi";
import {
  OTHER_GROUP,
  categoriesFromChecklist,
  daysTo,
  roadmapGroups,
  type CategoryTopic,
  type Concept,
} from "../../study/studyModel";
import {
  resolveSet,
  setOptions,
  summarize,
  uniqueNames,
  type ExamRef,
  type HomeModel,
  YOUR_OWN,
  hasName,
  type MapColumn,
} from "./flashcardsModel";

// ── colour ───────────────────────────────────────────────────────────────────

/** The deck palettes the stylesheet defines (home.module.css, [data-palette]). */
export const PALETTES = ["green", "blue", "amber", "plum", "clay"] as const;
export type Palette = (typeof PALETTES)[number];
/** Olive: the map's "Your own" column. */
export const PALETTE_ALL: Palette = "green";

/** The colours saved sets take, in order. Olive is not one of them: it is
 *  the "everything" deck's, which sits beside the newest set. */
export const SET_PALETTES: Palette[] = ["blue", "amber", "plum", "clay"];

/** A column of the builder's map has a colour too: the units take the set
 *  colours left to right, and "Your own" is olive. */
export function columnPalette(label: string, index: number): Palette {
  return label === YOUR_OWN ? PALETTE_ALL : SET_PALETTES[index % SET_PALETTES.length];
}

/** How the selection divides over the map's columns, for the tray's bar: one
 *  entry per column with anything ticked, in the map's order. */
export function selectionMix(columns: MapColumn[], selected: string[]): { palette: Palette; label: string; count: number }[] {
  return columns
    .map((col, i) => ({
      palette: columnPalette(col.label, i),
      label: col.label,
      count: col.items.filter(item => hasName(selected, item.name)).length,
    }))
    .filter(part => part.count > 0);
}

// ── decks ────────────────────────────────────────────────────────────────────

export interface Deck {
  id: string;
  kind: "set" | "all" | "due";
  name: string;
  /** The set's exam, when it is for one. */
  tag: string | null;
  /** The concepts it reviews, as the map spells them. Empty for "due". */
  names: string[];
  /** The names Start may generate cards for when they have none. */
  generate: string[];
  cards: number;
  /** The saved set behind a "set" deck. */
  set: FlashcardSet | null;
  onlyDue: boolean;
  shuffle: boolean;
}

export const ALL_DECK_ID = "auto:all";
export const DUE_DECK_ID = "auto:due";

/** The decks of the list, in order: due, everything, then the saved sets. */
export function buildDecks(input: {
  /** null: the list could not be read. */
  sets: FlashcardSet[] | null;
  model: HomeModel;
  exams: ExamRef[];
  courseLabel: string;
}): Deck[] {
  const { sets, model, exams, courseLabel } = input;
  const decks: Deck[] = [];
  if (model.dueCards.length) {
    decks.push({
      id: DUE_DECK_ID, kind: "due", name: "Due today", tag: null,
      names: [], generate: [], cards: model.dueCards.length,
      // #866 K53: in the server's review order, most at risk first (playDue)
      set: null, onlyDue: true, shuffle: false,
    });
  }
  const everything = model.columns.flatMap(col => col.items).filter(item => !item.custom).map(item => item.name);
  if (everything.length) {
    decks.push({
      id: ALL_DECK_ID, kind: "all", name: courseLabel ? `All of ${courseLabel}` : "All your cards", tag: null,
      names: everything, generate: [], cards: summarize(everything, model.index, false).cards,
      set: null, onlyDue: false, shuffle: true,
    });
  }
  for (const set of sets ?? []) {
    const names = resolveSet(set.concepts, model.columns).names;
    const options = setOptions(set);
    const exam = exams.find(e => e.id === set.exam_id) ?? null;
    decks.push({
      id: set.id, kind: "set", name: set.name, tag: exam?.title ?? null,
      names, generate: names, cards: summarize(names, model.index, false).cards, set,
      onlyDue: options.onlyDue && model.index.showDue, shuffle: options.shuffle,
    });
  }
  return decks;
}

/** A deck that can be ticked to mix with others: one made of concepts. */
export const mixable = (deck: Deck) => deck.kind !== "due";

/** What ticked decks come to together: the union of their concepts (in the
 *  order first met), which of those Start may generate for, and the cards. */
export function mixOf(ticked: Deck[], model: HomeModel) {
  const names = uniqueNames(ticked.flatMap(deck => deck.names));
  const generate = uniqueNames(ticked.flatMap(deck => deck.generate));
  return { sets: ticked.length, names, generate, cards: summarize(names, model.index, false).cards };
}

/** Every name the student's saved sets hold: a card with no course whose topic
 *  is one of these belongs to this course (see `cardsInCourse`). */
export const namesInSets = (sets: FlashcardSet[] | null): string[] =>
  uniqueNames((sets ?? []).flatMap(set => set.concepts.filter((c): c is string => typeof c === "string")));

// ── the hero ─────────────────────────────────────────────────────────────────

/** The next exam still ahead (today counts), or null. `exams` is by date. */
export const nextExam = (exams: ExamRef[], today: Date): ExamRef | null =>
  exams.find(e => daysTo(e.iso, today) >= 0) ?? null;

/**
 * The map's first UNIT column, when its columns are the course's own units
 * (the outline's categories) and not the hub's fallback layers: a concept's
 * column is then the category the outline gives it.
 */
export function firstUnit(concepts: Concept[], outline: CategoryTopic[]): string | null {
  const categories = categoriesFromChecklist(outline);
  const units = new Set(concepts.filter(c => categories.get(c.id) === c.group).map(c => c.group));
  return roadmapGroups(concepts).find(label => label !== OTHER_GROUP && units.has(label)) ?? null;
}

/** The hero's "Try" chips, built from what the course really has. At most 4. */
export function examplePrompts(input: { exam: ExamRef | null; concepts: Concept[]; unit: string | null }): string[] {
  const { exam, concepts, unit } = input;
  const out: string[] = [];
  if (exam) out.push(`Everything on ${exam.title}`);
  if (concepts.some(c => c.st === "review")) out.push("What I'm struggling with");
  if (unit) out.push(`${unit} from scratch`);
  out.push("Just the basics");
  return out.slice(0, 4);
}
