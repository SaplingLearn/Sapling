// @vitest-environment jsdom
/**
 * New flashcard set and Edit flashcard set, through the page: every spec starts
 * on the list and opens the dialog the way a student does.
 *
 * Pinned here: what it opens on (the next exam and its concepts), Studying
 * for, describing a set, ticking, the preview's counts, saving for later,
 * making and practising, editing, a reload and Back, another class, and the
 * student's own concepts. The rules without rendering: newSetModel.test.ts.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, cleanup, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true }),
}));

vi.mock("@/lib/useIsMobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: {}, ready: true }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

vi.mock("@/components/flashcards/FlashcardImportModal", () => ({
  FlashcardImportModal: () => null,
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
import type { FlashcardSetSuggestion } from "@/lib/flashcardSetsApi";
import { encodeConcepts } from "@/lib/toolHrefs";
import type { TopicChecklist } from "@/lib/topicChecklistApi";
import {
  CARDS,
  CARDS_NO_DUE,
  COURSE,
  OUTLINE,
  POINTERS_SET,
  arriveAt,
  builder,
  card,
  deck,
  deferred,
  dialogStatus,
  editSet,
  figure,
  findTile,
  generated,
  goButton,
  home,
  keepButton,
  mocks,
  newSet,
  ownColumn,
  renderPage,
  resetMocks,
  savedSet,
  savesAs,
  selection,
  setName,
  suggestion,
  ticked,
  tile,
} from "./pageTestKit";

beforeEach(() => {
  resetMocks();
  savesAs("s9");
});

afterEach(() => {
  cleanup();
  arriveAt("");
  vi.restoreAllMocks();
});

/** Midterm 2 covers Recursion and Sorting. */
const linked = () =>
  mocks.checklist.mockResolvedValue({ topics: OUTLINE, assessment_concepts: { e1: ["n2", "n3"] } } as unknown as TopicChecklist);
const scope = (name: RegExp) => screen.getByRole("radio", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const saved = () => mocks.create.mock.calls[0][1];

// ── what it opens on ──────────────────────────────────────────────────────

describe("New flashcard set: what it is for", () => {
  it("opens on the next exam, with the concepts it covers ticked and suggested", async () => {
    linked();
    const user = await home();
    const dialog = within(await newSet(user));
    expect(dialog.getByText("CS101 · Intro to CS")).toBeTruthy();
    expect(scope(/Midterm 2/)).toBeChecked();
    expect(ticked()).toEqual(["Sorting", "Recursion"]);
    expect(dialog.getAllByText("Suggested", { selector: "span" })).toHaveLength(2);
    expect(selection()).toBe("2 concepts · 1 card");
    expect(dialogStatus()).toBe("A set for Midterm 2 from 2 concepts");
    expect(setName()).toHaveAttribute("placeholder", "Midterm 2");
    // The list is still there, under it.
    expect(screen.getByTestId("flashcards-due")).toBeTruthy();
  });

  it("the whole course ticks every concept; an exam nothing is linked to does too", async () => {
    linked();
    mocks.assignments.mockResolvedValue({ assignments: [
      { id: "e1", user_id: "u1", title: "Midterm 2", due_date: "2026-11-21", assignment_type: "exam", course_id: "c1" },
      { id: "e2", user_id: "u1", title: "Final", due_date: "2026-12-15", assignment_type: "exam", course_id: "c1" },
      { id: "e0", user_id: "u1", title: "Midterm 1", due_date: "2026-10-01", assignment_type: "exam", course_id: "c1" },
    ] });
    const user = await home();
    await newSet(user);
    // A past exam is not offered.
    expect(screen.getAllByRole("radio", { name: /Midterm|Final|All of/ })).toHaveLength(3);

    await user.click(scope(/All of CS101/));
    expect(ticked()).toEqual(["Pointers", "Sorting", "Trees", "Variables", "Recursion"]);
    expect(setName()).toHaveAttribute("placeholder", "CS101 flashcards");
    await user.click(scope(/Midterm 2/));
    expect(ticked()).toHaveLength(2);
    await user.click(scope(/Final/));
    expect(ticked()).toHaveLength(5);
  });

  it("says when the exam already has a set, and practices it", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet()] });
    const user = await home();
    await newSet(user);
    expect(screen.getByTestId("flashcards-set-existing").textContent).toContain("Midterm crunch");
    await user.click(screen.getByRole("button", { name: "Practice it" }));
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Midterm crunch");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("with more than one class it asks which, and moves there with the dialog open", async () => {
    const other = { ...COURSE, enrollment_id: "enr-c2", course_id: "c2", course_code: "MA123", course_name: "Calculus" };
    mocks.courses.mockResolvedValue({ courses: [COURSE, other] });
    const user = await home();
    const dialog = within(await newSet(user));
    await user.click(dialog.getByTestId("flashcards-set-class"));
    await user.click(await screen.findByTestId("flashcards-set-class-option-c2"));
    await findTile("Limits");
    expect(ticked()).toEqual(["Limits"]);
    expect(screen.getByRole("dialog", { name: "New flashcard set" })).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("course")).toBe("c2");
  });

  it("a course with no concepts says where they come from", async () => {
    mocks.graph.mockResolvedValue({ nodes: [], edges: [], stats: {} });
    mocks.cards.mockResolvedValue({ flashcards: [] });
    const user = await home();
    const dialog = within(await newSet(user));
    expect(dialog.getByTestId("flashcards-no-concepts")).toBeTruthy();
    expect(dialog.getByRole("textbox", { name: "Describe a set" })).toBeDisabled();
    expect(goButton()).toBeDisabled();
  });
});

