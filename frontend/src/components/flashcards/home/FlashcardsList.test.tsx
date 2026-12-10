// @vitest-environment jsdom
/**
 * The Flashcards LIST page, through the page: the header (title, meta,
 * Import), the green "due now" block, the "Cards reviewed" chart, "Your sets"
 * (rows, their menus, the mix bar, the sort, building by hand), "Make cards"
 * (the "What do you want to practice?" prompt in a dialog), the Study
 * sidebar's course picker and the Study hub's deep links.
 *
 * The builder the list opens is pinned in SetBuilder.test.tsx; the pure rules
 * are in listModel.test.ts, decksModel.test.ts and flashcardsModel.test.ts.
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
import type { FlashcardSetSuggestion } from "@/lib/flashcardSetsApi";
import type { TopicChecklist } from "@/lib/topicChecklistApi";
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
  findTile,
  generated,
  home,
  homeStatus,
  listMeta,
  makeCards,
  mocks,
  openDeckMenu,
  renderPage,
  resetMocks,
  savedSet,
  selection,
  suggestion,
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
/** The rows' ids in list order (a row is the list item; its parts have testids of their own). */
const deckIds = () => [...document.querySelectorAll("li[data-testid^='flashcards-deck-']")].map(el => el.getAttribute("data-testid")!.replace("flashcards-deck-", ""));
const mixBar = () => screen.queryByTestId("flashcards-mix");
const homeStatusOrNull = () => screen.queryByTestId("flashcards-home-status");
const describeField = () => screen.getByRole("textbox", { name: "Describe a set" });
const sortIt = () => screen.getByRole("button", { name: /Sort it|Sorting…/ });
const figure = (kind: "cards" | "concepts" | "sets") =>
  screen.getByTestId(`flashcards-figure-${kind}`).querySelector("dd")?.textContent;
const dueChips = () =>
  within(within(dueBlock()).getByRole("list", { name: "Due concepts" })).getAllByRole("listitem").map(li => li.textContent);
/** The list is back (after a review or the builder). */
const backOnList = () => screen.findByTestId("flashcards-due");
/** NOW's local day, `back` days earlier, at `hour`. */
const daysAgo = (back: number, hour = 10) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - back, hour);

// ── the page ──────────────────────────────────────────────────────────────

describe("Flashcards list: the page", () => {
  it("is a Study list page: the sidebar, the title and its meta, the green block, the chart and the sets", async () => {
    await home();

    expect(screen.getByRole("heading", { level: 1, name: "Study" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Flashcards" })).toBeTruthy();
    // Five cards in this course (the sixth is another course's).
    expect(listMeta()).toBe("CS101 · 5 cards");
    expect(screen.getByTestId("study-list-back").getAttribute("href")).toBe("/study?course=c1");
    expect(screen.getByRole("region", { name: "Cards due" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cards reviewed" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your sets" })).toBeTruthy();
    // No card, no concept grid, no tray, no prompt until asked.
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "What do you want to practice?" })).toBeNull();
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
    // `concepts=` without `start` opened the builder: back to the list first.
    await findTile("Variables");
    await user.click(screen.getByRole("button", { name: "All sets" }));
    await backOnList();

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

  it("plays the due cards in the server's review order, never shuffled (#866 K53)", async () => {
    // GET /api/flashcards lists the due cards first, most at risk first (FSRS
    // order): here r1 before v1. Stopping partway must leave the least urgent.
    mocks.cards.mockResolvedValue({ flashcards: [CARDS[2], CARDS[0], CARDS[1], CARDS[3], CARDS[4]] });
    const user = await home();
    expect(dueChips()).toEqual(["Recursion", "Variables"]);
    await user.click(screen.getByRole("button", { name: "Review cards" }));
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("flashcards-card").textContent).toContain("Q-r1"));
  });

  it("more than three due concepts show three and how many more", async () => {
    const due = { due_at: "2026-11-11T09:00:00Z" };
    mocks.cards.mockResolvedValue({ flashcards: [
      card("a", "Variables", due), card("b", "Recursion", due), card("c", "Pointers", due),
      card("d", "Trees", due), card("e", "Sorting", due),
    ] });
    await home();
    expect(dueChips()).toEqual(["Variables", "Recursion", "Pointers", "+2 more"]);
    expect(within(dueBlock()).getByText("About 3 minutes, from All of CS101.")).toBeTruthy();
  });

  it("with nothing due it says so, and Practice cards plays the whole course", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS.map(c => ({ ...c, due_at: "2026-11-20T09:00:00Z" })) });
    const user = await home();
    const block = within(dueBlock());
    expect(block.getByRole("heading", { name: "Nothing due" })).toBeTruthy();
    expect(block.getByText("Every card is up to date. Practice any time.")).toBeTruthy();
    expect(block.queryByRole("button", { name: "Review cards" })).toBeNull();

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
  });

  it("a course with no cards and no concepts has nothing to practice", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    await home();
    expect(within(dueBlock()).getByText("No cards yet. Make some from your course material to start.")).toBeTruthy();
    expect(within(dueBlock()).getByRole("button", { name: "Practice cards" })).toBeDisabled();
    expect(within(dueBlock()).getByRole("button", { name: "Make cards" })).toBeEnabled();
  });
});

