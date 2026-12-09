// @vitest-environment jsdom
/**
 * The Builder's frames (`Quiz Launcher 7.dc.html`, 7.1 to 7.13): each one's
 * state reached the way a student reaches it, and its copy asserted
 * verbatim. 7.10 (the diagnostic) is not built, so one test says nothing of
 * it renders.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ToastProvider";
import { twStyle } from "@/test-utils/twStyle";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { QuizV2Builder } from "./QuizV2Builder";
import type { QuizV2BuilderProps } from "./QuizV2Builder";
import type { BuilderCourse, BuilderDetail } from "./builderModel";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tile = (over: Partial<QuizV2ConceptTile>): QuizV2ConceptTile => ({
  concept_id: "n1",
  name: "Meiosis",
  mastery: 0.28,
  stale: false,
  need: 1,
  unit: "Cell Division",
  exams: ["Midterm 2"],
  ...over,
});

const DIVISION = ["Cell cycle", "Checkpoints", "Mitosis", "Meiosis", "Cytokinesis"];
const TILES: QuizV2ConceptTile[] = [
  ...DIVISION.map((name, i) =>
    tile({
      concept_id: `d${i}`,
      name,
      mastery: name === "Meiosis" ? 0.28 : 0.5,
      misconception: name === "Meiosis",
      stale: name === "Checkpoints",
      exams: ["Midterm 2"],
    }),
  ),
  tile({ concept_id: "s1", name: "Osmosis", unit: "Cell Structure", mastery: 0.9, exams: ["Final"] }),
  tile({ concept_id: "g1", name: "Mutations", unit: "Genetics", mastery: 0, exams: [] }),
];

const COURSES: BuilderCourse[] = [
  { id: "bio", label: "BIO 201", name: "Cell Biology", exam: "Midterm 2 in 9 days" },
  { id: "math", label: "MATH 151", name: "Calculus I", exam: "Midterm 1 in 16 days" },
  { id: "phil", label: "PHIL 110", name: "Intro to Philosophy" },
];

const DETAILS: Record<string, BuilderDetail> = {
  d3: {
    standing: "You understand the stages of meiosis but mix up sister chromatids.",
    prerequisites: [{ concept_id: "d2", name: "Mitosis", mastery: 0.36 }],
  },
};

function view(props: Partial<QuizV2BuilderProps> = {}) {
  const onSelected = vi.fn();
  const onSetUp = vi.fn();
  // The app's toast is the root layout's; the Builder says "Added…" with it.
  const utils = render(
    <ToastProvider>
      <QuizV2Builder
        concepts={TILES}
        selected={[]}
        onSelected={onSelected}
        onSetUp={onSetUp}
        courses={COURSES}
        courseId="bio"
        onCourse={vi.fn()}
        {...props}
      />
    </ToastProvider>,
  );
  return { onSelected, onSetUp, ...utils };
}

/** The two menus are `ui/Menu` (Radix), which opens on a real pointer press
 *  and moves by real key presses, so those tests drive it as a student does. */
const student = () => userEvent.setup();

const applied = (fn: ReturnType<typeof vi.fn>, cur: string[]) => fn.mock.calls.at(-1)![0](cur);
const key = (el: Element, k: string) => fireEvent.keyDown(el, { key: k });

// ── 7.1 · 7.3 By unit ───────────────────────────────────────────────────────

