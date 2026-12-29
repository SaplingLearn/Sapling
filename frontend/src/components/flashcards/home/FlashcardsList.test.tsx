// @vitest-environment jsdom
/**
 * The Flashcards LIST page, through the page: the header (title, meta,
 * Import), the green "due now" block, "Your sets" and "Other courses" (cards,
 * their menus, the mix bar, search, sort and Due), the Study sidebar's course
 * picker and the Study hub's deep links.
 *
 * The dialog that makes and edits sets is pinned in NewSetModal.test.tsx; the
 * pure rules are in listModel.test.ts, newSetModel.test.ts, decksModel.test.ts
 * and flashcardsModel.test.ts.
 */

import { clearReadCache } from "@/lib/readCache";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, cleanup, waitFor, within, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));

vi.mock("@/lib/useIsMobile", () => ({
  useIsMobile: () => false,
}));

// The student's nav flags (#620): nothing hidden unless a spec says so.
const flagState = vi.hoisted(() => ({ flags: {} as Record<string, string>, ready: true }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => flagState, useFlag: (k: string) => flagState.flags[k] ?? "off" }));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

vi.mock("@/components/flashcards/FlashcardImportModal", () => ({
  FlashcardImportModal: (p: { open: boolean; defaultCourseId?: string }) =>
    (p.open ? <div role="dialog" aria-label="Import flashcards">{p.defaultCourseId}</div> : null),
}));

vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(),
  getFlashcards: vi.fn(),
  generateFlashcards: vi.fn(),
  rateFlashcard: vi.fn(),
  deleteFlashcard: vi.fn(),
  getDocuments: vi.fn(),
  getGraph: vi.fn(),
  getAllAssignments: vi.fn(),
}));

vi.mock("@/lib/topicChecklistApi", () => ({
  getTopicChecklist: vi.fn(),
  refreshTopicChecklist: vi.fn(),
}));

vi.mock("@/lib/studyApi", () => ({
  getStudyDaily: vi.fn(),
  setStudyDailyGoal: vi.fn(),
  getStudyNext: vi.fn(),
}));

// The real module's constants (the description's length limits) with every
// call mocked.
vi.mock("@/lib/flashcardSetsApi", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/flashcardSetsApi")>()),
  listFlashcardSets: vi.fn(),
  createFlashcardSet: vi.fn(),
  updateFlashcardSet: vi.fn(),
  deleteFlashcardSet: vi.fn(),
  suggestFlashcardSet: vi.fn(),
}));

import crisisFixture from "@/test-utils/crisisSupport.json";
import { nav } from "@/test-utils/mockNavigation";
import type { getGraph } from "@/lib/api";
import {
  CARDS,
  CARDS_NO_DUE,
  COURSE,
  EDGES,
  NODES,
  NOW,
  POINTERS_SET,
  arriveAt,
  card,
  deck,
  deferred,
  dueBlock,
  figure,
  findTile,
  generated,
  home,
  homeStatus,
  listMeta,
  mocks,
  openDeckMenu,
  renderPage,
  resetMocks,
  savedSet,
  setName,
  keepButton,
  newSet,
  tickDeck,
  ticked,
} from "./pageTestKit";

beforeEach(() => {
  resetMocks();
  flagState.flags = {};
  nav.search = null;
});

afterEach(() => {
  cleanup();
  arriveAt("");
  vi.restoreAllMocks();
});

const VARS_SET = savedSet({ id: "s3", name: "Vars and recursion", concepts: ["Variables", "Recursion"], options: { only_due: false, shuffle: true }, exam_id: null });
/** The cards' ids in list order (a card is the list item; its parts have testids of their own). */
const deckIds = () => [...document.querySelectorAll("li[data-testid^='flashcards-deck-']")].map(el => el.getAttribute("data-testid")!.replace("flashcards-deck-", ""));
const mixBar = () => screen.queryByTestId("flashcards-mix");
const homeStatusOrNull = () => screen.queryByTestId("flashcards-home-status");
const dueChips = () =>
  within(dueBlock()).getAllByRole("listitem").map(li => li.querySelector("span[title]")?.textContent);
/** The list is back (after a review). */
const backOnList = () => screen.findByTestId("flashcards-due");
/** NOW's local day, `back` days earlier, at `hour`. */
const daysAgo = (back: number, hour = 10) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - back, hour);

// ── the page ──────────────────────────────────────────────────────────────