// ── the chart ─────────────────────────────────────────────────────────────

describe("Flashcards list: cards reviewed", () => {
  it("counts the course's cards by the local day of their latest review, over the last seven days", async () => {
    mocks.cards.mockResolvedValue({ flashcards: [
      card("v1", "Variables", { last_reviewed_at: daysAgo(6).toISOString() }),
      card("v2", "Variables", { last_reviewed_at: daysAgo(6, 15).toISOString() }),
      card("r1", "Recursion", { last_reviewed_at: daysAgo(3).toISOString() }),
      // A week and a day ago: not this week.
      card("p1", "Pointers", { last_reviewed_at: daysAgo(8).toISOString() }),
      card("d1", "CS Basics"),
      // Another course's card.
      card("x1", "Recursion", { course_id: "c2", last_reviewed_at: daysAgo(1).toISOString() }),
    ] });
    await home();

    const tile = screen.getByTestId("flashcards-reviewed");
    expect(within(tile).getByText("This week")).toBeTruthy();
    const bars = within(within(tile).getByRole("list", { name: "Cards reviewed" })).getAllByRole("listitem");
    const weekday = (back: number, style: "short" | "long") => daysAgo(back).toLocaleDateString("en-US", { weekday: style });
    expect(bars.map(b => b.textContent)).toEqual([
      `2${weekday(6, "short")}: 2`,
      ...[5, 4].map(b => `${weekday(b, "short")}: none`),
      `1${weekday(3, "short")}: 1`,
      ...[2, 1, 0].map(b => `${weekday(b, "short")}: none`),
    ]);
    expect(within(tile).getByText(`3 reviewed this week · none since ${weekday(3, "long")}`)).toBeTruthy();
  });

  it("says so when nothing was reviewed this week", async () => {
    await home();
    expect(within(screen.getByTestId("flashcards-reviewed")).getByText("None reviewed this week")).toBeTruthy();
  });
});

// ── make cards ────────────────────────────────────────────────────────────

