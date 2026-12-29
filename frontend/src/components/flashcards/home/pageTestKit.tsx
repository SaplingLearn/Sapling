/**
 * Shared by the Flashcards page suites (FlashcardsList.test.tsx and
 * NewSetModal.test.tsx): the course fixture, the mocks' defaults and the
 * helpers that drive the page. Test-only: nothing in the app imports it.
 *
 * Each suite declares its own `vi.mock(...)` blocks (they are hoisted per
 * file); this module then sees the same mocked modules the page does. The
 * list sits in the Study shell, so a suite mocks `next/navigation` with
 * `@/test-utils/mockNavigation` (the sidebar's course picker writes the URL)
 * and `@/lib/studyApi` (its daily goal).
 */
import React from "react";
import { vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  getCourses,
  getFlashcards,
  generateFlashcards,
  getDocuments,
  getGraph,
  getAllAssignments,
  type EnrolledCourse,
} from "@/lib/api";
import {
  listFlashcardSets,
  createFlashcardSet,
  updateFlashcardSet,
  deleteFlashcardSet,
  suggestFlashcardSet,
  type FlashcardSet,
  type FlashcardSetSuggestion,
} from "@/lib/flashcardSetsApi";
import { getStudyDaily } from "@/lib/studyApi";
import { getTopicChecklist, type TopicChecklist } from "@/lib/topicChecklistApi";
import { Flashcards } from "../../screens/Flashcards";
import { ToastProvider } from "../../ToastProvider";

export const mocks = {
  courses: vi.mocked(getCourses),
  cards: vi.mocked(getFlashcards),
  generate: vi.mocked(generateFlashcards),
  graph: vi.mocked(getGraph),
  assignments: vi.mocked(getAllAssignments),
  checklist: vi.mocked(getTopicChecklist),
  sets: vi.mocked(listFlashcardSets),
  create: vi.mocked(createFlashcardSet),
  update: vi.mocked(updateFlashcardSet),
  remove: vi.mocked(deleteFlashcardSet),
  suggest: vi.mocked(suggestFlashcardSet),
};

// ── fixtures ──────────────────────────────────────────────────────────────

export const NOW = new Date("2026-11-12T12:00:00Z");
export const PAST = "2026-11-11T09:00:00Z";
export const FUTURE = "2026-11-20T09:00:00Z";

export const COURSE: EnrolledCourse = {
  enrollment_id: "enr-c1", course_id: "c1", course_code: "CS101", course_name: "Intro to CS",
  school: "BU", department: "CS", color: null, nickname: null, node_count: 0,
  enrolled_at: "2026-09-01", term: "Fall 2026",
};

export const node = (id: string, name: string, tier: string, score = 0, course = "c1") =>
  ({ id, course_id: course, concept_name: name, mastery_tier: tier, mastery_score: score });

// No usable outline categories, so the dialog's units are the hub's layers:
// Foundations = Pointers, Sorting, Trees, Variables; Core Methods = Recursion.
export const NODES = [
  node("n1", "Variables", "mastered", 0.9),
  node("n2", "Recursion", "struggling", 0.2),
  node("n3", "Sorting", "unexplored"),
  node("n4", "Pointers", "learning", 0.5),
  node("n5", "Trees", "unexplored"),
  node("n9", "Limits", "learning", 0.5, "c2"),
];
export const EDGES = [{ source: "n1", target: "n2", relationship_type: "prerequisite" }];

export type TestCard = { id: string; topic: string; front: string; back: string; course_id: string | null; due_at?: string | null; last_reviewed_at?: string | null };
export const card = (id: string, topic: string, extra: Partial<TestCard> = {}): TestCard =>
  ({ id, topic, front: `Q-${id}`, back: `A-${id}`, course_id: "c1", ...extra });

/** Five cards in the course (two of them due), one in another course. */
export const CARDS: TestCard[] = [
  card("v1", "Variables", { due_at: PAST }),
  card("v2", "Variables", { due_at: FUTURE }),
  card("r1", "Recursion", { due_at: PAST }),
  card("p1", "Pointers"),
  card("d1", "CS Basics"),
  card("x1", "Recursion", { course_id: "c2", due_at: PAST }),
];
/** The same cards with due dates not tracked (how the data is today). */
export const CARDS_NO_DUE = CARDS.map(c => ({ ...c, due_at: null }));

export const EXAM = { id: "e1", user_id: "u1", title: "Midterm 2", due_date: "2026-11-21", assignment_type: "exam", course_id: "c1" };
export const OUTLINE = [
  { id: "t1", name: "Recursion", parent_id: null, node_id: "n2", assessments: [{ id: "e1" }] },
  { id: "t2", name: "Sorting", parent_id: null, node_id: "n3", assessments: [{ id: "e1" }] },
];

export const savedSet = (over: Partial<FlashcardSet> = {}): FlashcardSet => ({
  id: "s1", name: "Midterm crunch", course_id: "c1", concepts: ["Variables", "Recursion", "Graphs"],
  options: { only_due: true, shuffle: false }, exam_id: "e1",
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", ...over,
});
export const POINTERS_SET = savedSet({ id: "s2", name: "Pointers only", concepts: ["Pointers"], options: { only_due: false, shuffle: true }, exam_id: null });

