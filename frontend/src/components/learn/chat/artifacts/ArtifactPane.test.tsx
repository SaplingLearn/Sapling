// @vitest-environment jsdom
/**
 * The artifacts pane (`tutor_chat`): it lists what exists (each kind only with
 * something in it), opens one in place, goes full screen, and makes flashcards
 * through the Flashcards generator. Every viewer renders from a fixture here,
 * the four with no source yet included, so the agent that fills one has a
 * viewer that is already tested.
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const generate = vi.fn();
const rate = vi.fn();
const make = vi.fn();
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  generateFlashcards: (...a: unknown[]) => generate(...a), rateFlashcard: (...a: unknown[]) => rate(...a) }));
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), makeArtifact: (...a: unknown[]) => make(...a) }));

import type { GuideCard } from "@/lib/studyGuide/types";
import { ArtifactPane, PANE_COPY } from "./ArtifactPane";
import { MAKE_COPY } from "./MakeSomething";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";
import type { Artifact } from "./model";

afterEach(() => { cleanup(); generate.mockReset(); rate.mockReset(); make.mockReset(); });

const LINKS: ArtifactLinks = {
  flashcards: "/flashcards?course=cs", quiz: "/quiz?course=cs&from=link", newGuide: "/study/guide?course=cs",
  guide: (id) => `/study/guide/${id}`, note: (id) => `/notetaker?note=${id}`, library: "/library",
};
const word = (s: number | null) => (s == null ? "Not started" : s >= 0.8 ? "Proficient" : s >= 0.3 ? "Developing" : "Getting started");

const PLAN: Artifact = { kind: "plan", id: "plan", title: "Today's plan", goal: null, ladder: false, rows: [
  { id: "a", name: "Arrays", score: 0.9, state: "done" }, { id: "b", name: "Recursion", score: 0.4, state: "now" }, { id: "c", name: "Linked lists", score: null, state: "next" }] };
const DECK: Artifact = { kind: "flashcards", id: "cards:Trees", title: "Trees flashcards", topic: "Trees", cards: [
  { id: "c1", front: "What is a leaf?", back: "A node with no children.", topic: "Trees", lastRating: null },
  { id: "c2", front: "Height of one node?", back: "Zero.", topic: "Trees", lastRating: null }] };
const GUIDE: Artifact = { kind: "guide", id: "guide:g1", title: "Midterm guide", guide: { id: "g1", title: "Midterm guide", course_id: "cs", scope_label: "Midterm 1",
  status: "ready", new_materials: 2, bars: [{ title: "Trees", tier: "learning", weight: 2 }] } as unknown as GuideCard };

function pane(over: Partial<React.ComponentProps<typeof ArtifactPane>> = {}) {
  const props: React.ComponentProps<typeof ArtifactPane> = {
    artifacts: [DECK, PLAN, GUIDE], label: "This session", openId: null, setOpenId: vi.fn(), wide: false, setWide: vi.fn(), onClose: vi.fn(),
    userId: "u1", courseId: "cs", topics: ["Recursion", "Trees"], links: LINKS, word, onMade: vi.fn(), ...over,
  };
  render(<ArtifactPane {...props} />);
  return props;
}

describe("the list", () => {
  it("lists what exists in the pane's order, each as a tile with its kind", () => {
    const p = pane();
    const tiles = within(screen.getByTestId("artifact-list")).getAllByRole("button");
    expect(tiles.map((t) => t.dataset.testid)).toEqual(["artifact-row-plan", "artifact-row-cards:Trees", "artifact-row-guide:g1"]);
    expect(tiles[1].textContent).toContain("Flashcards · 2 cards");
    fireEvent.click(tiles[2]);
    expect(p.setOpenId).toHaveBeenCalledWith("guide:g1");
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

  it("rates a flashcard through Flashcards, only once flipped, then moves on", async () => {
    rate.mockResolvedValue({});
    pane({ openId: "cards:Trees" });
    fireEvent.click(screen.getByTestId("artifact-rate-easy"));
    expect(rate).not.toHaveBeenCalled(); // not flipped yet
    fireEvent.click(screen.getByTestId("artifact-card"));
    expect(screen.getByTestId("artifact-card").textContent).toContain("A node with no children.");
    fireEvent.click(screen.getByTestId("artifact-rate-easy"));
    expect(rate).toHaveBeenCalledWith("u1", "c1", 3);
    await waitFor(() => expect(screen.getByText("Card 2 of 2")).toBeTruthy());
    expect(screen.getByRole("link", { name: "Open in Flashcards" }).getAttribute("href")).toBe("/flashcards?course=cs");
  });

  it("opens a study guide in Study rather than copying it", () => {
    pane({ openId: "guide:g1" });
    expect(screen.getByText("2 new lectures since it was made")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open in Study guides" }).getAttribute("href")).toBe("/study/guide/g1");
  });
});

describe("Make something", () => {
  it("adds cards through the Flashcards generator and refreshes the list", async () => {
    generate.mockResolvedValue({ flashcards: [{ id: "n1" }, { id: "n2" }], withheld: 1 });
    const p = pane();
    fireEvent.click(screen.getByTestId("artifact-make-cards"));
    fireEvent.click(screen.getByRole("button", { name: "Trees" }));
    fireEvent.click(screen.getByRole("radio", { name: "10 cards" }));
    fireEvent.click(screen.getByTestId("artifact-make-cards-go"));
    expect(generate).toHaveBeenCalledWith("u1", "Trees", 10, undefined, "cs");
    await waitFor(() => expect(p.onMade).toHaveBeenCalledWith(MAKE_COPY.cardsMade(2, "Trees")));
    expect(screen.getByRole("status").textContent).toBe(`${MAKE_COPY.cardsMade(2, "Trees")} ${MAKE_COPY.withheld(1)}`);
  });

  it("links a study guide, a quiz and notes where they are made, and hides a hidden place", () => {
    pane({ links: { ...LINKS, newGuide: null, quiz: null } });
    const make = screen.getByTestId("artifact-make");
    expect(within(make).queryByRole("link", { name: "Study guide" })).toBeNull();
    expect(within(make).queryByRole("link", { name: "Practice quiz" })).toBeNull();
    expect(within(make).getByRole("link", { name: "Notes" }).getAttribute("href")).toBe("/notetaker");
  });

  it("makes a lesson artifact on a typed topic and opens it", async () => {
    make.mockResolvedValue({ artifact: { id: "a9", kind: "sheet" } });
    const p = pane({ sessionId: "s1" });
    fireEvent.click(screen.getByTestId("artifact-make-sheet"));
    fireEvent.change(screen.getByTestId("artifact-make-topic"), { target: { value: "  Heaps  " } });
    expect(screen.queryByRole("radio", { name: "5 cards" })).toBeNull(); // a count is the cards' alone
    fireEvent.click(screen.getByTestId("artifact-make-sheet-go"));
    expect(make).toHaveBeenCalledWith("u1", "cs", "sheet", "Heaps", "s1");
    await waitFor(() => expect(p.onMade).toHaveBeenCalledWith(MAKE_COPY.made("Cheat sheet"), "made:a9"));
  });

  it("says what went wrong when the server refuses", async () => {
    make.mockRejectedValue(Object.assign(new Error("409"), { status: 409, body: { detail: "This includes one of your open learning checks." } }));
    pane();
    fireEvent.click(screen.getByTestId("artifact-make-example"));
    fireEvent.click(screen.getByTestId("artifact-make-example-go"));
    await waitFor(() => expect(screen.getByRole("status").textContent).not.toBe(""));
  });

  it("offers only flashcards without a course", () => {
    pane({ courseId: null });
    expect(within(screen.getByTestId("artifact-make")).queryByTestId("artifact-make-example")).toBeNull();
    expect(screen.getByTestId("artifact-make-cards")).toBeTruthy();
  });

  it("shows the crisis card in place of the result when the generator answers with it", async () => {
    generate.mockResolvedValue({ crisis_support: { version: "1", title: "You're not alone", intro: ["We're here."], resources_heading: "Talk to someone", resources: [], closing: [] } });
    pane();
    fireEvent.click(screen.getByTestId("artifact-make-cards"));
    fireEvent.click(screen.getByTestId("artifact-make-cards-go"));
    await waitFor(() => expect(screen.queryByTestId("artifact-make")).toBeNull());
    expect(screen.getByText("You're not alone")).toBeTruthy();
  });
});

describe("deleting", () => {
  const SHEET: Artifact = { kind: "sheet", id: "made:a1", storedId: "a1", title: "Heaps", takeaways: ["Root is the min."], columns: [], rows: [], traps: [] };

  it("asks once, then deletes a made artifact and goes back to the list", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    const p = pane({ artifacts: [SHEET, PLAN], openId: "made:a1", onDelete });
    fireEvent.click(screen.getByTestId("artifact-pane-delete"));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId("artifact-pane-delete").textContent).toBe(PANE_COPY.confirmDelete);
    fireEvent.click(screen.getByTestId("artifact-pane-delete"));
    expect(onDelete).toHaveBeenCalledWith(SHEET);
    await waitFor(() => expect(p.setOpenId).toHaveBeenCalledWith(null));
  });

  it("offers no delete on what is not the student's to delete", () => {
    pane({ openId: "plan", onDelete: vi.fn() });
    expect(screen.queryByTestId("artifact-pane-delete")).toBeNull();
  });
});

describe("the viewers render their typed shape", () => {
  const view = (a: Artifact) => render(<ArtifactView a={a} links={LINKS} word={word} onRate={rate} />);

  it("a worked example reveals one step at a time", () => {
    view({ kind: "example", id: "ex", title: "Sum a list", problem: "sum([2,3])", steps: [
      { title: "Base case", math: "sum([]) = 0", why: "An empty list adds to nothing." },
      { title: "Recurse", math: "2 + sum([3])", why: "Take the head off." }] });
    expect(screen.getByText("1 of 2 steps")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show next step" }));
    expect(screen.getByText("2 + sum([3])")).toBeTruthy();
  });

  it("a step-through moves the stack with Step", () => {
    view({ kind: "trace", id: "tr", title: "fact(2)", code: "def fact(n):\n  return 1 if n == 0 else n * fact(n - 1)", steps: [
      { line: 0, frames: [{ call: "fact(2)", state: "running" }], caption: "fact(2) starts." },
      { line: 1, frames: [{ call: "fact(2)", state: "waiting" }, { call: "fact(1)", state: "running" }], caption: "fact(1) starts." }] });
    expect(screen.getByRole("status").textContent).toBe("fact(2) starts.");
    fireEvent.click(screen.getByRole("button", { name: "Step" }));
    expect(screen.getByRole("status").textContent).toBe("fact(1) starts.");
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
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
  });
});