describe("Flashcards list: Make cards", () => {
  it("opens the prompt in a dialog, with the course's figures", async () => {
    const user = await home();
    const dialog = within(await makeCards(user));
    expect(dialog.getByRole("heading", { name: "What do you want to practice?" })).toBeTruthy();
    expect(dialog.getByTestId("flashcards-practice-note").textContent).toMatch(/Retrieval practice/i);
    // Cards in this course, everything on its map (the course's concepts plus
    // a card topic that is not one), sets.
    expect([figure("cards"), figure("concepts"), figure("sets")]).toEqual(["5", "6", "0"]);
    await user.click(dialog.getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers example prompts made from the course; tapping one fills the field and asks nothing", async () => {
    const user = await home();
    await makeCards(user);
    const ideas = ["Everything on Midterm 2", "What I'm struggling with", "Just the basics"];
    for (const idea of ideas) expect(screen.getByRole("button", { name: idea })).toBeTruthy();
    // The map's columns are the fallback layers here, not the course's units.
    expect(screen.queryByRole("button", { name: /from scratch/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Everything on Midterm 2" }));
    expect(describeField()).toHaveValue("Everything on Midterm 2");
    expect(describeField()).toHaveFocus();
    expect(mocks.suggest).not.toHaveBeenCalled();
    expect(sortIt()).toBeEnabled();
  });

  it("names the course's first unit in an example when the outline gives the map units", async () => {
    mocks.checklist.mockResolvedValue({
      topics: [
        { id: "u1", name: "Memory and Data", parent_id: null, node_id: null },
        { id: "t3", name: "Sorting", parent_id: "u1", node_id: "n3" },
        { id: "t4", name: "Pointers", parent_id: "u1", node_id: "n4" },
        { id: "t5", name: "Trees", parent_id: "u1", node_id: "n5" },
      ],
    } as unknown as TopicChecklist);
    const user = await home();
    await makeCards(user);
    expect(screen.getByRole("button", { name: "Memory and Data from scratch" })).toBeTruthy();
  });

  it("Sort it closes the dialog and opens the builder with the described concepts ticked, named, and says what it did", async () => {
    mocks.suggest.mockResolvedValue(suggestion());
    const user = await home();
    await makeCards(user);

    await user.type(describeField(), "  pointers and recursion for the midterm  ");
    await user.click(sortIt());

    // Trimmed, and always for the course the page is on.
    await waitFor(() => expect(mocks.suggest).toHaveBeenCalledWith("u1", "pointers and recursion for the midterm", "c1"));
    await findTile("Variables");
    expect(screen.queryByRole("dialog")).toBeNull();
    // Exactly the returned concepts the map has, under the map's spelling;
    // "Dynamic Programming" is not on this map.
    expect(ticked()).toEqual(["Pointers", "Recursion"]);
    expect(screen.queryByRole("checkbox", { name: /^Dynamic Programming/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Set name" })).toHaveValue("Midterm: pointers and recursion");
    expect(screen.getByTestId("flashcards-build-note").textContent).toBe("Sorted 2 of 5 concepts into this set. Tick or untick to adjust, then save.");
    // A described selection is a new set, not a loaded one.
    expect(screen.getByRole("button", { name: "Save set" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Update set" })).toBeNull();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("New set");
    expect(selection()).toBe("2 concepts · 2 cards");
  });

  it("Enter submits; the button reads Sorting… and is disabled while it works", async () => {
    const pending = deferred<FlashcardSetSuggestion>();
    mocks.suggest.mockReturnValue(pending.promise);
    const user = await home();
    await makeCards(user);

    await user.type(describeField(), "recursion{Enter}");
    expect(await screen.findByRole("button", { name: "Sorting…" })).toBeDisabled();
    // A second Enter while it works asks nothing more.
    await user.type(describeField(), "{Enter}");
    expect(mocks.suggest).toHaveBeenCalledTimes(1);

    pending.resolve(suggestion());
    await findTile("Variables");
    expect(ticked()).toEqual(["Pointers", "Recursion"]);
  });

  it("does not ask for under three characters, and caps the description at 300", async () => {
    mocks.suggest.mockResolvedValue(suggestion({ concepts: [] }));
    const user = await home();
    await makeCards(user);

    expect(sortIt()).toBeDisabled();
    await user.type(describeField(), " ab {Enter}");
    expect(sortIt()).toBeDisabled();
    expect(mocks.suggest).not.toHaveBeenCalled();

    await user.clear(describeField());
    await user.click(describeField());
    await user.paste("x".repeat(400));
    expect((describeField() as HTMLInputElement).value).toHaveLength(300);
    await user.click(sortIt());
    await waitFor(() => expect(mocks.suggest).toHaveBeenCalledTimes(1));
    expect(mocks.suggest.mock.calls[0][1]).toHaveLength(300);
  });

  it("stays open and says so under the field when nothing matched", async () => {
    mocks.suggest.mockResolvedValue(suggestion({ name: "Organic chemistry", concepts: [{ name: "Alkenes", course_id: null, source: "model", confidence: 0.4 }] }));
    const user = await home();
    await makeCards(user);

    await user.type(describeField(), "organic chemistry");
    await user.click(sortIt());

    expect(await screen.findByText(/Nothing on this course's map matched that/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What do you want to practice?" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
    expect(describeField()).toHaveValue("organic chemistry");
    expect(sortIt()).toBeEnabled();
  });

  it("a 429 is a toast, and the student stays where they were", async () => {
    mocks.suggest.mockRejectedValue(Object.assign(new Error("HTTP 429"), { status: 429 }));
    const user = await home();
    await makeCards(user);
    await user.type(describeField(), "recursion please");
    await user.click(sortIt());

    expect(await screen.findByText("Too many requests right now. Wait a moment and try again.")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /^Variables/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sort it" })).toBeEnabled();
  });

  it("a 422 shows the server's reason", async () => {
    mocks.suggest.mockRejectedValue(Object.assign(new Error(JSON.stringify({ detail: "Describe the set in 3 to 300 characters." })), { status: 422 }));
    const user = await home();
    await makeCards(user);
    await user.type(describeField(), "abc");
    await user.click(sortIt());
    expect(await screen.findByText("Describe the set in 3 to 300 characters.")).toBeTruthy();
  });

  it("a course with no concepts: nothing to sort a description into", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    const user = await home();
    await makeCards(user);
    expect(describeField()).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Just the basics" })).toBeNull();
    expect([figure("cards"), figure("concepts"), figure("sets")]).toEqual(["0", "0", "0"]);
  });
});

// ── your sets ─────────────────────────────────────────────────────────────

describe("Flashcards list: your sets", () => {
  beforeEach(() => {
    // Due dates are not tracked here; the due counts have their own specs.
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
  });

  it("shows All of the course, then each saved set: the card count in a ring, its kind and concepts, Practice", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    await home();

    expect(deckIds()).toEqual(["auto:all", "s1", "s2"]);
    const all = within(deck("auto:all"));
    expect(all.getByText("All of CS101")).toBeTruthy();
    // Five concepts and the "CS Basics" deck.
    expect(all.getByText("Everything · 6 concepts")).toBeTruthy();
    expect(deck("auto:all").querySelector("svg + span")?.textContent).toBe("5");

    const midterm = within(deck("s1"));
    expect(midterm.getByText("Midterm crunch")).toBeTruthy();
    // The exam it is for is its kind.
    expect(midterm.getByText("Midterm 2 · 3 concepts")).toBeTruthy();
    expect(deck("s1").querySelector("svg + span")?.textContent).toBe("3");
    expect(within(deck("s2")).getByText("Your set · 1 concept")).toBeTruthy();
    // Every part is a named control.
    expect(midterm.getByRole("button", { name: "Practice Midterm crunch" })).toBeTruthy();
    expect(midterm.getByRole("button", { name: "More for Midterm crunch" })).toBeTruthy();
  });

  it("a set's due cards are a chip on its row", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS });
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    await home();
    expect(within(deck("s1")).getByText("2 due")).toBeTruthy();
    expect(within(deck("auto:all")).getByText("2 due")).toBeTruthy();
    expect(within(deck("s2")).queryByText(/due/)).toBeNull();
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
      fireEvent.pointerDown(screen.getByTestId("flashcards-sets-sort"), { button: 0, ctrlKey: false });
      await user.click(await screen.findByRole("menuitemradio", { name: label }));
    };
    await sortBy("Name");
    expect(deckIds()).toEqual(["auto:all", "s3", "s1", "s2"]);
    expect(screen.getByTestId("flashcards-sets-sort").textContent).toContain("Name");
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

  it("Edit set in a row's menu opens the builder with the set loaded", async () => {
    mocks.sets.mockResolvedValue({ sets: [VARS_SET] });
    const user = await home();

    await user.click(within(await openDeckMenu("s3")).getByRole("menuitem", { name: "Edit set" }));

    await findTile("Variables");
    expect(ticked()).toEqual(["Variables", "Recursion"]);
    expect(screen.getByRole("textbox", { name: "Set name" })).toHaveValue("Vars and recursion");
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Vars and recursion");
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

  it("the last row builds a set by hand: the builder, with nothing ticked", async () => {
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    const user = await home();

    await user.click(screen.getByRole("button", { name: "Build a set by hand" }));

    await findTile("Variables");
    expect(ticked()).toEqual([]);
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("New set");
    expect(selection()).toBe("Nothing ticked yet");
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

  it("Merge into one opens the builder with the union ticked, unnamed and attached to no set", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet({ exam_id: null }), POINTERS_SET] });
    const user = await home();
    await tickDeck("s1");
    await tickDeck("s2");

    await user.click(screen.getByRole("button", { name: "Merge into one" }));

    await findTile("Variables");
    // "Graphs" is the first set's own concept: it comes along.
    expect(ticked()).toEqual(["Pointers", "Variables", "Recursion", "Graphs"]);
    expect(screen.getByRole("textbox", { name: "Set name" })).toHaveValue("");
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("New set");
    expect(screen.queryByRole("button", { name: "Update set" })).toBeNull();

    // Naming it saves a NEW set; neither original is touched.
    mocks.create.mockResolvedValue({ set: savedSet({ id: "s9", name: "Both", concepts: ["Variables", "Recursion", "Graphs", "Pointers"], exam_id: null }) });
    await user.type(screen.getByRole("textbox", { name: "Set name" }), "Both");
    await user.click(screen.getByRole("button", { name: "Save set" }));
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

  it("a sets list that fails to load still shows All of the course and the build row", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
    mocks.sets.mockRejectedValue(new Error("boom"));
    const user = await home();

    expect(deckIds()).toEqual(["auto:all"]);
    await user.click(screen.getByRole("button", { name: "Build a set by hand" }));
    await findTile("Variables");
  });

  it("a course with no concepts: a line pointing to the Library, and no sets", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    renderPage();

    expect(await screen.findByText(/No concepts for this course yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/library");
    expect(screen.queryByTestId(/^flashcards-deck-/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Build a set by hand" })).toBeNull();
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
    // render, found the hub's URL there, and opened the builder instead.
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
    expect(await within(await screen.findByTestId("flashcards-deck-auto:all")).findByText("Everything · 5 concepts")).toBeTruthy();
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
