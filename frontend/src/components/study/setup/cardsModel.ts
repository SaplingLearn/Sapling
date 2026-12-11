/**
 * The Study hub's Flashcards setup, as pure rules (setup/cards.tsx wires them
 * to the hub; CardsSetupDialog.tsx is the Change dialog).
 *
 * The settings are a Flashcards page DRAFT that can be kept between visits
 * (flashcards/home/flashcardsModel.ts `Draft`): concept NAMES (what a card's
 * topic, a saved set and the page's `concepts=` link all carry), the options a
 * review starts with, and the saved set the pick came from. `concepts: null`
 * is "the hub's scope": the selected exam's concepts, else every concept of
 * the course, read when Start is pressed, so a default follows the exam the
 * hub has selected.
 *
 * Start goes to the Flashcards page's starting link (`flashcardsHref` with
 * `start`), which generates what is missing one concept at a time (progress,
 * the crisis screen, the integrity notice, a 429 that stops) and opens the
 * review: the hub runs none of that itself. Before it goes, Start refuses
 * what would only land on "nothing to review" (`startProblem`).
 *
 * Copy (owner's Tutor-plans rule): nothing new here says "due" or counts
 * days. Cards waiting for review are "to review".
 */
import { SET_NAME_MAX } from "@/lib/flashcardSetsApi";
import { flashcardsHref } from "@/lib/toolHrefs";
import { conceptsForCourse, type Concept } from "../../study/studyModel";
import {
  PER_CONCEPT,
  countsFor,
  emptyDraft,
  emptyDeckReason,
  hasName,
  homeModel,
  normName,
  orderNames,
  plural,
  sameNames,
  uniqueNames,
  validConceptName,
  withNames,
  type Card,
  type Draft,
  type HomeModel,
  type MapColumn,
  type PerConcept,
} from "../../flashcards/home/flashcardsModel";
import type { SetupChip, ToolContext } from "./types";

export interface CardsSettings {
  /** Concept names, in the map's order; null: the hub's scope. */
  concepts: string[] | null;
  /** Names among `concepts` that are not on the course map (the student's
   *  own, or a set's): kept on purpose, so they may be generated for. */
  custom: string[];
  /** Only the cards waiting for review; never generates. */
  onlyDue: boolean;
  shuffle: boolean;
  /** New cards per concept that has none. */
  perConcept: PerConcept;
  /** The saved set this pick was loaded from or saved as. */
  setId: string | null;
  /** The set's name (what the review is called); "" for none. */
  name: string;
  /** The exam a set saved from this pick is for. */
  examId: string | null;
}

export const CARDS_DEFAULTS: CardsSettings = {
  concepts: null,
  custom: [],
  onlyDue: false,
  shuffle: true,
  perConcept: 5,
  setId: null,
  name: "",
  examId: null,
};

const names = (raw: unknown): string[] =>
  (Array.isArray(raw) ? uniqueNames(raw.map(validConceptName).filter((n): n is string => !!n)) : []);

const idOrNull = (raw: unknown): string | null => (typeof raw === "string" && raw ? raw : null);

/** What was kept, as settings; null when it is not settings at all. A concept
 *  that is gone from the course is dropped when the pick is read
 *  (`pickNames`), since only then is the map known. */
export function normalizeCards(saved: unknown): CardsSettings | null {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  const v = saved as Record<string, unknown>;
  const concepts = Array.isArray(v.concepts) ? names(v.concepts) : null;
  return {
    concepts: concepts?.length ? concepts : null,
    custom: names(v.custom),
    onlyDue: v.onlyDue === true,
    shuffle: v.shuffle !== false,
    perConcept: PER_CONCEPT.includes(v.perConcept as PerConcept) ? (v.perConcept as PerConcept) : CARDS_DEFAULTS.perConcept,
    setId: idOrNull(v.setId),
    name: typeof v.name === "string" ? v.name.trim().slice(0, SET_NAME_MAX) : "",
    examId: idOrNull(v.examId),
  };
}

// ── what the settings come to on this course ─────────────────────────────────

/** What a Flashcards setup knows about the course: its concepts (the hub's
 *  roadmap) and the cards placed on them. */
export interface CardsData {
  concepts: Concept[];
  model: HomeModel;
}

