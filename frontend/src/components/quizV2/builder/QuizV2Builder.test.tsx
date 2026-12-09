// @vitest-environment jsdom
/**
 * The Quiz Builder (Phase 3 step 12; `Quiz Launcher 7.dc.html`; §9.1).
 *
 * The Builder's only job is to let a student find concepts and carry them
 * forward, so these tests are about the three ways that fails: a shelf that
 * disagrees with the roadmap's, a search that hides something it matched,
 * and a tray that loses what was picked.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ToastProvider";

import { QuizV2Builder } from "./QuizV2Builder";
import {
  UNSHELVED,
  appearsOn,
  conceptCount,
  examsIn,
  filtered,
  focusOptions,
  mapLayout,
  nameMatches,
  shelves,
  statusLine,
} from "./builderModel";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

afterEach(() => cleanup());

const tile = (over: Partial<QuizV2ConceptTile>): QuizV2ConceptTile => ({
  concept_id: "n1",
  name: "Meiosis",
  mastery: 0.3,
  stale: false,
  need: 1,
  unit: "Cell Division",
  exams: [],
  ...over,
});

const TILES: QuizV2ConceptTile[] = [
  tile({ concept_id: "n1", name: "Meiosis", mastery: 0.28, misconception: true, exams: ["Midterm 2"] }),
  tile({ concept_id: "n2", name: "Mitosis", mastery: 0.5 }),
  tile({ concept_id: "n3", name: "Osmosis", mastery: 0.9, unit: "Cell Structure", exams: ["Final"] }),
];

function view(props: Partial<React.ComponentProps<typeof QuizV2Builder>> = {}) {
  const onSelected = vi.fn();
  const onSetUp = vi.fn();
  // The app's toast is the root layout's; the Builder says "Added…" with it.
  render(
    <ToastProvider>
      <QuizV2Builder
        concepts={TILES}
        selected={[]}
        onSelected={onSelected}
        onSetUp={onSetUp}
        {...props}
      />
    </ToastProvider>,
  );
  return { onSelected, onSetUp };
}

// ── the shelves are the course's ────────────────────────────────────────────

it("shelves concepts by their unit", () => {
  const racks = shelves(TILES);
  expect(racks.map((s) => s.name)).toEqual(["Cell Division", "Cell Structure"]);
  expect(racks[0].tiles).toHaveLength(2);
});

it("keeps the order the learner model put them in", () => {
  // `need` order arrives from the server, so the shelf it would have
  // chosen is the one at the top of the page.
  const racks = shelves([TILES[2], TILES[0]]);
  expect(racks.map((s) => s.name)).toEqual(["Cell Structure", "Cell Division"]);
});

it("gives a course with no outline one shelf rather than none", () => {
  const racks = shelves([tile({ unit: "" })]);
  expect(racks[0].name).toBe(UNSHELVED);
});

it("reports how far along a shelf is", () => {
  expect(shelves(TILES)[0].progress).toBeCloseTo(0.39, 2);
});

it("collects the exams a shelf is on", () => {
  expect(shelves(TILES)[0].exams).toEqual(["Midterm 2"]);
  expect(examsIn(TILES)).toEqual(["Midterm 2", "Final"]);
});

it("draws a shelf with its count and progress", () => {
  view();
  const shelf = screen.getByTestId("quiz-v2-builder-shelf-Cell Division");
  expect(shelf).toHaveTextContent("Cell Division: 2");
  expect(shelf).toHaveTextContent("39%");
});

// ── finding things ──────────────────────────────────────────────────────────

it("searches names and units together", () => {
  // A student searching "cell" means the unit as often as the name.
  expect(filtered(TILES, "mito", null).map((t) => t.concept_id)).toEqual(["n2"]);
  expect(filtered(TILES, "cell structure", null).map((t) => t.concept_id)).toEqual(["n3"]);
});

it("focuses on one exam", () => {
  expect(filtered(TILES, "", "Final").map((t) => t.concept_id)).toEqual(["n3"]);
});

it("says so when a search finds nothing, rather than showing a blank page", () => {
  view();
  fireEvent.change(screen.getByTestId("quiz-v2-builder-search"), {
    target: { value: "zzz" },
  });
  expect(screen.getByTestId("quiz-v2-builder-empty")).toHaveTextContent("Nothing matches");
});

it("says something different when the course is empty", () => {
  view({ concepts: [] });
  expect(screen.getByTestId("quiz-v2-builder-empty")).toHaveTextContent("Upload something");
});

// ── what a card says ────────────────────────────────────────────────────────

it("says the tier and the one thing worth acting on", () => {
  expect(statusLine(TILES[0])).toBe("Struggling · Weak point");
  expect(statusLine(TILES[1])).toBe("Learning");
  expect(statusLine(tile({ mastery: 0 }))).toBe("Ready to learn");
});

it("tags a concept with its exam", () => {
  view();
  expect(screen.getByTestId("quiz-v2-builder-concept-n1")).toHaveTextContent("Midterm 2");
});

// ── the tray ────────────────────────────────────────────────────────────────

/** What the Builder asked the tray to become, given what it held. */
const applied = (onSelected: ReturnType<typeof vi.fn>, current: string[]) =>
  onSelected.mock.calls.at(-1)![0](current);