it("7.1: opens on the course by unit with search, Focus on and the view switch", () => {
  view();
  expect(screen.getByRole("heading", { name: "Quiz Builder" })).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-builder-search")).toHaveAttribute(
    "placeholder",
    "Search concepts or describe what you need…",
  );
  expect(screen.getByTestId("quiz-v2-builder-focus")).toHaveTextContent("Focus onAll material");
  expect(screen.getByRole("radio", { name: "By unit" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Map" })).not.toBeChecked();
  expect(screen.getByTestId("quiz-v2-builder-shelf-Cell Division")).toHaveTextContent(
    "Cell Division: 5",
  );
  expect(screen.queryByTestId("quiz-v2-builder-tray")).toBeNull();
});

it("7.3: a unit of more than four slides under arrows, and See all lays them out", () => {
  view();
  expect(screen.getByLabelText("Previous")).toBeInTheDocument();
  expect(screen.getByLabelText("Next")).toBeInTheDocument();
  // A short unit has no arrows and no See all.
  const structure = screen.getByTestId("quiz-v2-builder-shelf-Cell Structure");
  expect(within(structure).queryByLabelText("Next")).toBeNull();
  expect(within(structure).queryByText(/See all/)).toBeNull();

  const seeAll = screen.getByTestId("quiz-v2-builder-see-all-Cell Division");
  expect(seeAll).toHaveTextContent("See all 5");
  expect(seeAll).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(seeAll);
  expect(seeAll).toHaveTextContent("Show less");
  expect(seeAll).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByLabelText("Next")).toBeNull();
});

it("slides the shelf with the arrows", () => {
  view();
  const track = screen.getByTestId("quiz-v2-builder-track-Cell Division");
  const scrollBy = vi.fn();
  Object.assign(track, { scrollBy });
  fireEvent.click(screen.getByLabelText("Next"));
  expect(scrollBy.mock.calls[0][0].left).toBeGreaterThanOrEqual(0);
  fireEvent.click(screen.getByLabelText("Previous"));
  expect(scrollBy.mock.calls[1][0].left).toBeLessThanOrEqual(0);
});

it("flags a weak point and a stale concept on the card, in words", () => {
  view();
  expect(screen.getByTestId("quiz-v2-builder-concept-d3")).toHaveTextContent(
    "Struggling · Weak point",
  );
  expect(screen.getByTestId("quiz-v2-builder-concept-d1")).toHaveTextContent(
    "Learning · Going stale",
  );
  expect(screen.getByTestId("quiz-v2-builder-concept-g1")).toHaveTextContent("Ready to learn");
});

// ── 7.2 · 7.4 selection and tray ────────────────────────────────────────────

it("7.2: a concept arrived with is ticked and the tray names it", () => {
  view({ selected: ["d3"] });
  expect(screen.getByTestId("quiz-v2-builder-concept-d3")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-builder-chip-d3")).toHaveTextContent("Meiosis");
  expect(screen.getByTestId("quiz-v2-builder-setup")).toHaveTextContent("Set up quiz");
});

it("7.4: with more than three chosen the tray shows two and '+N more'", () => {
  const { onSetUp } = view({ selected: ["d3", "d2", "d1", "s1"] });
  const tray = screen.getByTestId("quiz-v2-builder-tray");
  expect(within(tray).getAllByTestId(/quiz-v2-builder-chip-/)).toHaveLength(2);
  expect(screen.getByTestId("quiz-v2-builder-tray-more")).toHaveTextContent("+2 more");
  fireEvent.click(screen.getByTestId("quiz-v2-builder-setup"));
  expect(onSetUp).toHaveBeenCalledTimes(1);
});

it("7.4: exactly three chosen all show", () => {
  view({ selected: ["d3", "d2", "d1"] });
  expect(screen.getAllByTestId(/quiz-v2-builder-chip-/)).toHaveLength(3);
  expect(screen.queryByTestId("quiz-v2-builder-tray-more")).toBeNull();
});

it("takes a chip out of the tray with its own button", () => {
  const { onSelected } = view({ selected: ["d3", "d2"] });
  fireEvent.click(screen.getByLabelText("Remove Meiosis"));
  expect(applied(onSelected, ["d3", "d2"])).toEqual(["d2"]);
});

// ── 7.5 · 7.6 · 7.7 search ──────────────────────────────────────────────────

it("7.5: typing a name drops a row for it, with its unit", () => {
  view();
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "mei" } });
  const row = screen.getByTestId("quiz-v2-builder-match-d3");
  expect(row).toHaveTextContent("Meiosis");
  expect(row).toHaveTextContent("Cell Division");
  expect(input).toHaveAttribute("aria-expanded", "true");
  // The shelves narrow to the query too.
  expect(screen.queryByTestId("quiz-v2-builder-concept-s1")).toBeNull();
});

it("7.5: Enter on the highlighted row adds that concept", () => {
  const { onSelected } = view();
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "mei" } });
  key(input, "Enter");
  expect(applied(onSelected, [])).toEqual(["d3"]);
  expect(input).toHaveAttribute("aria-expanded", "false");
});