/** Builds `CardsData` from the reads the hub and the page share. */
export function cardsData(input: {
  nodes: unknown[];
  edges: unknown[];
  cards: Card[];
  courseId: string;
  courseName?: string | null;
  custom?: string[];
  now: Date;
  categories?: Map<string, string>;
}): CardsData {
  const concepts = conceptsForCourse(input.nodes, input.edges, input.courseId, input.now, input.categories);
  const model = homeModel({
    cards: input.cards, courseId: input.courseId, courseName: input.courseName,
    concepts, custom: input.custom ?? [], now: input.now.getTime(),
  });
  return { concepts, model };
}

/** The hub's scope as names: the exam's concepts in the hub's order, else
 *  every concept of the course. */
export function scopeNames(ctx: Pick<ToolContext, "scopeConceptIds">, concepts: Pick<Concept, "id" | "name">[]): string[] {
  const byId = new Map(concepts.map(c => [c.id, c.name]));
  const scoped = ctx.scopeConceptIds.map(id => byId.get(id)).filter((n): n is string => !!n);
  return uniqueNames(scoped.length ? scoped : concepts.map(c => c.name));
}

/** The names a pick holds now, under the map's spelling: what the map shows
 *  (a concept, or a deck of the student's own), and the names the settings
 *  keep on purpose. Anything else is gone from the course and left out. */
export function pickNames(settings: CardsSettings, ctx: Pick<ToolContext, "scopeConceptIds">, data: CardsData): string[] {
  if (!settings.concepts) return scopeNames(ctx, data.concepts);
  const shown = new Map<string, string>();
  for (const col of data.model.columns) for (const item of col.items) shown.set(normName(item.name), item.name);
  const out: string[] = [];
  for (const name of settings.concepts) {
    const hit = shown.get(normName(name)) ?? (hasName(settings.custom, name) ? name : null);
    if (hit) out.push(hit);
  }
  return orderNames(uniqueNames(out), data.model.columns);
}

/** What one Start of a pick would hold. */
export interface PickSummary {
  names: string[];
  /** "Only what's due", when due dates are tracked at all. */
  onlyDue: boolean;
  /** Cards it reviews now. */
  cards: number;
  /** Of those, the cards waiting for review (0 when not tracked). */
  waiting: number;
  /** Names with no cards; Start generates for them unless `onlyDue`. */
  missing: string[];
  /** About how many new cards Start writes first. */
  fresh: number;
}

export function summarizePick(picked: string[], options: Pick<CardsSettings, "onlyDue" | "perConcept">, model: HomeModel): PickSummary {
  const onlyDue = model.index.showDue && options.onlyDue;
  let all = 0;
  let waiting = 0;
  const missing: string[] = [];
  for (const name of picked) {
    const n = countsFor(model.index, name);
    all += n.cards;
    waiting += n.due;
    if (!n.cards) missing.push(name);
  }
  return {
    names: picked,
    onlyDue,
    cards: onlyDue ? waiting : all,
    waiting,
    missing,
    fresh: onlyDue ? 0 : missing.length * options.perConcept,
  };
}

/** Why Start would only end on "nothing to review", or null when it would not. */
export function startProblem(summary: PickSummary): string | null {
  if (!summary.names.length) return "Pick at least one concept to practice.";
  if (summary.onlyDue && !summary.cards) return emptyDeckReason(true, false);
  return null;
}

/** What the review is called: a set's name, the one concept, or how many. */
export function pickTitle(settings: Pick<CardsSettings, "name">, picked: string[]): string {
  const name = settings.name.trim();
  if (name) return name;
  return picked.length === 1 ? picked[0] : plural(picked.length, "concept");
}

/** The Flashcards page's starting link for a pick. */
export function cardsStartHref(courseId: string, settings: CardsSettings, summary: PickSummary): string {
  return flashcardsHref(courseId, summary.names, {
    start: true,
    onlyDue: summary.onlyDue,
    shuffle: settings.shuffle,
    perConcept: settings.perConcept,
    title: settings.name,
  });
}

// ── the bar ──────────────────────────────────────────────────────────────────

/** The bar's chips. `data` null (the hub's reads are not in yet): the chips
 *  say what the settings are, without counts. */