describe("Flashcards list: the page", () => {
  it("is a Study list page: the sidebar, the title and its meta, the green block and the sets", async () => {
    await home();

    expect(screen.getByRole("heading", { level: 1, name: "Study" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Flashcards" })).toBeTruthy();
    // Five cards in this course (the sixth is another course's).
    expect(listMeta()).toBe("CS101 · 5 cards");
    expect(screen.getByTestId("study-list-back").getAttribute("href")).toBe("/study?course=c1");
    expect(screen.getByRole("region", { name: "Cards due" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your sets" })).toBeTruthy();
    // No card and no dialog until asked.
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Import is in the header and opens on the page's course", async () => {
    const user = await home();
    expect(screen.queryByRole("button", { name: /generate cards/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Import/ }));
    expect(screen.getByRole("dialog", { name: "Import flashcards" }).textContent).toBe("c1");
  });

  it("opened from the Tutor, the header offers the way back there", async () => {
    arriveAt(`course=c1&return=${encodeURIComponent("/learn?course=c1")}`);
    renderPage();
    await screen.findByTestId("flashcards-home-status");
    expect(screen.getByRole("link", { name: "Back to Tutor" }).getAttribute("href")).toBe("/learn?course=c1");
  });

  it("the sidebar's course picker moves the page to that course and drops a selection meant for the last one", async () => {
    const other = { ...COURSE, enrollment_id: "enr-c0", course_id: "c0", course_code: "MA123", course_name: "Calculus" };
    mocks.courses.mockResolvedValue({ courses: [COURSE, other] });
    arriveAt("course=c1&concepts=Variables");
    renderPage();
    const user = userEvent.setup();
    // `concepts=` without `start` opened the dialog: close it first.
    await findTile("Variables");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: /^Course, CS101/ }));
    await user.click(screen.getByRole("option", { name: /MA123/ }));

    expect(await screen.findByText(/No concepts for this course yet/)).toBeTruthy();
    const url = new URLSearchParams(window.location.search);
    expect(url.get("course")).toBe("c0");
    expect(url.has("concepts")).toBe(false);
    await waitFor(() => expect(mocks.sets).toHaveBeenCalledWith("u1", "c0"));
  });
});

// ── the green block ───────────────────────────────────────────────────────

describe("Flashcards list: the cards due", () => {
  it("says how many are due, about how long, from what, and their concepts; Review cards plays them", async () => {
    const user = await home();
    const block = within(dueBlock());

    expect(block.getByText("Due now · reschedules cards, does not move mastery")).toBeTruthy();
    // v1 and r1; x1 is due too, but in another course.
    expect(block.getByRole("heading", { name: "2 cards to review" })).toBeTruthy();
    expect(block.getByText("About 1 minute, from All of CS101.")).toBeTruthy();
    expect(dueChips()).toEqual(["Variables", "Recursion"]);

    await user.click(block.getByRole("button", { name: "Review cards" }));
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Due today");
    expect(mocks.generate).not.toHaveBeenCalled();

    // Its way back is the list.
    await user.click(screen.getByRole("button", { name: "All sets" }));
    expect(await backOnList()).toBeTruthy();
  });

  it("plays the due cards in the server's review order, never shuffled (#866 K53)", { timeout: 20_000 }, async () => {
    // GET /api/flashcards lists the due cards first, most at risk first (FSRS
    // order): here r1 before v1. Stopping partway must leave the least urgent.
    mocks.cards.mockResolvedValue({ flashcards: [CARDS[2], CARDS[0], CARDS[1], CARDS[3], CARDS[4]] });
    const user = await home();
    expect(dueChips()).toEqual(["Recursion", "Variables"]);
    await user.click(screen.getByRole("button", { name: "Review cards" }));
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    // The card's text renderer is loaded on demand: a cold import can take a while.
    await waitFor(() => expect(screen.getByTestId("flashcards-card").textContent).toContain("Q-r1"), { timeout: 15_000 });
  });

  it("more than three due concepts show three and how many more", async () => {
    const due = { due_at: "2026-11-11T09:00:00Z" };
    mocks.cards.mockResolvedValue({ flashcards: [
      card("a", "Variables", due), card("b", "Recursion", due), card("c", "Pointers", due),
      card("d", "Trees", due), card("e", "Sorting", due),
    ] });
    await home();
    expect(dueChips()).toEqual(["Variables", "Recursion", "Pointers"]);
    expect(screen.getByTestId("flashcards-due-rest").textContent).toBe("and 2 more concepts");
    expect(within(dueBlock()).getByText("About 3 minutes, from All of CS101.")).toBeTruthy();
  });

  it("with nothing due it says so, and Practice cards plays the whole course", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS.map(c => ({ ...c, due_at: "2026-11-20T09:00:00Z" })) });
    const user = await home();
    const block = within(dueBlock());
    expect(block.getByRole("heading", { name: "Nothing due" })).toBeTruthy();
    expect(block.getByText("Every card is up to date. Practice any time.")).toBeTruthy();
    expect(block.queryByRole("button", { name: "Review cards" })).toBeNull();

    // The course's least ready concepts, started ones first; Variables is ready.
    expect(dueChips()).toEqual(["Recursion", "Pointers", "Sorting"]);

    await user.click(block.getByRole("button", { name: "Practice cards" }));
    expect(await screen.findByText("Card 1 of 5")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("All of CS101");
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("with no due dates there is nothing due and no due figure anywhere", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
    mocks.sets.mockResolvedValue({ sets: [savedSet()] });
    await home();

    expect(within(dueBlock()).getByRole("heading", { name: "Nothing due" })).toBeTruthy();
    expect(within(dueBlock()).getByText("Cards are scheduled once you rate them in a review.")).toBeTruthy();
    expect(screen.queryByText(/\d+ due\b/i)).toBeNull();
    expect(deckIds()).toEqual(["auto:all", "s1"]);
    expect(figure("s1", "due")).toBeUndefined();
    expect(screen.queryByTestId("flashcards-due-only")).toBeNull();
  });

  it("a course with no cards and no concepts has nothing to practice", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    await home();
    expect(within(dueBlock()).getByText("No cards yet. Make some from your course material to start.")).toBeTruthy();
    expect(within(dueBlock()).getByRole("button", { name: "Practice cards" })).toBeDisabled();
    expect(within(dueBlock()).getByRole("button", { name: "New flashcard set" })).toBeEnabled();
  });
});

// ── the week ──────────────────────────────────────────────────────────────

describe("Flashcards list: cards reviewed", () => {
  it("says how many of the course's cards were reviewed over the last seven days", async () => {
    mocks.cards.mockResolvedValue({ flashcards: [
      card("v1", "Variables", { last_reviewed_at: daysAgo(6).toISOString() }),
      card("v2", "Variables", { last_reviewed_at: daysAgo(6, 15).toISOString() }),
      card("r1", "Recursion", { last_reviewed_at: daysAgo(3).toISOString() }),
      // A week and a day ago: not this week.
      card("p1", "Pointers", { last_reviewed_at: daysAgo(8).toISOString() }),
      // Another course's card.
      card("x1", "Recursion", { course_id: "c2", last_reviewed_at: daysAgo(1).toISOString() }),
    ] });
    await home();
    const since = daysAgo(3).toLocaleDateString("en-US", { weekday: "long" });
    expect(screen.getByTestId("flashcards-reviewed").textContent).toBe(`3 reviewed this week · none since ${since}`);
  });

  it("says so when nothing was reviewed this week", async () => {
    await home();
    expect(screen.getByTestId("flashcards-reviewed").textContent).toBe("None reviewed this week");
  });
});

// ── your sets ─────────────────────────────────────────────────────────────

describe("Flashcards list: your sets", () => {
  beforeEach(() => {
    // Due dates are not tracked here; the due counts have their own specs.
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
  });

  it("shows All of the course, then each saved set as a card: its figures, what it is for, its level, its class", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    await home();

    expect(deckIds()).toEqual(["auto:all", "s1", "s2"]);
    const all = within(deck("auto:all"));
    expect(all.getByRole("heading", { name: "All of CS101" })).toBeTruthy();
    expect(all.getByText("Everything")).toBeTruthy();
    // Five concepts and the "CS Basics" deck.
    expect([figure("auto:all", "cards"), figure("auto:all", "concepts"), figure("auto:all", "minutes")]).toEqual(["5", "6", "3"]);

    const midterm = within(deck("s1"));
    expect(midterm.getByRole("heading", { name: "Midterm crunch" })).toBeTruthy();
    // The exam it is for, and how it plays.
    expect(midterm.getByText("Midterm 2")).toBeTruthy();
    expect(midterm.getByText("In order")).toBeTruthy();
    expect([figure("s1", "cards"), figure("s1", "concepts")]).toEqual(["3", "3"]);
    // Its concepts by level, and the one to start with ("Graphs" is not the course's).
    expect(midterm.getByRole("img", { name: /^Concepts by level: 1 .+, 1 .+/ })).toBeTruthy();
    expect(midterm.getByText("Recursion")).toBeTruthy();
    expect(within(deck("s2")).getByText("Your set")).toBeTruthy();
    // Every part is a named control.
    expect(midterm.getByRole("button", { name: "Practice Midterm crunch" })).toBeTruthy();
    expect(midterm.getByRole("button", { name: "More for Midterm crunch" })).toBeTruthy();
  });

  it("a set's due cards are a figure on its card, and Due keeps the sets that have some", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS });
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    const user = await home();
    expect(["auto:all", "s1", "s2"].map(id => figure(id, "due"))).toEqual(["2", "2", "0"]);

    await user.click(screen.getByRole("button", { name: "Due" }));
    expect(screen.getByRole("button", { name: "Due" })).toHaveAttribute("aria-pressed", "true");
    expect(deckIds()).toEqual(["auto:all", "s1"]);
  });

  it("with nothing due, Due says so and gives the sets back", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS.map(c => ({ ...c, due_at: "2026-11-20T09:00:00Z" })) });
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    const user = await home();
    await user.click(screen.getByRole("button", { name: "Due" }));
    expect(screen.getByText("No set has cards due right now.")).toBeTruthy();
    expect(deckIds()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Show all sets" }));
    expect(deckIds()).toEqual(["auto:all", "s2"]);
  });

  it("search finds a set by its name, its exam or a concept in it", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    const user = await home();
    const search = screen.getByRole("searchbox", { name: "Search your flashcard sets" });
    const found = async (query: string) => {
      await user.clear(search);
      await user.type(search, query);
      return deckIds();
    };
    expect(await found("crunch")).toEqual(["s1"]);
    expect(await found("midterm 2")).toEqual(["s1"]);
    expect(await found("pointers")).toEqual(["auto:all", "s2"]);
    expect(await found("nothing like it")).toEqual([]);
    expect(screen.getByTestId("flashcards-no-match").textContent).toContain("nothing like it");
    expect(await found(" ")).toEqual(["auto:all", "s1", "s2"]);
  });

  it("sorts the saved sets: most recent first, by name, or most due; All of the course stays first", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS });
    mocks.sets.mockResolvedValue({ sets: [
      savedSet({ id: "s1", name: "Midterm crunch", updated_at: "2026-11-01T00:00:00Z" }),
      { ...POINTERS_SET, updated_at: "2026-11-05T00:00:00Z" },
      { ...VARS_SET, name: "A vars set", updated_at: "2026-11-03T00:00:00Z" },
    ] });
    const user = await home();
    expect(deckIds()).toEqual(["auto:all", "s2", "s3", "s1"]);

    const sortBy = async (label: string) => {
      fireEvent.pointerDown(screen.getByTestId("flashcards-sort"), { button: 0, ctrlKey: false });
      await user.click(await screen.findByRole("menuitemradio", { name: label }));
    };
    await sortBy("Name");
    expect(deckIds()).toEqual(["auto:all", "s3", "s1", "s2"]);
    await sortBy("Most due");
    // Midterm crunch and the vars set have two due each: the newer first.
    expect(deckIds()).toEqual(["auto:all", "s3", "s1", "s2"]);
  });

  it("Practice reviews the set's cards right away, and All sets comes back to the list", async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET, POINTERS_SET] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Practice Vars and recursion" }));

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Vars and recursion");
    expect(mocks.generate).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "All sets" }));
    await backOnList();
    expect(deck("s3")).toBeTruthy();
  });

  it("All of the course reviews what exists and never makes cards", async () => {
    const user = await home();
    // Sorting and Trees have no cards; one press must not pay to make a whole course's.
    await user.click(screen.getByRole("button", { name: "Practice All of CS101" }));
    expect(await screen.findByText("Card 1 of 5")).toBeTruthy();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("Practice makes cards for the set's concepts that have none first, and says which", async () => {
    const pending = deferred<ReturnType<typeof generated>>();
    mocks.generate.mockReturnValue(pending.promise);
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Pointers and sorting", concepts: ["Pointers", "Sorting"], options: { only_due: false, shuffle: true }, exam_id: null })] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Practice Pointers and sorting" }));

    await waitFor(() => expect(homeStatus()).toBe("Making cards for Sorting… 1 of 1"));
    expect(mocks.generate).toHaveBeenCalledWith("u1", "Sorting", 5, undefined, "c1");
    // Nothing else can be started meanwhile.
    await user.click(screen.getByRole("button", { name: "Practice All of CS101" }));
    expect(within(dueBlock()).getByRole("button", { name: "Practice cards" })).toBeDisabled();
    expect(screen.queryByText(/Card 1 of/)).toBeNull();

    const made = [card("g1", "Sorting", { course_id: null })];
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS_NO_DUE, ...made] });
    pending.resolve(generated(made));

    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Pointers and sorting");
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it("a Practice that ends with nothing to review stays on the list and says why", async () => {
    mocks.generate.mockRejectedValue(new Error("boom"));
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Just sorting", concepts: ["Sorting"], exam_id: null })] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Practice Just sorting" }));

    await waitFor(() => expect(homeStatus()).toMatch(/No cards could be made for this selection/));
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(screen.getByRole("button", { name: "Practice Just sorting" })).toBeTruthy();
  });

  it("a generation the crisis screen answered shows the card, makes nothing more and starts nothing", async () => {
    // docs/safety/crisis-support.md
    mocks.generate.mockResolvedValue({ flashcards: [], reply: "the card as text", crisis_support: crisisFixture } as never);
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Sorting and trees", concepts: ["Sorting", "Trees"], exam_id: null })] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Practice Sorting and trees" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent(crisisFixture.title);
    expect(mocks.generate).toHaveBeenCalledTimes(1); // the run stopped at the card
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(screen.queryByText(/No cards could be made/)).toBeNull();
    await user.click(screen.getByTestId("crisis-support-dismiss"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Practice Sorting and trees" })).toBeTruthy();
  });

  it("a concept whose name matched comes back with its cards and the card beside them: shown once, and the run goes on", async () => {
    // docs/safety/crisis-support.md: a graph concept's name is course
    // material, so the backend makes its cards and answers with the card
    // alongside (crisis_support_alongside) instead of blocking the Start.
    const sorting = [card("g1", "Sorting", { course_id: null })];
    const trees = [card("g2", "Trees", { course_id: null })];
    const beside = (made: unknown[]) =>
      ({ flashcards: made, crisis_support: crisisFixture, crisis_support_alongside: true }) as never;
    mocks.generate.mockResolvedValueOnce(beside(sorting)).mockResolvedValueOnce(beside(trees));
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Sorting and trees", concepts: ["Sorting", "Trees"], exam_id: null })] });
    const user = await home();
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS_NO_DUE, ...sorting, ...trees] });

    await user.click(screen.getByRole("button", { name: "Practice Sorting and trees" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent(crisisFixture.title);
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2)); // the run went on past the card
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy(); // and the review started
    expect(screen.getAllByTestId("crisis-support-card")).toHaveLength(1);
    await user.click(screen.getByTestId("crisis-support-dismiss"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); // shown once, not once per concept
  });

  it("a crisis answer for a later concept still brings in the cards already made for the earlier ones", async () => {
    // docs/safety/crisis-support.md: Sorting's cards were generated and saved
    // before the screen answered for Trees. They must reach the page (not be
    // made again on the next Start).
    const made = [card("g1", "Sorting", { course_id: null })];
    mocks.generate
      .mockResolvedValueOnce(generated(made))
      .mockResolvedValueOnce({ flashcards: [], reply: "the card as text", crisis_support: crisisFixture } as never)
      .mockResolvedValue(generated([]));
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Sorting and trees", concepts: ["Sorting", "Trees"], exam_id: null })] });
    const user = await home();
    const readsBefore = mocks.cards.mock.calls.length;
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS_NO_DUE, ...made] });

    await user.click(screen.getByRole("button", { name: "Practice Sorting and trees" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent(crisisFixture.title);
    expect(mocks.generate).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(mocks.cards).toHaveBeenCalledTimes(readsBefore + 1)); // the re-read
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    await user.click(screen.getByTestId("crisis-support-dismiss"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // The next Start asks only for the concept that still has none.
    await user.click(screen.getByRole("button", { name: "Practice Sorting and trees" }));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(3));
    expect(mocks.generate.mock.calls[2][1]).toBe("Trees");
  });

  it("Edit set in a card's menu opens the dialog with the set loaded", async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET] });
    const user = await home();

    await user.click(within(await openDeckMenu("s3")).getByRole("menuitem", { name: "Edit set" }));

    await findTile("Variables");
    expect(ticked()).toEqual(["Variables", "Recursion"]);
    expect(setName()).toHaveValue("Vars and recursion");
    expect(screen.getByRole("dialog", { name: "Edit flashcard set" })).toBeTruthy();
  });

  it("renames a set from its menu", async () => {
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    mocks.update.mockResolvedValue({ set: { ...POINTERS_SET, name: "Memory" } });
    const user = await home();

    await user.click(within(await openDeckMenu("s2")).getByRole("menuitem", { name: "Rename" }));
    const input = await screen.findByRole("textbox", { name: "Rename set" });
    await waitFor(() => expect(input).toHaveFocus());
    await user.clear(input);
    await user.type(input, "Memory{Enter}");

    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith("u1", "s2", { name: "Memory" }));
    expect(await within(deck("s2")).findByText("Memory")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Practice Memory" })).toBeTruthy();
  });

  it("a set write that answers after a course switch leaves the new course's list up", async () => {
    const other = { ...COURSE, enrollment_id: "enr-c0", course_id: "c0", course_code: "MA123", course_name: "Calculus" };
    mocks.courses.mockResolvedValue({ courses: [COURSE, other] });
    mocks.sets.mockImplementation(async (_user, courseId) => ({ sets: courseId === "c1" ? [POINTERS_SET] : [] }));
    const renamed = deferred<{ set: typeof POINTERS_SET }>();
    mocks.update.mockReturnValue(renamed.promise);
    const user = await home();

    await user.click(within(await openDeckMenu("s2")).getByRole("menuitem", { name: "Rename" }));
    const input = await screen.findByRole("textbox", { name: "Rename set" });
    await waitFor(() => expect(input).toHaveFocus());
    await user.clear(input);
    await user.type(input, "Memory{Enter}");
    await waitFor(() => expect(mocks.update).toHaveBeenCalled());

    // On to the other course (no concepts there), whose own list lands first.
    await user.click(screen.getByRole("button", { name: /^Course, CS101/ }));
    await user.click(screen.getByRole("option", { name: /MA123/ }));
    expect(await screen.findByText(/No concepts for this course yet/)).toBeTruthy();
    await waitFor(() => expect(mocks.sets).toHaveBeenCalledWith("u1", "c0"));

    await act(async () => { renamed.resolve({ set: { ...POINTERS_SET, name: "Memory" } }); });
    expect(screen.queryByTestId("flashcards-home-loading")).toBeNull();
    expect(screen.getByText(/No concepts for this course yet/)).toBeTruthy();
  });

  it("deletes a set only after a second, confirming press", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    mocks.remove.mockResolvedValue({ deleted: true });
    await home();
    await tickDeck("s2");
    expect(mixBar()).toBeTruthy();
    expect(within(deck("s2")).getByText("Selected")).toBeTruthy();

    const menu = await openDeckMenu("s2");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Delete" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Click again to delete" }));

    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("u1", "s2"));
    await waitFor(() => expect(screen.queryByTestId("flashcards-deck-s2")).toBeNull());
    expect(deck("s1")).toBeTruthy();
    // It was ticked: the mix bar goes with it.
    expect(mixBar()).toBeNull();
  });

  it("All of the course is not stored: its menu only mixes, and there is none with nothing to mix it with", async () => {
    await home();
    expect(screen.queryByRole("button", { name: "More for All of CS101" })).toBeNull();

    cleanup();
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    renderPage();
    await screen.findByTestId("flashcards-home-status");
    const menu = within(await openDeckMenu("auto:all"));
    expect(menu.getByRole("menuitemcheckbox", { name: "Study with other sets" })).toBeTruthy();
    expect(menu.queryByRole("menuitem")).toBeNull();
  });

  it("the last tile opens New flashcard set", async () => {
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    const user = await home();
    await user.click(screen.getByTestId("flashcards-new"));
    expect(await screen.findByRole("dialog", { name: "New flashcard set" })).toBeTruthy();
  });

  it("a set saved to review only what's due plays all its cards while due dates are not tracked", async () => {
    // `due_at` is null on every card: the option cannot be seen or changed, so
    // it must not turn the set's review into an empty one.
    mocks.sets.mockResolvedValue({ sets: [savedSet({ concepts: ["Variables", "Recursion"], options: { only_due: true, shuffle: false } })] });
    const user = await home();

    expect(deck("s1").textContent).not.toMatch(/due/i);
    await user.click(screen.getByRole("button", { name: "Practice Midterm crunch" }));

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(homeStatusOrNull()).toBeNull();
  });

  it("a set saved to review only what's due plays only that", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS });
    mocks.sets.mockResolvedValue({ sets: [savedSet()] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Practice Midterm crunch" }));

    // v1 and r1 are due; "Graphs" has no cards, and only-due never generates.
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(mocks.generate).not.toHaveBeenCalled();
  });
});