it("7.5: the arrows move through the rows and Escape closes them", () => {
  view();
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "c" } });
  const rows = screen.getAllByRole("option");
  expect(rows[0]).toHaveAttribute("aria-selected", "true");
  key(input, "ArrowDown");
  expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1].id);
  key(input, "Escape");
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("7.5: once the rows are closed, the next Escape clears the field", () => {
  // `ui/SearchField`'s own two-step: the list first, then the text.
  view();
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "mei" } });
  key(input, "Escape");
  expect(input).toHaveValue("mei");
  key(input, "Escape");
  expect(input).toHaveValue("");
});

const interpret = (q: string) =>
  /weak/i.test(q)
    ? { ids: ["d3", "d1", "d2", "s1"], message: "Added 4 concepts from Midterm 2 where you're below Learning." }
    : null;

it("7.6: a plain-language request gets a Build row first, then the concepts", () => {
  view({ interpret });
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "everything on Midterm 2 I'm weak at" } });
  const build = screen.getByTestId("quiz-v2-builder-build");
  expect(build).toHaveTextContent("Build a quiz: everything on Midterm 2 I'm weak at");
  expect(build).toHaveTextContent("Adds 4 concepts");
  expect(build).toHaveAttribute("aria-selected", "true");
});

it("7.6: no Build row when nothing can interpret the request", () => {
  view();
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "weak" } });
  expect(screen.queryByTestId("quiz-v2-builder-build")).toBeNull();
});

it("7.7: building adds the concepts and says so for a few seconds", () => {
  vi.useFakeTimers();
  const { onSelected } = view({ interpret });
  const input = screen.getByTestId("quiz-v2-builder-search");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "weak" } });
  key(input, "Enter");
  expect(applied(onSelected, ["d3"])).toEqual(["d3", "d1", "d2", "s1"]);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Added 4 concepts from Midterm 2 where you're below Learning.",
  );
  act(() => {
    vi.advanceTimersByTime(4100);
  });
  expect(screen.queryByRole("status")).toBeNull();
  vi.useRealTimers();
});

// ── 7.8 Map ─────────────────────────────────────────────────────────────────

it("7.8: the Map view groups concepts by unit and ticks the chosen ones", () => {
  view({ selected: ["d3", "d2"] });
  fireEvent.click(screen.getByRole("radio", { name: "Map" }));
  expect(screen.getByRole("radio", { name: "Map" })).toBeChecked();
  expect(screen.queryByTestId("quiz-v2-builder-shelves")).toBeNull();
  const map = screen.getByTestId("quiz-v2-builder-map-view");
  expect(within(map).getByText("Cell Division")).toBeInTheDocument();
  expect(within(map).getByText("Genetics")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-builder-map-check-d3")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-builder-map-check-d2")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-builder-map-check-d1")).toBeNull();
  // And back to the list.
  fireEvent.click(screen.getByRole("radio", { name: "By unit" }));
  expect(screen.getByTestId("quiz-v2-builder-shelves")).toBeInTheDocument();
});

it("7.8: the view switch is one radio group the arrows move through", () => {
  view();
  const unit = screen.getByRole("radio", { name: "By unit" });
  unit.focus();
  key(unit, "ArrowRight");
  expect(screen.getByRole("radio", { name: "Map" })).toBeChecked();
  expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Map" }));
  expect(unit).toHaveAttribute("tabindex", "-1");
});

it("7.8: pressing a mark opens its detail, and the zoom keys step", () => {
  view({ initialView: "map" });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-map-node-d3"));
  expect(screen.getByRole("dialog", { name: "Meiosis" })).toBeInTheDocument();
  const out = screen.getByTestId("quiz-v2-builder-zoom-out");
  fireEvent.click(out);
  fireEvent.click(out);
  expect(out).toBeDisabled();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-zoom-fit"));
  expect(out).not.toBeDisabled();
});

// ── 7.9 concept detail ──────────────────────────────────────────────────────

function openMeiosis(props: Partial<QuizV2BuilderProps> = {}) {
  const out = view({ details: DETAILS, ...props });
  fireEvent.click(screen.getByLabelText("About Meiosis"));
  return out;
}