it("adds a concept by clicking it", () => {
  const { onSelected } = view();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-concept-n2"));
  expect(applied(onSelected, [])).toEqual(["n2"]);
});

it("takes one back out", () => {
  const { onSelected } = view({ selected: ["n1", "n2"] });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-concept-n1"));
  expect(applied(onSelected, ["n1", "n2"])).toEqual(["n2"]);
});

it("keeps both of two picks made in the same render", () => {
  // Two clicks before React re-renders both read the same `selected`
  // prop, so a computed array would drop the first — which is exactly
  // what clicking quickly down a shelf does.
  const { onSelected } = view();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-concept-n1"));
  fireEvent.click(screen.getByTestId("quiz-v2-builder-concept-n2"));
  const first = onSelected.mock.calls[0][0]([]);
  expect(onSelected.mock.calls[1][0](first)).toEqual(["n1", "n2"]);
});

it("adds a whole unit without throwing away what was picked", () => {
  // "Quiz unit" after picking two concepts means "and these too".
  const { onSelected } = view({ selected: ["n3"] });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-quiz-unit-Cell Division"));
  expect(applied(onSelected, ["n3"])).toEqual(["n3", "n1", "n2"]);
});

it("adds a unit's concepts only once", () => {
  const { onSelected } = view({ selected: ["n1"] });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-quiz-unit-Cell Division"));
  expect(applied(onSelected, ["n1"])).toEqual(["n1", "n2"]);
});

it("names what is in the tray", () => {
  view({ selected: ["n1"] });
  expect(screen.getByTestId("quiz-v2-builder-chip-n1")).toHaveTextContent("Meiosis");
});

it("has no tray until something is chosen", () => {
  // The prototype draws it only with a selection: an empty tray would be a
  // Set up quiz button that cannot be pressed.
  view();
  expect(screen.queryByTestId("quiz-v2-builder-tray")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-builder-setup")).toBeNull();
});

it("carries the tray to Setup", () => {
  const { onSetUp } = view({ selected: ["n1"] });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-setup"));
  expect(onSetUp).toHaveBeenCalled();
});

it("marks a picked concept as checked, not just coloured", () => {
  view({ selected: ["n1"] });
  expect(screen.getByTestId("quiz-v2-builder-concept-n1")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(screen.getByTestId("quiz-v2-builder-concept-n2")).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

// ── the way out ─────────────────────────────────────────────────────────────

it("draws the Map in the page, not on another one", () => {
  const onMap = vi.fn();
  view({ onMap });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-view-map"));
  expect(screen.getByTestId("quiz-v2-builder-map-view")).toBeInTheDocument();
  expect(onMap).not.toHaveBeenCalled();
});

it("still hands Map to the caller when asked to", () => {
  const onMap = vi.fn();
  view({ onMap, inlineMap: false });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-view-map"));
  expect(onMap).toHaveBeenCalled();
  expect(screen.queryByTestId("quiz-v2-builder-map-view")).toBeNull();
});

it("goes back where the student came from", () => {
  const onBack = vi.fn();
  view({ onBack, backLabel: "Study Hub" });
  expect(screen.getByTestId("quiz-v2-builder-back")).toHaveTextContent("Study Hub");
  fireEvent.click(screen.getByTestId("quiz-v2-builder-back"));
  expect(onBack).toHaveBeenCalled();
});

it("hides the focus filter when the course has no exams", () => {
  view({ concepts: [tile({ exams: [] })] });
  expect(screen.queryByTestId("quiz-v2-builder-focus")).toBeNull();
});

// ── the model behind the menus and the map ──────────────────────────────────

it("offers All material, then each exam with how many concepts it covers", () => {
  expect(focusOptions(TILES)).toEqual([
    { key: null, label: "All material", sub: "Every concept in the course" },
    { key: "Midterm 2", label: "Midterm 2", sub: "1 concept" },
    { key: "Final", label: "Final", sub: "1 concept" },
  ]);
  expect(conceptCount(4)).toBe("4 concepts");
});

it("matches names only for the search rows", () => {
  expect(nameMatches(TILES, "mei").map((t) => t.concept_id)).toEqual(["n1"]);
  // The unit is not a name: "cell" belongs to the shelves, not the rows.
  expect(nameMatches(TILES, "cell")).toEqual([]);
  expect(nameMatches(TILES, "  ")).toEqual([]);
});

it("says where a concept appears", () => {
  expect(appearsOn(["Midterm 2", "Final"])).toBe("Midterm 2 and the Final");
  expect(appearsOn(["Midterm 2"])).toBe("Midterm 2");
});

it("lays units out in rows of three and every mark inside the canvas", () => {
  const four = Array.from({ length: 4 }, (_, i) =>
    tile({ concept_id: `u${i}`, name: `U${i}`, unit: `Unit ${i}` }),
  );
  const layout = mapLayout(shelves(four));
  expect(layout.units).toHaveLength(4);
  // Three to a row, so the fourth starts a new one, back at the left.
  expect(layout.units[3].y).toBeGreaterThan(layout.units[0].y);
  expect(layout.units[3].x).toBe(layout.units[0].x);
  for (const unit of layout.units) {
    for (const m of unit.marks) {
      expect(m.x).toBeLessThan(layout.width);
      expect(m.y).toBeLessThan(layout.height);
    }
  }
});