// ── other courses ─────────────────────────────────────────────────────────

describe("Flashcards list: other courses", () => {
  const OTHER = { ...COURSE, enrollment_id: "enr-c2", course_id: "c2", course_code: "MA123", course_name: "Calculus" };
  const LIMITS_SET = savedSet({ id: "m1", name: "Limits and friends", course_id: "c2", concepts: ["Recursion"], options: { only_due: false, shuffle: true }, exam_id: null });

  beforeEach(() => {
    mocks.courses.mockResolvedValue({ courses: [COURSE, OTHER] });
    // What the server keeps: every set, or one course's when it is named.
    mocks.sets.mockImplementation(async (_user, courseId) => ({ sets: [POINTERS_SET, LIMITS_SET].filter(s => !courseId || s.course_id === courseId) }));
  });

  it("lists the sets of the student's other courses with their class, and no menu", async () => {
    await home();
    const others = within(await screen.findByTestId("flashcards-others"));
    expect(others.getByRole("heading", { name: "Other courses" })).toBeTruthy();
    expect(others.getByText("MA123")).toBeTruthy();
    expect(others.getAllByRole("listitem").map(li => li.dataset.testid)).toEqual(["flashcards-deck-m1"]);
    // Its cards are its own course's.
    expect(figure("m1", "cards")).toBe("1");
    expect(others.queryByRole("button", { name: /^More for/ })).toBeNull();
  });

  it("practicing one moves the page to its course and starts it", async () => {
    const user = await home();
    await user.click(await screen.findByRole("button", { name: "Practice Limits and friends" }));
    expect(await screen.findByText("Card 1 of 1")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Limits and friends");
    expect(new URLSearchParams(window.location.search).get("course")).toBe("c2");
  });

  it("a search keeps going across a course switch and finds the other courses' sets too", async () => {
    const user = await home();
    await screen.findByTestId("flashcards-others");
    await user.type(screen.getByRole("searchbox", { name: "Search your flashcard sets" }), "limits");
    expect(deckIds()).toEqual(["m1"]);
  });

  it("one course has no such section, and does not ask", async () => {
    mocks.courses.mockResolvedValue({ courses: [COURSE] });
    await home();
    expect(screen.queryByTestId("flashcards-others")).toBeNull();
    expect(mocks.sets.mock.calls).toEqual([["u1", "c1"]]);
  });
});

// ── a reload inside a review ──────────────────────────────────────────────

describe("Flashcards list: a reload inside a review", () => {
  beforeEach(() => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
  });

  it("comes back to the same card of the same deck", async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET, POINTERS_SET] });
    const user = await home();
    await user.click(screen.getByRole("button", { name: "Practice Vars and recursion" }));
    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    act(() => { fireEvent.keyDown(window, { key: "ArrowRight", code: "ArrowRight" }); });
    expect(screen.getByText("Card 2 of 3")).toBeTruthy();
    const second = screen.getByTestId("flashcards-card").textContent;
    // The URL says a review is open (and still names nothing else new).
    expect(new URLSearchParams(window.location.search).get("review")).toBe("1");

    // The reload: a fresh page on the URL as it stands.
    cleanup();
    renderPage();

    expect(await screen.findByText("Card 2 of 3")).toBeTruthy();
    expect(screen.getByTestId("flashcards-card").textContent).toBe(second);
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Vars and recursion");
    expect(mocks.generate).not.toHaveBeenCalled();

    // Leaving it is leaving it: the list, and a reload there stays there.
    await userEvent.click(screen.getByRole("button", { name: "All sets" }));
    await backOnList();
    expect(new URLSearchParams(window.location.search).has("review")).toBe(false);
    cleanup();
    renderPage();
    await backOnList();
    expect(screen.queryByText(/Card \d+ of/)).toBeNull();
  });

  it("a review marker with nothing kept behind it (another tab, a shared link) opens the list", async () => {
    arriveAt("course=c1&review=1");
    renderPage();
    await backOnList();
    expect(new URLSearchParams(window.location.search).has("review")).toBe(false);
  });

  /** Opens the "Vars and recursion" review, then drops the page as a reload does. */
  const reloadInsideReview = async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET, POINTERS_SET] });
    const user = await home();
    await user.click(screen.getByRole("button", { name: "Practice Vars and recursion" }));
    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    cleanup();
    // A page reload starts with an empty read cache (it lives in memory).
    clearReadCache();
  };

  it("waits for the course list: the cards answering first does not lose it", async () => {
    // The URL of a review opened from a bare /flashcards names no course, and
    // the review is kept under the course it was started on.
    await reloadInsideReview();
    const courses = deferred<{ courses: (typeof COURSE)[] }>();
    mocks.courses.mockReturnValue(courses.promise);
    renderPage();

    await waitFor(() => expect(mocks.cards).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.queryByTestId("flashcards-due")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("review")).toBe("1");

    await act(async () => { courses.resolve({ courses: [COURSE] }); });
    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Vars and recursion");
  });

  it("whose card list fails keeps the review for the retry", async () => {
    await reloadInsideReview();
    mocks.cards.mockRejectedValueOnce(new Error("boom"));
    renderPage();

    expect(await screen.findByText("Couldn't load your flashcards")).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("review")).toBe("1");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Vars and recursion");
  });
});