it("7.9: the detail names the concept, its unit, tier, flag and exams", () => {
  openMeiosis();
  const dialog = screen.getByRole("dialog", { name: "Meiosis" });
  expect(dialog).toHaveAttribute("aria-modal", "false");
  expect(dialog).toHaveTextContent("Cell Division");
  const pills = screen.getByTestId("quiz-v2-builder-detail-pills");
  expect(pills).toHaveTextContent("Struggling");
  expect(pills).toHaveTextContent("Weak point");
  expect(pills).toHaveTextContent("On Midterm 2");
  expect(dialog).toHaveTextContent("Appears on Midterm 2.");
});

it("7.9: 'Where you stand' and prerequisites show when the server sent them", () => {
  openMeiosis();
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Where you stand");
  expect(dialog).toHaveTextContent("You understand the stages of meiosis");
  expect(dialog).toHaveTextContent("Prerequisites");
  expect(screen.getByTestId("quiz-v2-builder-prereq-d2")).toHaveTextContent("Mitosis");
  expect(screen.getByTestId("quiz-v2-builder-prereq-d2")).toHaveTextContent("Struggling");
  expect(screen.getByRole("switch", { name: "Include prerequisites" })).toBeChecked();
});

it("7.9: leaves those two sections out when the server sent nothing", () => {
  view();
  fireEvent.click(screen.getByLabelText("About Meiosis"));
  const dialog = screen.getByRole("dialog");
  expect(dialog).not.toHaveTextContent("Where you stand");
  expect(dialog).not.toHaveTextContent("Prerequisites");
});

it("7.9: Add to selection takes the concept and its prerequisites", () => {
  const { onSelected } = openMeiosis();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-detail-toggle"));
  expect(screen.getByTestId("quiz-v2-builder-detail-toggle")).toHaveTextContent(
    "Add to selection",
  );
  expect(applied(onSelected, [])).toEqual(["d3", "d2"]);
});

it("7.9: switching prerequisites off adds only the concept", () => {
  const { onSelected } = openMeiosis();
  fireEvent.click(screen.getByRole("switch", { name: "Include prerequisites" }));
  expect(screen.getByRole("switch")).not.toBeChecked();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-detail-toggle"));
  expect(applied(onSelected, [])).toEqual(["d3"]);
});

it("7.9: a chosen concept offers Remove from selection, and only removes itself", () => {
  const { onSelected } = openMeiosis({ selected: ["d3", "d2"] });
  const button = screen.getByTestId("quiz-v2-builder-detail-toggle");
  expect(button).toHaveTextContent("Remove from selection");
  fireEvent.click(button);
  expect(applied(onSelected, ["d3", "d2"])).toEqual(["d2"]);
});

it("7.9: Quiz this concept hands the caller the ids", () => {
  const onQuiz = vi.fn();
  openMeiosis({ onQuiz });
  fireEvent.click(screen.getByTestId("quiz-v2-builder-detail-quiz"));
  expect(onQuiz).toHaveBeenCalledWith(["d3", "d2"]);
});

it("7.9: without onQuiz it makes them the tray and goes to Setup itself", () => {
  const { onSelected, onSetUp } = openMeiosis();
  fireEvent.click(screen.getByTestId("quiz-v2-builder-detail-quiz"));
  expect(applied(onSelected, ["zzz"])).toEqual(["d3", "d2"]);
  expect(onSetUp).toHaveBeenCalledTimes(1);
});

it("7.9: Open in study guide appears only when it can go somewhere", () => {
  openMeiosis();
  expect(screen.queryByTestId("quiz-v2-builder-detail-guide")).toBeNull();
  cleanup();
  const onOpenGuide = vi.fn();
  openMeiosis({ onOpenGuide });
  fireEvent.click(screen.getByText("Open in study guide"));
  expect(onOpenGuide).toHaveBeenCalledWith("d3");
});