export function cardsChips(settings: CardsSettings, ctx: Pick<ToolContext, "exam" | "courseLabel" | "scopeConceptIds">, data: CardsData | null): SetupChip[] {
  const chips: SetupChip[] = [];
  const scope = ctx.exam?.title || (ctx.courseLabel ? `All of ${ctx.courseLabel}` : "All concepts");
  const picked = data ? pickNames(settings, ctx, data) : settings.concepts;
  const what = settings.name.trim() || (settings.concepts === null ? scope : plural(picked?.length ?? 0, "concept"));
  chips.push({ key: "concepts", label: what });
  const summary = data && picked ? summarizePick(picked, settings, data.model) : null;
  if (summary) chips.push({ key: "count", label: summary.onlyDue ? `${summary.cards} to review` : plural(summary.cards, "card") });
  else if (settings.onlyDue) chips.push({ key: "count", label: "Reviews only" });
  chips.push({ key: "order", label: settings.shuffle ? "Shuffled" : "In order" });
  const generates = summary ? summary.fresh > 0 : !settings.onlyDue;
  if (generates) chips.push({ key: "new", label: `${settings.perConcept} new per concept` });
  return chips;
}

/** The design's one label, whatever the options. */
export const cardsStartLabel = (): string => "Start flashcards";

// ── the dialog's draft ───────────────────────────────────────────────────────

/** The draft the dialog opens on. A pick that follows the hub's scope ticks
 *  that scope, and a set saved from it is for the hub's exam. */
export function draftFromSettings(settings: CardsSettings, picked: string[], exam: ToolContext["exam"]): Draft {
  return {
    ...emptyDraft(),
    selected: picked,
    custom: withNames([], settings.custom),
    onlyDue: settings.onlyDue,
    shuffle: settings.shuffle,
    perConcept: settings.perConcept,
    name: settings.name,
    givenName: settings.name || null,
    setId: settings.setId,
    examId: settings.examId ?? (settings.concepts === null ? exam?.id ?? null : null),
  };
}

/** The settings a draft keeps. A selection that is exactly the hub's scope,
 *  and not a saved set, stays "the scope" so it follows the hub's exam. */
export function settingsFromDraft(draft: Draft, scope: string[], columns: MapColumn[]): CardsSettings {
  const followsScope = !draft.setId && !draft.name.trim() && sameNames(draft.selected, scope);
  const shown = new Set(columns.flatMap(col => col.items.filter(item => !item.custom).map(item => normName(item.name))));
  return {
    concepts: followsScope || !draft.selected.length ? null : orderNames(draft.selected, columns),
    custom: draft.selected.filter(name => !shown.has(normName(name))),
    onlyDue: draft.onlyDue,
    shuffle: draft.shuffle,
    perConcept: draft.perConcept,
    setId: draft.setId,
    name: draft.name.trim().slice(0, SET_NAME_MAX),
    examId: draft.examId,
  };
}

/** The dialog's footer: the session's size, and what Start does first. */
export function footLine(summary: PickSummary): string {
  const problem = startProblem(summary);
  if (problem) return problem;
  const total = summary.cards + summary.fresh;
  return `${plural(total, "card")} · ${summary.fresh ? `${summary.fresh} new ones get written first` : "ready now"}`;
}

/** Under "New cards per concept": who they are made for. */
export function newCardsNote(summary: PickSummary): string {
  if (summary.onlyDue) return "None are written while you review only";
  const bare = summary.missing.length;
  return bare ? `Made for the ${bare} with no cards` : "Every pick has cards";
}

/** Where Start goes for these settings, or why it goes nowhere. With no data
 *  yet, a pick of named concepts still starts (the page checks it), and the
 *  hub's scope opens the course's Flashcards list. */
export function cardsStartFor(
  settings: CardsSettings,
  ctx: Pick<ToolContext, "courseId" | "scopeConceptIds">,
  data: CardsData | null,
): { href: string } | { error: string } {
  if (!data) {
    if (!settings.concepts) return { href: flashcardsHref(ctx.courseId) };
    const blind: PickSummary = { names: settings.concepts, onlyDue: settings.onlyDue, cards: 0, waiting: 0, missing: [], fresh: 0 };
    return { href: cardsStartHref(ctx.courseId, settings, blind) };
  }
  const summary = summarizePick(pickNames(settings, ctx, data), settings, data.model);
  const problem = startProblem(summary);
  return problem ? { error: problem } : { href: cardsStartHref(ctx.courseId, settings, summary) };
}