export const suggestion = (over: Partial<FlashcardSetSuggestion> = {}): FlashcardSetSuggestion => ({
  name: "Midterm: pointers and recursion",
  concepts: [
    { name: "pointers", course_id: "c1", source: "named", confidence: 1 },
    { name: "Recursion", course_id: "c1", source: "named", confidence: 1 },
    { name: "Dynamic Programming", course_id: "c1", source: "model", confidence: 0.6 },
  ],
  considered: 5,
  backend: "function",
  ...over,
});

export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export const generated = (cards: TestCard[]) => ({ flashcards: cards, context_used: { documents_found: 1, weak_concepts_found: 0 } });

// ── harness ───────────────────────────────────────────────────────────────

/** The URL the page reads on mount, and the live one `start` is consumed from. */
export function arriveAt(qs: string) {
  window.history.replaceState(null, "", qs ? `/flashcards?${qs}` : "/flashcards");
}

/** Every mock back to the fixture course. Call in `beforeEach`. */
export function resetMocks() {
  vi.resetAllMocks();
  arriveAt("");
  // A review left open by the last test is not this one's to come back to.
  window.sessionStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.courses.mockResolvedValue({ courses: [COURSE] });
  mocks.cards.mockResolvedValue({ flashcards: CARDS });
  mocks.graph.mockResolvedValue({ nodes: NODES, edges: EDGES, stats: {} });
  mocks.assignments.mockResolvedValue({ assignments: [EXAM] });
  mocks.checklist.mockResolvedValue({ topics: OUTLINE } as unknown as TopicChecklist);
  mocks.sets.mockResolvedValue({ sets: [] });
  vi.mocked(getDocuments).mockResolvedValue({ documents: [] });
  vi.mocked(getStudyDaily).mockResolvedValue({ goal_minutes: 30, today: "2026-11-12", days: [] });
}

export function renderPage() {
  return render(
    <ToastProvider>
      <Flashcards now={NOW} random={() => 0} />
    </ToastProvider>,
  );
}

// ── the list ──────────────────────────────────────────────────────────────

/** A card of "Your sets" (the "All of" deck is `auto:all`). */
export const deck = (id: string) => screen.getByTestId(`flashcards-deck-${id}`);
/** One of a card's figures: its cards, concepts, due cards or minutes. */
export const figure = (id: string, kind: "cards" | "concepts" | "due" | "minutes") =>
  screen.queryByTestId(`flashcards-deck-${kind}-${id}`)?.querySelector("dd")?.textContent;
export const homeStatus = () => screen.getByTestId("flashcards-home-status").textContent;
/** The header's line after the title: "CS101 · 5 cards". */
export const listMeta = () => screen.getByTestId("study-list-meta").textContent;
/** The green block. */
export const dueBlock = () => screen.getByTestId("flashcards-due");

/** Opens a row's "..." menu (Radix opens on pointer down). A menu that just
 *  closed hands focus back to its button a moment later; that would close
 *  this one as a focus outside it, so that moment passes first. */
export async function openDeckMenu(id: string) {
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  fireEvent.pointerDown(screen.getByTestId(`flashcards-deck-menu-${id}`), { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
}

/** Opens a saved set in the dialog: "Edit set" in its card's menu. */
export async function editSet(name: string) {
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  fireEvent.pointerDown(await screen.findByRole("button", { name: `More for ${name}` }), { button: 0, ctrlKey: false });
  fireEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Edit set" }));
}

/** Ticks (or unticks) a deck for the mix bar, from its menu. */
export async function tickDeck(id: string) {
  const menu = await openDeckMenu(id);
  fireEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Study with other sets" }));
}

/** The list is up: every read it waits on has answered. */
export async function home() {
  renderPage();
  await screen.findByTestId("flashcards-home-status");
  return userEvent.setup();
}

// ── the set dialog ────────────────────────────────────────────────────────

export const tile = (name: string) => screen.getByRole("checkbox", { name: new RegExp(`^${name}`) });
export const findTile = (name: string) => screen.findByRole("checkbox", { name: new RegExp(`^${name}`) });
export const selection = () => screen.getByTestId("flashcards-selection").textContent;
/** "Your own": decks that are not concepts, and added concepts. */
export const ownColumn = () => screen.getByRole("region", { name: "Your own" });
/** The ticked concepts' names, in the map's order. */
export const ticked = () =>
  screen.queryAllByRole("checkbox", { checked: true })
    .filter(box => !box.getAttribute("aria-label"))
    .map(box => box.querySelector("span[title]")?.textContent);
/** The dialog's two buttons: keep it for later, and make it and practise. */
export const keepButton = () => screen.getByTestId("flashcards-set-save");
export const goButton = () => screen.getByTestId("flashcards-set-go");
export const dialogStatus = () => screen.getByTestId("flashcards-set-status").textContent;
export const setName = () => screen.getByRole("textbox", { name: "Set name" });

/** Opens "New flashcard set" from the green block. */
export async function newSet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(dueBlock()).getByRole("button", { name: "New flashcard set" }));
  return screen.findByRole("dialog", { name: "New flashcard set" });
}

/** The dialog, opened from the list, with every concept unticked. */
export async function builder() {
  const user = await home();
  await newSet(user);
  await findTile("Variables");
  await user.click(screen.getByRole("button", { name: "None" }));
  return user;
}

/** The server keeps whatever set it is sent, as `id`. */
export function savesAs(id: string) {
  mocks.create.mockImplementation(async (_user, body) => ({ set: savedSet({ ...body, id } as Partial<FlashcardSet>) }));
}