it("7.9: focus moves into the detail, Escape closes it and focus comes back", () => {
  openMeiosis();
  const opener = screen.getByLabelText("About Meiosis");
  expect(document.activeElement).toBe(screen.getByLabelText("Close"));
  key(screen.getByRole("dialog"), "Escape");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("7.9: the close button closes it", () => {
  openMeiosis();
  fireEvent.click(screen.getByLabelText("Close"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("7.9: the panel stops above the tray when there is one", () => {
  openMeiosis({ selected: ["d1"] });
  expect(screen.getByRole("dialog").className).toContain("bottom-23");
  cleanup();
  openMeiosis();
  expect(screen.getByRole("dialog").className).toContain("bottom-0");
});

// ── 7.10 the diagnostic is not built ────────────────────────────────────────

it("7.10: a new course with nothing in it offers no diagnostic", () => {
  view({ concepts: [], courseId: "math" });
  expect(screen.getByTestId("quiz-v2-builder-empty")).toHaveTextContent("No concepts on this course yet");
  expect(document.body).not.toHaveTextContent(/diagnostic/i);
  expect(document.body).not.toHaveTextContent("Map what you know");
});

it("7.10: and no frame shows one", () => {
  view({ selected: ["d3"] });
  fireEvent.click(screen.getByLabelText("About Meiosis"));
  expect(document.body).not.toHaveTextContent(/diagnostic/i);
});

// ── 7.11 course menu ────────────────────────────────────────────────────────

it("7.11: the course pill shows the course and its exam", () => {
  view();
  expect(screen.getByTestId("quiz-v2-builder-course")).toHaveTextContent("BIO 201Midterm 2 in 9 days");
});

it("7.11: opening it lists every course with the current one selected", async () => {
  const user = student();
  view();
  const button = screen.getByTestId("quiz-v2-builder-course");
  expect(button).toHaveAttribute("aria-haspopup", "menu");
  expect(button).toHaveAttribute("aria-expanded", "false");
  await user.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  const list = screen.getByRole("menu", { name: "Course" });
  expect(list).toBe(screen.getByTestId("quiz-v2-builder-course-list"));
  const options = within(list).getAllByRole("menuitemradio");
  expect(options).toHaveLength(3);
  expect(options[0]).toHaveTextContent("BIO 201Cell BiologyMidterm 2 in 9 days");
  expect(options[1]).toHaveTextContent("MATH 151Calculus IMidterm 1 in 16 days");
  expect(options[0]).toHaveAttribute("aria-checked", "true");
  expect(options[1]).toHaveAttribute("aria-checked", "false");
});

it("7.11: picking a course reports its id and closes the menu", async () => {
  const user = student();
  const onCourse = vi.fn();
  view({ onCourse });
  await user.click(screen.getByTestId("quiz-v2-builder-course"));
  await user.click(screen.getByTestId("quiz-v2-builder-course-option-math"));
  expect(onCourse).toHaveBeenCalledWith("math");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(screen.getByTestId("quiz-v2-builder-course"));
});

it("7.11: focus lands on the current course; the arrows wrap; Enter picks", async () => {
  const user = student();
  const onCourse = vi.fn();
  view({ onCourse, courseId: "math" });
  await user.click(screen.getByTestId("quiz-v2-builder-course"));
  const options = screen.getAllByRole("menuitemradio");
  // The chosen row, not the first one.
  expect(document.activeElement).toBe(options[1]);
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(options[2]);
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(options[0]);
  await user.keyboard("{ArrowUp}");
  expect(document.activeElement).toBe(options[2]);
  await user.keyboard("{Home}");
  expect(document.activeElement).toBe(options[0]);
  await user.keyboard("{End}");
  expect(document.activeElement).toBe(options[2]);
  await user.keyboard("{Home}{Enter}");
  expect(onCourse).toHaveBeenCalledWith("bio");
});

it("7.11: Escape closes it and puts focus back on the pill", async () => {
  const user = student();
  view();
  const button = screen.getByTestId("quiz-v2-builder-course");
  await user.click(button);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(button);
});

it("7.11: ArrowDown on the pill opens it, and a press outside closes it", async () => {
  const user = student();
  view();
  const button = screen.getByTestId("quiz-v2-builder-course");
  button.focus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("menu")).toBeInTheDocument();
  await user.click(screen.getByRole("heading", { name: "Quiz Builder" }));
  expect(screen.queryByRole("menu")).toBeNull();
});

it("7.11: one course is a label, not a menu", () => {
  view({ courses: [COURSES[0]] });
  expect(screen.queryByTestId("quiz-v2-builder-course")).toBeNull();
  expect(screen.getByTestId("quiz-v2-builder-course-label")).toHaveTextContent("BIO 201");
});

it("the course label alone still draws a pill", () => {
  view({ courses: undefined, courseId: undefined, courseLabel: "CS 101" });
  expect(screen.getByTestId("quiz-v2-builder-course-label")).toHaveTextContent("CS 101");
});

// ── 7.12 · 7.13 Focus on ────────────────────────────────────────────────────

it("7.13: Focus on lists All material and each exam, with what they cover", async () => {
  const user = student();
  view();
  await user.click(screen.getByTestId("quiz-v2-builder-focus"));
  const list = screen.getByRole("menu", { name: "Focus on" });
  const options = within(list).getAllByRole("menuitemradio");
  // Trimmed: the chosen row's tick is an icon, which is whitespace as text.
  expect(options.map((o) => o.textContent?.trim())).toEqual([
    "All material" + "Every concept in the course",
    "Midterm 2" + "5 concepts",
    "Final" + "1 concept",
  ]);
  // The tick is drawn, so the row says it is the chosen one in its state.
  expect(options.map((o) => o.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
});

it("7.12: choosing an exam shows only its concepts and says so on the button", async () => {
  const user = student();
  view();
  await user.click(screen.getByTestId("quiz-v2-builder-focus"));
  await user.click(screen.getByTestId("quiz-v2-builder-focus-option-Midterm 2"));
  expect(screen.getByTestId("quiz-v2-builder-focus")).toHaveTextContent("Focus onMidterm 2");
  expect(screen.getByTestId("quiz-v2-builder-concept-d3")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-builder-concept-s1")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-builder-concept-g1")).toBeNull();
  // And back.
  await user.click(screen.getByTestId("quiz-v2-builder-focus"));
  await user.click(screen.getByTestId("quiz-v2-builder-focus-option-"));
  expect(screen.getByTestId("quiz-v2-builder-concept-s1")).toBeInTheDocument();
});

it("7.13: the focus menu is keyboard-complete too", async () => {
  const user = student();
  view();
  const button = screen.getByTestId("quiz-v2-builder-focus");
  button.focus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByRole("menu", { name: "Focus on" })).toBeInTheDocument();
  await user.keyboard("{ArrowDown}");
  await user.keyboard(" ");
  expect(button).toHaveTextContent("Focus onMidterm 2");
  expect(document.activeElement).toBe(button);
  await user.click(button);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(button);
});

it("opening one menu while the other is open closes the first", async () => {
  const user = student();
  view();
  await user.click(screen.getByTestId("quiz-v2-builder-course"));
  // A press on the other button is a press outside the first menu.
  await user.click(screen.getByTestId("quiz-v2-builder-focus"));
  expect(screen.getAllByRole("menu")).toHaveLength(1);
  expect(screen.getByRole("menu")).toHaveAccessibleName("Focus on");
});

// ── header ──────────────────────────────────────────────────────────────────

it("keeps Practice from your files and Quick reviews, each calling back", () => {
  const onFiles = vi.fn();
  const onReviews = vi.fn();
  view({ onFiles, onReviews });
  fireEvent.click(screen.getByText("Practice from your files"));
  fireEvent.click(screen.getByText("Quick reviews"));
  expect(onFiles).toHaveBeenCalledTimes(1);
  expect(onReviews).toHaveBeenCalledTimes(1);
});

// ── old XP copy (takeover §5f) ──────────────────────────────────────────────

it("says nothing about XP anywhere on the page", () => {
  view({ selected: ["d3"] });
  fireEvent.click(screen.getByLabelText("About Meiosis"));
  expect(document.body).not.toHaveTextContent(/\bXP\b/);
});

// ── measures (the prototype's) ──────────────────────────────────────────────

it("draws the detail 420px wide, the tray 92px tall and the card 100px at least", () => {
  view({ selected: ["d3"] });
  fireEvent.click(screen.getByLabelText("About Meiosis"));
  expect(twStyle(screen.getByRole("dialog")).width).toBe("420px");
  expect(twStyle(screen.getByTestId("quiz-v2-builder-tray")).height).toBe("92px");
  expect(twStyle(screen.getByTestId("quiz-v2-builder-concept-d1")).minHeight).toBe("100px");
});