// ── mixing ────────────────────────────────────────────────────────────────

describe("Flashcards list: mixing sets and the mix bar", () => {
  beforeEach(() => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
    mocks.sets.mockResolvedValue({ sets: [VARS_SET, POINTERS_SET] });
  });

  it("one ticked deck brings up the bar with Study and Clear", async () => {
    const user = await home();
    expect(mixBar()).toBeNull();

    await tickDeck("s2");

    const bar = within(mixBar()!);
    expect(bar.getByRole("status").textContent).toBe("1 set · 1 card");
    expect(bar.queryByRole("button", { name: "Merge into one" })).toBeNull();
    expect(bar.queryByRole("button", { name: "Study together" })).toBeNull();

    await user.click(bar.getByRole("button", { name: "Study" }));
    expect(await screen.findByText("Card 1 of 1")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Pointers only");
  });

  it("Study together reviews the union of the ticked sets' concepts", async () => {
    const user = await home();
    await tickDeck("s2");
    await tickDeck("s3");

    const bar = within(mixBar()!);
    expect(bar.getByRole("status").textContent).toBe("2 sets · 4 cards");
    await user.click(bar.getByRole("button", { name: "Study together" }));

    expect(await screen.findByText("Card 1 of 4")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("2 sets together");
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("a concept two ticked sets share is counted and reviewed once", async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET, savedSet({ id: "s8", name: "Variables again", concepts: ["variables", "Pointers"], exam_id: null })] });
    const user = await home();
    await tickDeck("s3");
    await tickDeck("s8");

    expect(within(mixBar()!).getByRole("status").textContent).toBe("2 sets · 4 cards");
    await user.click(screen.getByRole("button", { name: "Study together" }));
    expect(await screen.findByText("Card 1 of 4")).toBeTruthy();
  });

  it("mixing in the everything deck makes cards only for the saved sets' own concepts", async () => {
    const made = [card("g1", "Sorting", { course_id: null })];
    mocks.generate.mockResolvedValue(generated(made));
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s6", name: "Just sorting", concepts: ["Sorting"], exam_id: null })] });
    const user = await home();
    await tickDeck("auto:all");
    await tickDeck("s6");
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS_NO_DUE, ...made] });

    await user.click(screen.getByRole("button", { name: "Study together" }));

    // Sorting is the set's, so it is made; Trees is only in "everything".
    expect(await screen.findByText("Card 1 of 6")).toBeTruthy();
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(mocks.generate).toHaveBeenCalledWith("u1", "Sorting", 5, undefined, "c1");
  });

  it("Merge into one opens the dialog with the union ticked, unnamed and attached to no set", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet({ exam_id: null }), POINTERS_SET] });
    const user = await home();
    await tickDeck("s1");
    await tickDeck("s2");

    await user.click(screen.getByRole("button", { name: "Merge into one" }));

    await findTile("Variables");
    // "Graphs" is the first set's own concept: it comes along.
    expect(ticked()).toEqual(["Pointers", "Variables", "Recursion", "Graphs"]);
    expect(setName()).toHaveValue("");
    expect(screen.getByRole("dialog", { name: "New flashcard set" })).toBeTruthy();

    // Naming it saves a NEW set; neither original is touched.
    mocks.create.mockResolvedValue({ set: savedSet({ id: "s9", name: "Both", concepts: ["Variables", "Recursion", "Graphs", "Pointers"], exam_id: null }) });
    await user.type(setName(), "Both");
    await user.click(keepButton());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][1]).toMatchObject({ name: "Both", concepts: ["Variables", "Recursion", "Graphs", "Pointers"] });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(await screen.findByTestId("flashcards-deck-s9")).toBeTruthy();
  });

  it("Clear unticks every deck and puts the bar away", async () => {
    const user = await home();
    await tickDeck("s2");
    await tickDeck("s3");

    await user.click(within(mixBar()!).getByRole("button", { name: "Clear" }));

    expect(mixBar()).toBeNull();
    expect(within(deck("s2")).queryByText("Selected")).toBeNull();
    const menu = await openDeckMenu("s3");
    expect(within(menu).getByRole("menuitemcheckbox", { name: "Study with other sets" })).not.toBeChecked();
  });

  it("unticking the last ticked deck puts the bar away too", async () => {
    await home();
    await tickDeck("s2");
    expect(mixBar()).toBeTruthy();
    await tickDeck("s2");
    await waitFor(() => expect(mixBar()).toBeNull());
  });
});

