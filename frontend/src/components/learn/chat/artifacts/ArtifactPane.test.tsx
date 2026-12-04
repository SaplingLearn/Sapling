// @vitest-environment jsdom
/**
 * The artifacts pane (Chat.dc.html / Artifacts.dc.html): it lists what exists
 * (each kind only with something in it) as a gallery of miniatures, opens one
 * in place, goes full screen, copies, offers "Ask Clov", and makes things
 * through a set-up of Clov's picks. Every viewer renders from a fixture here.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const generate = vi.fn();
const make = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  generateFlashcards: (...a: unknown[]) => generate(...a) }));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), makeArtifact: (...a: unknown[]) => make(...a) }));

import type { GuideCard } from "@/lib/studyGuide/types";
import { ArtifactPane, PANE_COPY } from "./ArtifactPane";
import { ArtifactCard } from "./ArtifactCard";
import { MAKE_COPY } from "./MakeSomething";
import { LESSON_COPY } from "./LessonViews";
import { RecentArtifacts } from "./RecentArtifacts";
import { MISTAKES_COPY } from "./StudyViews";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";
import type { Artifact } from "./model";

afterEach(() => { cleanup(); generate.mockReset(); make.mockReset(); });

const LINKS: ArtifactLinks = {
  flashcards: "/flashcards?course=cs", quiz: "/quiz?course=cs&from=link", newGuide: "/study/guide?course=cs",
  guide: (id) => `/study/guide/${id}`,
};
const word = (s: number | null) => (s == null ? "Not started" : s >= 0.8 ? "Proficient" : s >= 0.3 ? "Developing" : "Getting started");

const PLAN: Artifact = { kind: "plan", id: "plan", title: "Today's plan", goal: null, ladder: false, rows: [
  { id: "a", name: "Arrays", score: 0.9, state: "done" }, { id: "b", name: "Recursion", score: 0.4, state: "now" }, { id: "c", name: "Linked lists", score: null, state: "next" }] };
const DECK: Artifact = { kind: "flashcards", id: "cards:Trees", title: "Trees flashcards", topic: "Trees", cards: [
  { id: "c1", front: "What is a leaf?", back: "A node with no children.", topic: "Trees" },
  { id: "c2", front: "Height of one node?", back: "Zero.", topic: "Trees" }] };
const GUIDE: Artifact = { kind: "guide", id: "guide:g1", title: "Midterm guide", guideId: "g1", card: { id: "g1", title: "Midterm guide", course_id: "cs", scope_label: "Midterm 1",
  goal: "exam_prep", depth: "standard", counts: { sections: 2, blocks: 4, practice: 1, minutes: 14 },
  status: "ready", new_materials: 2, bars: [{ title: "Trees", tier: "learning", weight: 2 }, { title: "Heaps", tier: "struggling", weight: 3 }] } as unknown as GuideCard };

function pane(over: Partial<React.ComponentProps<typeof ArtifactPane>> = {}) {
  const props: React.ComponentProps<typeof ArtifactPane> = {
    artifacts: [DECK, PLAN, GUIDE], label: "This session", openId: null, setOpenId: vi.fn(), wide: false, setWide: vi.fn(), onClose: vi.fn(),
    userId: "u1", courseId: "cs", topics: ["Recursion", "Trees"], links: LINKS, word, onMade: vi.fn(), ...over,
  };
  render(<ArtifactPane {...props} />);
  return props;
}

describe("the list", () => {
  it("lists what exists in the pane's order, each as a tile with its kind unless the title says it", () => {
    const p = pane();
    const tiles = within(screen.getByTestId("artifact-list")).getAllByRole("button");
    expect(tiles.map((t) => t.dataset.testid)).toEqual(["artifact-row-plan", "artifact-row-cards:Trees", "artifact-row-guide:g1"]);
    expect(tiles[0].textContent).toBe("ArraysRecursionLinked listsToday's plan");
    expect(tiles[1].textContent).toBe("QuestionWhat is a leaf?Trees flashcards");
    expect(tiles[2].textContent).toContain("Midterm guideStudy guide");
    fireEvent.click(tiles[2]);
    expect(p.setOpenId).toHaveBeenCalledWith("guide:g1");
  });

  it("keeps the session's own apart from what the course holds", () => {
    const made: Artifact = { kind: "example", id: "made:x1", title: "Base cases", storedId: "x1", topic: "Recursion", sessionId: "s1", problem: "p", steps: [] };
    const older: Artifact = { ...made, id: "made:x0", storedId: "x0", title: "Loops", sessionId: "s0" };
    pane({ artifacts: [DECK, PLAN, GUIDE, made, older], sessionId: "s1" });
    const ids = (group: string) => within(screen.getByTestId(group)).getAllByRole("button").map((t) => t.dataset.testid);
    expect(within(screen.getByTestId("artifact-group-session")).getByRole("heading").textContent).toBe(PANE_COPY.session);
    expect(ids("artifact-group-session")).toEqual(["artifact-row-plan", "artifact-row-made:x1"]);
    // an artifact another session made is the course's, like the student's decks and guides
    expect(ids("artifact-group-course")).toEqual(["artifact-row-cards:Trees", "artifact-row-made:x0", "artifact-row-guide:g1"]);
  });

  it("is one ungrouped gallery where there is no session (the course page)", () => {
    pane({ canDock: false });
    expect(screen.queryByTestId("artifact-group-session")).toBeNull();
    expect(within(screen.getByTestId("artifact-list")).getAllByRole("button")).toHaveLength(3);
  });

  it("makes nothing while a graded question is open", () => {
    const p = pane({ held: true });
    expect(screen.getByTestId("artifact-make-held").textContent).toBe(MAKE_COPY.held);
    for (const kind of ["cards", "example", "trace", "diagram", "sheet"]) expect(screen.getByTestId(`artifact-make-${kind}`)).toBeDisabled();
    fireEvent.click(screen.getByTestId("artifact-make-example"));
    expect(p.setOpenId).not.toHaveBeenCalled();
    // what already exists still opens
    fireEvent.click(screen.getByTestId("artifact-row-plan"));
    expect(p.setOpenId).toHaveBeenCalledWith("plan");
  });

  it("holds a set-up that was already open when the question came", () => {
    pane({ held: true, openId: "setup:example" });
    fireEvent.click(screen.getByTestId("artifact-make-example-go"));
    expect(make).not.toHaveBeenCalled();
    expect(screen.getByTestId("artifact-setup").textContent).toContain(MAKE_COPY.held);
  });

  it("says how to get one when there is nothing, and names a failed read", () => {
    pane({ artifacts: [], failed: ["notes"] });
    expect(screen.getByText(PANE_COPY.empty)).toBeTruthy();
    expect(screen.queryByTestId("artifact-list")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Couldn't load your notes.");
  });

  it("closes through its own control", () => {
    const p = pane({ closeTestId: "tutor-panel-hide" });
    fireEvent.click(screen.getByTestId("tutor-panel-hide"));
    expect(p.onClose).toHaveBeenCalled();
  });
});

describe("one artifact", () => {
  it("opens in place with Back and full screen", () => {
    const p = pane({ openId: "plan" });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Today's plan");
    expect(screen.getByTestId("artifact-plan-b").getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("artifact-plan").textContent).toContain("1/3 checked");
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(p.setWide).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByTestId("artifact-pane-back"));
    expect(p.setOpenId).toHaveBeenCalledWith(null);
  });

  it("has no dock control where there is nothing to dock beside", () => {
    pane({ openId: "plan", wide: true, canDock: false });
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
    expect(screen.queryByTestId("artifact-pane-wide")).toBeNull();
  });

  it("copies what has text, and asks Clov from the footer in a session", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onAsk = vi.fn();
    const SUM: Artifact = { kind: "summary", id: "summary", title: "Session summary", ladder: false, rows: [{ id: "b", name: "Recursion", score: 0.4, start: 0.1, state: "done" }] };
    pane({ artifacts: [SUM], openId: "summary", onAsk });
    expect(screen.getByTestId("artifact-summary").textContent).toContain("Recursion moved up");
    fireEvent.click(screen.getByTestId("artifact-pane-copy"));
    expect(writeText).toHaveBeenCalledWith("Recursion");
    await waitFor(() => expect(screen.getByTestId("artifact-pane-copy").textContent).toBe(PANE_COPY.copied));
    fireEvent.click(within(screen.getByTestId("artifact-pane-ask")).getByRole("button", { name: "Give me a practice set" }));
    expect(onAsk).toHaveBeenCalledWith("Give me a practice set");
  });

  it("has no Copy or Ask Clov where there is nothing to take or no one to ask", () => {
    pane({ openId: "plan" });
    expect(screen.queryByTestId("artifact-pane-copy")).toBeNull();
    expect(screen.queryByTestId("artifact-pane-ask")).toBeNull();
  });
});

describe("Make something", () => {
  it("opens a set-up with Clov's picks, then adds cards through the Flashcards generator and opens the set", async () => {
    generate.mockResolvedValue({ flashcards: [{ id: "n1" }, { id: "n2" }], withheld: 1 });
    const first = pane();
    fireEvent.click(screen.getByTestId("artifact-make-cards"));
    expect(first.setOpenId).toHaveBeenCalledWith("setup:flashcards");
    cleanup();
    const p = pane({ openId: "setup:flashcards" });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("New flashcards");
    expect(screen.getByTestId("artifact-setup").textContent).toContain(MAKE_COPY.lead("Recursion"));
    expect(screen.getByRole("status").textContent).toBe(MAKE_COPY.picks);
    fireEvent.click(screen.getByTestId("artifact-make-topic-Trees"));
    fireEvent.click(screen.getByTestId("artifact-make-count-10"));
    expect(screen.getByRole("status").textContent).toBe(MAKE_COPY.changed(2));
    // a deck on that topic is added to, not copied
    expect(screen.getByText(MAKE_COPY.existing("Trees", 2))).toBeTruthy();
    fireEvent.click(screen.getByTestId("artifact-make-cards-go"));
    expect(generate).toHaveBeenCalledWith("u1", "Trees", 10, undefined, "cs");
    await waitFor(() => expect(p.onMade).toHaveBeenCalledWith(MAKE_COPY.cardsMade(2, "Trees"), "cards:Trees"));
    expect(screen.getByRole("status").textContent).toBe(`${MAKE_COPY.cardsMade(2, "Trees")} ${MAKE_COPY.withheld(1)}`);
  });

  it("resets to Clov's picks", () => {
    pane({ openId: "setup:example" });
    fireEvent.click(screen.getByTestId("artifact-make-topic-Trees"));
    fireEvent.click(screen.getByRole("button", { name: MAKE_COPY.reset }));
    expect(screen.getByTestId("artifact-make-topic-Recursion").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: MAKE_COPY.reset })).toBeNull();
  });

  it("links a study guide, a practice set and notes where they are made, and hides a hidden place", () => {
    pane({ links: { ...LINKS, newGuide: null, quiz: null } });
    const box = screen.getByTestId("artifact-make");
    expect(within(box).queryByRole("link", { name: "Study guide" })).toBeNull();
    expect(within(box).queryByRole("link", { name: "Practice set" })).toBeNull();
    expect(within(box).getByRole("link", { name: "Notes" }).getAttribute("href")).toBe("/notetaker");
  });

  it("makes a lesson artifact on the chosen topic and opens it", async () => {
    make.mockResolvedValue({ artifact: { id: "a9", kind: "sheet" } });
    const p = pane({ sessionId: "s1", openId: "setup:sheet" });
    expect(screen.queryByTestId("artifact-make-count-5")).toBeNull(); // a count is the cards' alone
    fireEvent.click(screen.getByTestId("artifact-make-sheet-go"));
    expect(make).toHaveBeenCalledWith("u1", "cs", "sheet", "Recursion", "s1");
    await waitFor(() => expect(p.onMade).toHaveBeenCalledWith(MAKE_COPY.made("Cheat sheet"), "made:a9"));
  });

  it("says what went wrong when the server refuses", async () => {
    make.mockRejectedValue(Object.assign(new Error("409"), { status: 409, body: { detail: "This includes one of your open learning checks." } }));
    pane({ openId: "setup:example" });
    fireEvent.click(screen.getByTestId("artifact-make-example-go"));
    await waitFor(() => expect(screen.getByRole("status").textContent).not.toBe(MAKE_COPY.picks));
  });

  it("offers only flashcards without a course, and nothing to make off a session", () => {
    pane({ courseId: null });
    expect(within(screen.getByTestId("artifact-make")).queryByTestId("artifact-make-example")).toBeNull();
    expect(screen.getByTestId("artifact-make-cards")).toBeTruthy();
    cleanup();
    pane({ canDock: false, wide: true });
    expect(screen.queryByTestId("artifact-make")).toBeNull();
  });

  it("shows the crisis card in place of the set-up when the generator answers with it", async () => {
    generate.mockResolvedValue({ crisis_support: { version: "1", title: "You're not alone", intro: ["We're here."], resources_heading: "Talk to someone", resources: [], closing: [] } });
    pane({ openId: "setup:flashcards" });
    fireEvent.click(screen.getByTestId("artifact-make-cards-go"));
    await waitFor(() => expect(screen.queryByTestId("artifact-setup")).toBeNull());
    expect(screen.getByText("You're not alone")).toBeTruthy();
  });
});

describe("outside the pane", () => {
  it("the home's Recent artifacts: one row of up to three tiles, nothing when empty", () => {
    const onOpen = vi.fn();
    render(<RecentArtifacts artifacts={Array.from({ length: 8 }, (_, k) => ({ ...DECK, id: `d${k}` }))} onOpen={onOpen} />);
    const box = screen.getByTestId("chat-home-recent-artifacts");
    expect(within(box).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("artifact-row-d2"));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "d2" }));
    cleanup();
    render(<RecentArtifacts artifacts={[]} onOpen={onOpen} />);
    expect(screen.queryByTestId("chat-home-recent-artifacts")).toBeNull();
  });

  it("a chat message's card: View, or Open while it is open", () => {
    const onOpen = vi.fn();
    render(<ArtifactCard a={DECK} open={false} onOpen={onOpen} />);
    const card = screen.getByTestId("artifact-card-cards:Trees");
    expect(card.textContent).toContain("2 cards");
    expect(card.textContent).toContain("View");
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalled();
    cleanup();
    render(<ArtifactCard a={DECK} open onOpen={onOpen} />);
    expect(screen.getByTestId("artifact-card-cards:Trees").textContent).toContain("Open");
  });
});

describe("the viewers render their typed shape", () => {
  const view = (a: Artifact) => render(<ArtifactView a={a} links={LINKS} word={word} onOpen={vi.fn()} />);

  it("a worked example reveals one step at a time", () => {
    view({ kind: "example", id: "ex", title: "Sum a list", problem: "sum([2,3])", steps: [
      { title: "Base case", math: "sum([]) = 0", why: "An empty list adds to nothing." },
      { title: "Recurse", math: "2 + sum([3])", why: "Take the head off." }] });
    expect(screen.getByText("1 of 2 steps")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show next step" }));
    expect(screen.getByText("2 + sum([3])")).toBeTruthy();
  });

  it("a step-through starts before the first call and moves the stack with Step", () => {
    view({ kind: "trace", id: "tr", title: "fact(2)", code: "def fact(n):\n  return 1 if n == 0 else n * fact(n - 1)", steps: [
      { line: 0, frames: [{ call: "fact(2)", state: "running" }], caption: "fact(2) starts." },
      { line: 1, frames: [{ call: "fact(2)", state: "waiting" }, { call: "fact(1)", state: "returned", value: "1" }], caption: "fact(1) returns." }] });
    expect(screen.getByText(LESSON_COPY.notStarted)).toBeTruthy();
    expect(screen.getByText(LESSON_COPY.empty)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    expect(screen.getByRole("status").textContent).toBe("fact(2) starts.");
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    expect(screen.getByRole("status").textContent).toBe("fact(1) returns.");
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(screen.getByText("fact(1) = 1")).toBeTruthy(); // returned so far
  });

  it("shows a worked example's result on its last step, tagged code and a sheet's template", () => {
    view({ kind: "example", id: "ex", title: "Sum", problem: "sum(3)", result: "sum(3) returns 6.", steps: [
      { title: "Base", math: "sum(0) = 0", why: "Nothing to add." }, { title: "Unwind", math: "3 + 2 + 1", why: "Add back up." }] });
    expect(screen.queryByTestId("artifact-example-result")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show next step" }));
    expect(screen.getByTestId("artifact-example-result").textContent).toBe("sum(3) returns 6.");
    cleanup();
    view({ kind: "trace", id: "tr", title: "f", code: "def f(n):\n  return 0", tags: { "1": "base case" }, steps: [
      { line: 0, frames: [{ call: "f(1)", state: "running" }], caption: "Starts." }] });
    expect(screen.getByTestId("code-tag-1").textContent).toBe("base case");
    cleanup();
    view({ kind: "sheet", id: "sh", title: "Recursion", takeaways: ["Base case first."], columns: [], rows: [], traps: [],
      template: { title: "Any recursive function", code: "def f(n):\n  if n == 0: return base", tags: { "1": "base case" } } });
    expect(screen.getByTestId("artifact-sheet-template").textContent).toContain("Any recursive function");
    expect(screen.getByTestId("code-tag-1").textContent).toBe("base case");
  });

  it("a summary's readouts and next-time plan, a material's slides and a miss's source", () => {
    view({ kind: "summary", id: "summary", title: "Session summary", ladder: false, rows: [{ id: "a", name: "Arrays", score: 0.9, start: 0.5, state: "done" }],
      stats: { graded: 3, firstTime: 2, hints: 1 }, nextTime: "If stuck, then base case first." });
    const summary = screen.getByTestId("artifact-summary").textContent ?? "";
    expect(summary).toContain("right first time");
    expect(summary).toContain("hints used");
    expect(summary).toContain("If stuck, then base case first.");
    cleanup();
    view({ kind: "material", id: "material:d1", title: "L7.pdf", category: "slides", pages: 14 });
    expect(screen.getByTestId("artifact-material").textContent).toContain("14 slides");
    cleanup();
    view({ kind: "mistakes", id: "mk", title: "Misses", items: [{ id: "m1", concept: "Trees", when: "Nov 18", question: "Q?", yours: "1", right: "0", why: null, source: "quiz" }] });
    expect(screen.getByTestId("artifact-mistakes").textContent).toContain("Trees · Nov 18 · from Quiz");
  });

  it("a diagram, a cheat sheet and a mistake log", () => {
    view({ kind: "diagram", id: "dg", title: "Find 7", columns: ["Array", "List"], rows: [{ label: "Index", cells: ["O(1)", "O(n)"] }],
      tracks: [{ label: "Array", steps: [{ cells: [{ label: "7", on: true }], caption: "One jump." }] }] });
    expect(screen.getByTestId("artifact-diagram").textContent).toContain("What each one costs");
    cleanup();
    view({ kind: "sheet", id: "sh", title: "Costs", takeaways: ["Arrays index in O(1)."], columns: ["A", "B"], rows: [], traps: [{ title: "Off by one", fix: "Stop at n - 1." }] });
    expect(screen.getByTestId("artifact-sheet").textContent).toContain("Stop at n - 1.");
    cleanup();
    view({ kind: "mistakes", id: "mk", title: "Misses", items: [{ id: "m1", concept: "Trees", when: "Today", question: "Height of a leaf?", yours: "1", right: "0", why: null }] });
    expect(screen.getByTestId("artifact-mistakes").textContent).toContain("Right answer: 0");
    expect(screen.getByTestId("artifact-mistakes").textContent).toContain(MISTAKES_COPY.count(1, 1));
  });
});