// ── describing a set ──────────────────────────────────────────────────────

describe("New flashcard set: describe it", () => {
  const field = () => screen.getByRole("textbox", { name: "Describe a set" });
  const sortIt = () => screen.getByRole("button", { name: /Sort it|Sorting…/ });
  const note = () => screen.getByTestId("flashcards-build-note").textContent;

  it("offers examples made from the course; tapping one fills the field and asks nothing", async () => {
    const user = await builder();
    expect(note()).toMatch(/Retrieval practice/i);
    for (const idea of ["Everything on Midterm 2", "What I'm struggling with", "Just the basics"]) expect(screen.getByRole("button", { name: idea })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Everything on Midterm 2" }));
    expect(field()).toHaveValue("Everything on Midterm 2");
    expect(field()).toHaveFocus();
    expect(mocks.suggest).not.toHaveBeenCalled();
  });

  it("Sort it ticks the described concepts, names the set, and says what it did", async () => {
    const pending = deferred<FlashcardSetSuggestion>();
    mocks.suggest.mockReturnValue(pending.promise);
    const user = await builder();
    await user.type(field(), "  pointers and recursion for the midterm  {Enter}");
    // Trimmed, and always for the course the page is on; a second Enter asks nothing more.
    expect(mocks.suggest).toHaveBeenCalledWith("u1", "pointers and recursion for the midterm", "c1");
    expect(sortIt()).toBeDisabled();
    await user.type(field(), "{Enter}");
    expect(mocks.suggest).toHaveBeenCalledTimes(1);

    await act(async () => { pending.resolve(suggestion()); });
    // "Dynamic Programming" is not on this map.
    expect(ticked()).toEqual(["Pointers", "Recursion"]);
    expect(setName()).toHaveValue("Midterm: pointers and recursion");
    expect(note()).toBe("Sorted 2 of 5 concepts into this set. Tick or untick to adjust.");
    expect(selection()).toBe("2 concepts · 2 cards");
  });

  it("does not ask for under three characters, and caps the description at 300", async () => {
    mocks.suggest.mockResolvedValue(suggestion({ concepts: [] }));
    const user = await builder();
    await user.type(field(), " ab {Enter}");
    expect(sortIt()).toBeDisabled();
    expect(mocks.suggest).not.toHaveBeenCalled();
    await user.clear(field());
    await user.click(field());
    await user.paste("x".repeat(400));
    await user.click(sortIt());
    await waitFor(() => expect(mocks.suggest).toHaveBeenCalledTimes(1));
    expect(mocks.suggest.mock.calls[0][1]).toHaveLength(300);
  });

  it("nothing matched: the selection stays and the line says so", async () => {
    mocks.suggest.mockResolvedValue(suggestion({ concepts: [{ name: "Alkenes", course_id: null, source: "model", confidence: 0.4 }] }));
    const user = await builder();
    await user.click(tile("Trees"));
    await user.type(field(), "organic chemistry{Enter}");
    await waitFor(() => expect(note()).toMatch(/Nothing on this course's map matched that/));
    expect(ticked()).toEqual(["Trees"]);
  });

  it.each([
    ["a 429", Object.assign(new Error("HTTP 429"), { status: 429 }), "Too many requests right now. Wait a moment and try again."],
    ["a 422", Object.assign(new Error(JSON.stringify({ detail: "Describe the set in 3 to 300 characters." })), { status: 422 }), "Describe the set in 3 to 300 characters."],
  ])("%s is a toast", async (_what, error, said) => {
    mocks.suggest.mockRejectedValue(error);
    const user = await builder();
    await user.type(field(), "recursion please{Enter}");
    expect(await screen.findByText(said)).toBeTruthy();
    expect(ticked()).toEqual([]);
  });

  it("a description the crisis screen answered shows the card and sorts nothing", async () => {
    // docs/safety/crisis-support.md
    mocks.suggest.mockResolvedValue({ name: "", concepts: [], considered: 0, reply: "the card as text", crisis_support: crisisFixture } as never);
    const user = await builder();
    await user.type(field(), "a description{Enter}");
    expect(await screen.findByTestId("crisis-support-card")).toHaveTextContent(crisisFixture.title);
    expect(ticked()).toEqual([]);
  });
});

// ── the concepts ──────────────────────────────────────────────────────────

describe("New flashcard set: the concepts", () => {
  it("lists the course's concepts in their units, with their card counts", async () => {
    await builder();
    expect(screen.getByRole("region", { name: "Foundations" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Core Methods" })).toBeTruthy();
    expect(within(screen.getByTestId("flashcards-tile-n1")).getByText("2 cards · 1 due")).toBeTruthy();
    expect(within(screen.getByTestId("flashcards-tile-n4")).getByText("1 card")).toBeTruthy();
    expect(within(screen.getByTestId("flashcards-tile-n3")).getByText("No cards yet")).toBeTruthy();
    // Another course's concept is not here; a deck that is no concept is, last.
    expect(screen.queryByRole("checkbox", { name: /^Limits/ })).toBeNull();
    expect(within(ownColumn()).getByRole("checkbox", { name: /^CS Basics/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove CS Basics" })).toBeNull();
  });

  it("ticking fills the preview, which says what will be written", async () => {
    const user = await builder();
    const preview = within(screen.getByTestId("flashcards-set-preview"));
    expect(selection()).toBe("Nothing ticked yet");
    expect(goButton()).toBeDisabled();
    expect(keepButton()).toBeDisabled();

    await user.click(tile("Variables"));
    expect(selection()).toBe("1 concept · 2 cards");
    expect(goButton().textContent).toBe("Save and practice");
    await user.click(tile("Sorting"));
    expect(selection()).toBe("2 concepts · 2 cards");
    expect(preview.getByText("1 has no cards yet and will be generated.")).toBeTruthy();
    expect(preview.getByText("5 new cards")).toBeTruthy();
    expect(goButton().textContent).toBe("Make flashcards");
    await user.click(screen.getByRole("button", { name: "10" }));
    expect(preview.getByText("10 new cards")).toBeTruthy();

    await user.click(tile("Variables"));
    expect(ticked()).toEqual(["Sorting"]);
  });

  it("a unit's box ticks and unticks all of it, and reads mixed in between", async () => {
    const user = await builder();
    const unit = screen.getByRole("checkbox", { name: "Select all of Foundations" });
    await user.click(tile("Pointers"));
    expect(unit).toBePartiallyChecked();
    await user.click(unit);
    expect(ticked()).toEqual(["Pointers", "Sorting", "Trees", "Variables"]);
    expect(unit).toBeChecked();
    await user.click(unit);
    expect(ticked()).toEqual([]);
    expect(unit).not.toBeChecked();
  });

  it("All, None and Suggested pick at once, with the count beside them", async () => {
    linked();
    const user = await builder();
    const count = () => screen.getByTestId("flashcards-set-picked").textContent;
    expect(count()).toBe("0 of 6 selected");
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(count()).toBe("6 of 6 selected");
    await user.click(screen.getByRole("button", { name: "Suggested" }));
    expect(ticked()).toEqual(["Sorting", "Recursion"]);
    // None empties the set and keeps what it is for.
    await user.click(screen.getByRole("button", { name: "None" }));
    expect(scope(/Midterm 2/)).toBeChecked();
  });

  it("hides every due figure when no card carries a due date", async () => {
    mocks.cards.mockResolvedValue({ flashcards: CARDS_NO_DUE });
    await builder();
    expect(screen.queryByRole("switch", { name: "Only what's due" })).toBeNull();
    expect(within(screen.getByTestId("flashcards-tile-n1")).getByText("2 cards")).toBeTruthy();
  });

  it("a link that names concepts without start opens the dialog on them", async () => {
    arriveAt("course=c1&concepts=Recursion");
    renderPage();
    await findTile("Recursion");
    expect(ticked()).toEqual(["Recursion"]);
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("a saved set's concept that is not on the map still loads, ticked, and can be removed", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet({ id: "s7", name: "With my own", concepts: ["Variables", "Hash tables"], options: { only_due: false, shuffle: true }, exam_id: null })] });
    renderPage();
    await editSet("With my own");
    await findTile("Variables");
    expect(ticked()).toEqual(["Variables", "Hash tables"]);
    // Unticking it keeps the row, so it can be ticked back.
    await userEvent.click(tile("Hash tables"));
    expect(tile("Hash tables")).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Remove Hash tables" }));
    expect(screen.queryByRole("checkbox", { name: /^Hash tables/ })).toBeNull();
    expect(ticked()).toEqual(["Variables"]);
  });
});

// ── saving ────────────────────────────────────────────────────────────────

describe("New flashcard set: saving", () => {
  it("Save for later keeps the set under the name shown, and the list has it", async () => {
    linked();
    const user = await home();
    await newSet(user);
    await user.click(keepButton());
    await closed();
    expect(saved()).toEqual({
      name: "Midterm 2", course_id: "c1", concepts: ["Sorting", "Recursion"],
      options: { only_due: false, shuffle: true }, exam_id: "e1",
    });
    expect(within(await screen.findByTestId("flashcards-deck-s9")).getByRole("heading", { name: "Midterm 2" })).toBeTruthy();
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("a typed name wins, and one concept names its own set", async () => {
    const user = await builder();
    await user.click(tile("Trees"));
    expect(setName()).toHaveAttribute("placeholder", "Trees");
    await user.type(setName(), "Exam prep");
    await user.click(screen.getByRole("button", { name: "In order" }));
    await user.click(keepButton());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(saved()).toMatchObject({ name: "Exam prep", concepts: ["Trees"], options: { only_due: false, shuffle: false } });
    // Making another starts clean.
    await closed();
    await newSet(user);
    expect(setName()).toHaveValue("");
  });

  it.each([
    ["a name that is taken", new Error(JSON.stringify({ detail: "You already have a set with that name." })), "You already have a set with that name."],
    ["a 422", Object.assign(new Error(JSON.stringify({ detail: "concepts must list 1 to 100 concept names." })), { status: 422 }), "concepts must list 1 to 100 concept names."],
  ])("%s: says why, starts nothing, and the dialog is as it was", async (_what, error, said) => {
    mocks.create.mockRejectedValue(error);
    const user = await builder();
    await user.click(tile("Variables"));
    await user.type(setName(), "Mine");
    await user.click(goButton());
    expect(await screen.findByText(said)).toBeTruthy();
    expect(setName()).toHaveValue("Mine");
    expect(ticked()).toEqual(["Variables"]);
    expect(goButton()).toBeEnabled();
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
  });

  it("Cancel lets an unsaved selection go", async () => {
    const user = await builder();
    await user.click(tile("Variables"));
    await user.type(setName(), "Half done");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    await newSet(user);
    expect(setName()).toHaveValue("");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a selection past 100 concepts can be practised but not saved, and says why", async () => {
    // 101 names on the link: more than one set may hold (the server refuses it).
    const names = Array.from({ length: 101 }, (_, i) => `Topic ${i + 1}`);
    arriveAt(`course=c1&concepts=${encodeURIComponent(encodeConcepts(names))}`);
    mocks.cards.mockResolvedValue({ flashcards: names.map((name, i) => card(`t${i}`, name)) });
    renderPage();
    await findTile("Topic 101");
    const user = userEvent.setup();
    expect(selection()).toMatch(/^101 concepts/);
    expect(screen.getByTestId("flashcards-selection-note").textContent).toBe("A set holds up to 100 concepts. Untick 1 to save this one.");
    expect(keepButton()).toBeDisabled();

    await user.click(goButton());
    expect(await screen.findByText("Card 1 of 101")).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
    // Nothing was saved to go back to: the way back is the dialog as it was.
    await user.click(screen.getByRole("button", { name: "Back to your selection" }));
    await findTile("Topic 101");
    expect(selection()).toMatch(/^101 concepts/);
    // One fewer fits.
    await user.click(tile("Topic 101"));
    expect(keepButton()).toBeEnabled();
  }, 20_000);
});

// ── editing ───────────────────────────────────────────────────────────────

describe("Edit flashcard set", () => {
  it("loads exactly the set's concepts, options, name and exam; with nothing changed there is nothing to save", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet(), POINTERS_SET] });
    const user = await home();
    await editSet("Midterm crunch");
    expect(await screen.findByRole("dialog", { name: "Edit flashcard set" })).toBeTruthy();
    // "Graphs" is not on the course map: it is one of the student's own.
    expect(ticked()).toEqual(["Variables", "Recursion", "Graphs"]);
    expect(within(ownColumn()).getByRole("checkbox", { name: /^Graphs/ })).toBeChecked();
    expect(setName()).toHaveValue("Midterm crunch");
    expect(scope(/Midterm 2/)).toBeChecked();
    expect(screen.getByRole("button", { name: "In order" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("switch", { name: "Only what's due" })).toBeChecked();
    expect(keepButton()).toBeDisabled();
    expect(screen.queryByTestId("flashcards-set-existing")).toBeNull();

    // Practising it saves nothing.
    await user.click(goButton());
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Midterm crunch");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("only a blank or invalid name in a set is reported as left out", async () => {
    mocks.sets.mockResolvedValue({ sets: [savedSet({ concepts: ["Variables", "   ", "x".repeat(121)] })] });
    await home();
    await editSet("Midterm crunch");
    await findTile("Variables");
    expect(ticked()).toEqual(["Variables"]);
    expect(await screen.findByText('2 blank or invalid names in "Midterm crunch" were left out.')).toBeTruthy();
  });

  it("a changed set is updated in place", async () => {
    mocks.sets.mockResolvedValue({ sets: [POINTERS_SET] });
    mocks.update.mockResolvedValue({ set: { ...POINTERS_SET, concepts: ["Pointers", "Variables"] } });
    const user = await home();
    await editSet("Pointers only");
    await user.click(await findTile("Variables"));
    expect(goButton().textContent).toBe("Save and practice");
    await user.click(keepButton());

    await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
    // The exam link did not change, so it is not sent (the server re-checks
    // an exam id it is given, and the exam may be gone by now).
    expect(mocks.update).toHaveBeenCalledWith("u1", "s2", {
      name: "Pointers only", concepts: ["Pointers", "Variables"],
      options: { only_due: false, shuffle: true },
    });
    expect(await screen.findByText('Updated "Pointers only".')).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
    expect([figure("s2", "cards"), figure("s2", "concepts"), figure("s2", "due")]).toEqual(["3", "2", "1"]);
  });

  it("can be kept and a copy saved as new; a copy drops an exam that is gone", async () => {
    const stale = savedSet({ id: "s4", name: "Old midterm", concepts: ["Variables"], options: { only_due: false, shuffle: true }, exam_id: "deleted-exam" });
    mocks.sets.mockResolvedValue({ sets: [stale] });
    const user = await home();
    await editSet("Old midterm");
    await user.click(await findTile("Trees"));
    await user.clear(setName());
    await user.type(setName(), "Copy");
    await user.click(screen.getByRole("button", { name: "Save as new" }));

    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(saved()).toMatchObject({ name: "Copy", concepts: ["Variables", "Trees"], exam_id: null });
    expect(mocks.update).not.toHaveBeenCalled();
    // Both are on the list afterwards.
    expect(await screen.findByTestId("flashcards-deck-s9")).toBeTruthy();
    expect(deck("s4")).toBeTruthy();
  });
});

// ── making and practising ─────────────────────────────────────────────────

describe("New flashcard set: Make flashcards", () => {
  it("saves the set, reviews its cards in concept order when asked, and the way back is the list with the set", async () => {
    const user = await builder();
    await user.click(tile("Recursion"));
    await user.click(tile("Variables"));
    await user.click(screen.getByRole("button", { name: "In order" }));
    await user.click(goButton());

    expect(await screen.findByText("Card 1 of 3")).toBeTruthy();
    // Variables comes before Recursion on the map, whatever order they were ticked in.
    expect(screen.getByTestId("flashcards-topic").textContent).toBe("Variables");
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(screen.getByTestId("flashcards-deck-name").textContent).toBe("Midterm 2");

    await user.click(screen.getByRole("button", { name: "All sets" }));
    expect(await screen.findByTestId("flashcards-deck-s9")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("only-what's-due reviews just the due cards and generates nothing", async () => {
    const user = await builder();
    await user.click(tile("Variables"));
    await user.click(tile("Sorting"));
    await user.click(screen.getByRole("switch", { name: "Only what's due" }));
    expect(selection()).toBe("2 concepts · 1 card");
    await user.click(goButton());
    expect(await screen.findByText("Card 1 of 1")).toBeTruthy();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("generates for each concept with no cards, one at a time, and says which", async () => {
    const sorting = deferred<ReturnType<typeof generated>>();
    const trees = deferred<ReturnType<typeof generated>>();
    mocks.generate.mockReturnValueOnce(sorting.promise).mockReturnValueOnce(trees.promise);
    const user = await builder();
    await user.click(tile("Sorting"));
    await user.click(tile("Trees"));
    await user.click(screen.getByRole("button", { name: "10" }));
    await user.click(goButton());

    await waitFor(() => expect(dialogStatus()).toBe("Making cards for Sorting… 1 of 2"));
    expect(goButton()).toBeDisabled();
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(mocks.generate).toHaveBeenLastCalledWith("u1", "Sorting", 10, undefined, "c1");

    // The new cards come back with no course on them; they are still Sorting's.
    const made = [card("g1", "Sorting", { course_id: null }), card("g2", "Trees", { course_id: null })];
    mocks.cards.mockResolvedValue({ flashcards: [...CARDS, ...made] });
    sorting.resolve(generated([made[0]]));
    await waitFor(() => expect(dialogStatus()).toBe("Making cards for Trees… 2 of 2"));
    expect(mocks.generate).toHaveBeenLastCalledWith("u1", "Trees", 10, undefined, "c1");
    trees.resolve(generated([made[1]]));

    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    // Back on the list the set has them, so practising it makes none again.
    await user.click(screen.getByRole("button", { name: "All sets" }));
    await screen.findByTestId("flashcards-deck-s9");
    expect(figure("s9", "cards")).toBe("2");
  });

  it("places the cards a generate call answers with by their course when they carry one, else by topic", async () => {
    // The re-read fails, so the generate call's own rows are what the review is built from.
    const user = await builder();
    await user.click(tile("Sorting"));
    await user.click(tile("Trees"));
    mocks.generate
      // Filed under this course: placed by it.
      .mockResolvedValueOnce(generated([card("g1", "Sorting", { course_id: "c1" }), card("g9", "Sorting", { course_id: "c2" })]))
      // No course on the row (an older server, or a card with no offering): placed by its topic.
      .mockResolvedValueOnce(generated([card("g2", "Trees", { course_id: null })]));
    mocks.cards.mockRejectedValue(new Error("boom"));
    await user.click(goButton());
    // g9 says it belongs to another course: it is not this course's card.
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(mocks.generate).toHaveBeenCalledTimes(2);
  });

  it("a failed generation says so and moves on; a concept with no cards made is named", async () => {
    mocks.generate
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(generated([]))
      .mockResolvedValueOnce(generated([]));
    const user = await builder();
    await user.click(tile("Variables"));
    await user.click(tile("Sorting"));
    await user.click(tile("Trees"));
    await user.click(goButton());
    expect(await screen.findByText("Couldn't make cards for Sorting.")).toBeTruthy();
    expect(await screen.findByText("No cards could be made for Trees. Your course material may not cover it yet.")).toBeTruthy();
    expect(await screen.findByText("Card 1 of 2")).toBeTruthy();
    expect(mocks.generate).toHaveBeenCalledTimes(2);
  });

  it("stays in the dialog and says why when nothing could be made; the next press saves nothing twice", async () => {
    mocks.generate.mockRejectedValue(Object.assign(new Error("HTTP 429"), { status: 429 }));
    const user = await builder();
    await user.click(tile("Sorting"));
    await user.click(tile("Trees"));
    await user.click(goButton());

    await waitFor(() => expect(dialogStatus()).toMatch(/No cards could be made for this selection/));
    // The server said to slow down: it was not asked again.
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Card 1 of/)).toBeNull();
    expect(ticked()).toEqual(["Sorting", "Trees"]);
    await user.click(goButton());
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2));
    expect(mocks.create).toHaveBeenCalledTimes(1);

    // The reason is about that selection: changing it clears the line.
    await waitFor(() => expect(dialogStatus()).toMatch(/No cards could be made/));
    await user.click(tile("Trees"));
    expect(dialogStatus()).not.toMatch(/No cards could be made/);
  });
});

// ── reload and Back ───────────────────────────────────────────────────────

describe("New flashcard set: a reload, and the browser's Back", () => {
  it("a reload keeps the dialog as it was: what is ticked, the name, the options", async () => {
    const user = await builder();
    await user.click(tile("Variables"));
    await user.click(tile("Recursion"));
    await user.type(setName(), "Week 3");
    await user.click(screen.getByRole("button", { name: "In order" }));
    expect(new URLSearchParams(window.location.search).get("build")).toBe("1");

    // The reload: a fresh page on the URL as it stands.
    cleanup();
    renderPage();

    await findTile("Variables");
    expect(ticked()).toEqual(["Variables", "Recursion"]);
    expect(setName()).toHaveValue("Week 3");
    expect(screen.getByRole("button", { name: "In order" })).toHaveAttribute("aria-pressed", "true");

    // Leaving it is leaving it: the list, and a reload there stays there.
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    expect(new URLSearchParams(window.location.search).has("build")).toBe(false);
    cleanup();
    renderPage();
    expect(await screen.findByTestId("flashcards-due")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the browser's Back closes it", async () => {
    const user = await builder();
    await user.click(tile("Variables"));
    // What Back does: the marker's entry is left, and the page is told.
    act(() => {
      window.history.replaceState(null, "", "/flashcards");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await closed();
    expect(screen.getByTestId("flashcards-due")).toBeTruthy();
  });
});