// ── loading, failure, nothing to show ─────────────────────────────────────

describe("Flashcards list: loading, failing and empty", () => {
  it("shows placeholders while it loads", async () => {
    const pending = deferred<{ flashcards: typeof CARDS }>();
    mocks.cards.mockReturnValue(pending.promise);
    renderPage();

    expect(await screen.findByTestId("flashcards-home-loading")).toBeTruthy();
    expect(screen.queryByTestId("flashcards-due")).toBeNull();

    pending.resolve({ flashcards: CARDS });
    await screen.findByTestId("flashcards-home-status");
    expect(listMeta()).toBe("CS101 · 5 cards");
  });

  it("a sets list that fails to load still shows All of the course and the new set tile", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
    mocks.sets.mockRejectedValue(new Error("boom"));
    const user = await home();

    expect(deckIds()).toEqual(["auto:all"]);
    await newSet(user);
    await findTile("Variables");
  });

  it("a course with no concepts: a line pointing to the Library, and no sets", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    renderPage();

    expect(await screen.findByText(/No concepts for this course yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/library");
    expect(screen.queryByTestId(/^flashcards-deck-/)).toBeNull();
    expect(screen.queryByTestId("flashcards-new")).toBeNull();
  });

  it("with the Library hidden from this student, the empty list does not link to it", async () => {
    flagState.flags = { hide_library: "on" };
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    renderPage();

    expect(await screen.findByText(/No concepts for this course yet/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Library" })).toBeNull();
    expect(screen.getByTestId("flashcards-no-concepts").textContent).not.toMatch(/Library/);

    // The same for a student with no course at all.
    cleanup();
    mocks.courses.mockResolvedValue({ courses: [] });
    renderPage();
    expect(await screen.findByText(/Add a course to make flashcards for it/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Library" })).toBeNull();
  });

  it("a student with no courses gets the way to the Library, and no sets", async () => {
    mocks.courses.mockResolvedValue({ courses: [] });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    renderPage();

    expect(await screen.findByText(/Add a course to make flashcards for it/)).toBeTruthy();
    expect(screen.queryByTestId(/^flashcards-deck-/)).toBeNull();
    expect(mocks.sets).not.toHaveBeenCalled();
  });

  it("a course list that fails to load says so (not 'add a course'), and Try again loads it", async () => {
    mocks.courses.mockRejectedValueOnce(new Error("boom"));
    renderPage();

    expect(await screen.findByText("Couldn't load your flashcards")).toBeTruthy();
    expect(screen.queryByText(/Add a course to make flashcards for it/)).toBeNull();
    expect(screen.queryByTestId(/^flashcards-deck-/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await within(await screen.findByTestId("flashcards-deck-auto:all")).findByText("All of CS101")).toBeTruthy();
    // Only what failed is read again.
    expect(mocks.cards).toHaveBeenCalledTimes(1);
  });

  it("start=1 survives a course list that fails first: the retry starts what the link asked for", async () => {
    mocks.courses.mockRejectedValueOnce(new Error("boom"));
    arriveAt("course=c1&concepts=Variables|Recursion&start=1");
    renderPage();

    expect(await screen.findByText("Couldn't load your flashcards")).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("start")).toBe("1");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("start")).toBeNull();
  });

  it("does not offer sets over a card list it could not read", async () => {
    mocks.cards.mockRejectedValueOnce(new Error("boom"));
    renderPage();

    expect(await screen.findByText("Couldn't load your flashcards")).toBeTruthy();
    expect(screen.queryByTestId(/^flashcards-deck-/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("flashcards-deck-auto:all")).toBeTruthy();
  });
});

// ── deep links ────────────────────────────────────────────────────────────

describe("Flashcards deep links from the Study hub", () => {
  it("start=1 goes straight into the review of the named concepts and leaves the URL", async () => {
    arriveAt("course=c1&concepts=Variables|Recursion&start=1");
    renderPage();

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(screen.queryByTestId("flashcards-due")).toBeNull();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("2 concepts");
    // `start` is consumed; the rest of the link stays.
    const left = new URLSearchParams(window.location.search);
    expect(left.get("start")).toBeNull();
    expect(left.get("course")).toBe("c1");
    expect(left.get("concepts")).toBe("Variables|Recursion");

    // "All sets" lands on the list.
    await userEvent.click(screen.getByRole("button", { name: "All sets" }));
    await backOnList();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
  });

  it("start=1 followed from the hub starts too: the page first renders while the address bar is still the hub's", async () => {
    // How the hub's "Flashcards" / "Make Flashcards" arrive: a client-side
    // navigation. The page read `start` off the address bar during this first
    // render, found the hub's URL there, and opened the dialog instead.
    window.history.replaceState(null, "", "/study?course=c1");
    nav.search = "course=c1&concepts=Variables|Recursion&start=1";
    renderPage();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
    // The render has committed: the router writes its URL to the address bar.
    arriveAt(nav.search);
    nav.search = null;

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("2 concepts");
    expect(mocks.generate).not.toHaveBeenCalled();
    const left = new URLSearchParams(window.location.search);
    expect(left.get("start")).toBeNull();
    expect(left.get("concepts")).toBe("Variables|Recursion");
  });

  it("start=1 on a concept with no cards makes them first, then reviews", async () => {
    const pending = deferred<ReturnType<typeof generated>>();
    mocks.generate.mockReturnValue(pending.promise);
    arriveAt("course=c1&concepts=Sorting&start=1");
    renderPage();

    expect(await screen.findByText("Making cards for Sorting…")).toBeTruthy();
    expect(mocks.generate).toHaveBeenCalledWith("u1", "Sorting", 5, undefined, "c1");
    expect(screen.queryByTestId("flashcards-due")).toBeNull();

    const made = [card("g1", "Sorting", { course_id: null }), card("g2", "Sorting", { course_id: null })];
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS, ...made] });
    pending.resolve(generated(made));

    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Sorting");
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });

  it("start=1 reviews cards that carry no course without making new ones, even before the map loads", async () => {
    // Every AI-generated card today has no course; the hub counts them by
    // topic and sends the student here to review them.
    const graph = deferred<{ nodes: unknown[]; edges: unknown[]; stats: unknown }>();
    mocks.graph.mockReturnValue(graph.promise as ReturnType<typeof getGraph>);
    mocks.cards.mockResolvedValue({ flashcards: [card("o1", "Sorting", { course_id: null }), card("o2", "sorting", { course_id: null })] });
    arriveAt("course=c1&concepts=Sorting&start=1");
    renderPage();

    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(mocks.generate).not.toHaveBeenCalled();

    graph.resolve({ nodes: NODES, edges: EDGES, stats: {} });
    await userEvent.click(screen.getByRole("button", { name: "All sets" }));
    expect(await within(await screen.findByTestId("flashcards-deck-auto:all")).findByText("Everything")).toBeTruthy();
    expect(figure("auto:all", "concepts")).toBe("5");
    expect(listMeta()).toBe("CS101 · 2 cards");
  });

  it("start=1 that ends with nothing to review lands on the list and says why", async () => {
    mocks.generate.mockRejectedValue(new Error("boom"));
    arriveAt("course=c1&concepts=Sorting&start=1");
    renderPage();

    await screen.findByTestId("flashcards-home-status");
    expect(homeStatus()).toMatch(/No cards could be made for this selection/);
    expect(dueBlock()).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("start")).toBeNull();
  });

  it("a link to a course opens the list on that course", async () => {
    const other = { ...COURSE, enrollment_id: "enr-c0", course_id: "c0", course_code: "MA123", course_name: "Calculus" };
    mocks.courses.mockResolvedValue({ courses: [other, COURSE] });
    arriveAt("course=c1");
    renderPage();

    expect(await within(await screen.findByTestId("flashcards-deck-auto:all")).findByText("All of CS101")).toBeTruthy();
    expect(mocks.sets).toHaveBeenCalledWith("u1", "c1");
    expect(mocks.sets).not.toHaveBeenCalledWith("u1", "c0");
  });

  it("start=1 for a course the student is not in starts nothing there or anywhere else", async () => {
    arriveAt("course=gone&concepts=Sorting&start=1");
    renderPage();

    // The page falls back to the first course's list.
    expect(await screen.findByTestId("flashcards-deck-auto:all")).toBeTruthy();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /^Sorting/ })).toBeNull();
    expect(new URLSearchParams(window.location.search).get("start")).toBeNull();
  });

  it("with no course in the URL the list opens on the first course", async () => {
    await home();
    expect(mocks.sets).toHaveBeenCalledWith("u1", "c1");
    expect(mocks.checklist).toHaveBeenCalledWith("u1", "c1", undefined);
  });
});
