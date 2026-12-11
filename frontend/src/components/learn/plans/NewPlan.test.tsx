// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const api = vi.hoisted(() => ({
  getPlanOptions: vi.fn(), previewPlan: vi.fn(), createPlan: vi.fn(), listPlans: vi.fn(),
  patchPlan: vi.fn(), startPlanSession: vi.fn(),
}));
vi.mock("@/lib/plans/api", () => api);
const checklist = vi.hoisted(() => ({ getTopicChecklist: vi.fn() }));
vi.mock("@/lib/topicChecklistApi", () => checklist);

import { NewPlan } from "./NewPlan";
import type { PlanCourse } from "./pageProps";
import { ApiError } from "@/lib/apiError";
import { TUTOR_NAME } from "@/lib/tutorName";
import { CS112, MIDTERM_CONCEPTS, midtermPlan, planNodes, planOptions, planPreview } from "@/lib/plans/__fixtures__/plans";

/** Board 9's "today": Mon Dec 1, the day session 1 is planned on. */
const MON_DEC_1 = new Date(2025, 11, 1);
const MORE = [
  { id: "c-sort", name: "Sorting", skill: 0.41 },
  { id: "c-hash", name: "Hash tables", skill: null },
  { id: "c-graphs", name: "Graphs", skill: null },
];
const nodes = planNodes([...MIDTERM_CONCEPTS, ...MORE]);
/** A prerequisite chain through them, as the Tutor's graph carries it. */
const CHAIN = ["c-bigo", "c-arrays", "c-rec", "c-stack", "c-lists", "c-trees", "c-sort", "c-hash", "c-graphs"];
const edges = CHAIN.slice(1).map((target, i) => ({ source: CHAIN[i], target, strength: 1, relationship_type: "prerequisite" as const }));
const GROUP: Record<string, string> = {
  "c-bigo": "Foundations", "c-arrays": "Foundations", "c-rec": "Recursion", "c-stack": "Recursion",
  "c-lists": "Linked structures", "c-trees": "Linked structures", "c-sort": "Hashing and sorting", "c-hash": "Hashing and sorting", "c-graphs": "Hashing and sorting",
};
const roots = [...new Set(Object.values(GROUP))];
const outline = {
  topics: [
    ...roots.map((name) => ({ id: `root-${name}`, name, parent_id: null, node_id: null })),
    ...Object.entries(GROUP).map(([id, name]) => ({ id: `t-${id}`, name: id, parent_id: `root-${name}`, node_id: id })),
  ],
};
const courses = [{ course_id: CS112, course_code: "CS 112", course_name: "Data Structures", color: "var(--info)", code: "CS 112" }] as unknown as PlanCourse[];

function setup(over: Partial<React.ComponentProps<typeof NewPlan>> = {}) {
  const props = {
    userId: "u1", courses, courseId: CS112, nodes, edges, today: MON_DEC_1,
    onOpenPlan: vi.fn().mockResolvedValue(undefined), onNewPlan: vi.fn(), onCreated: vi.fn(),
    onStartSession: vi.fn().mockResolvedValue(undefined), ...over,
  };
  render(<NewPlan {...props} />);
  return props;
}

const lastDraft = () => api.previewPlan.mock.calls.at(-1)?.[1];
const tile = (id: string) => screen.getByTestId(`new-plan-concept-${id}`);
const ready = () => screen.findByTestId("new-plan-session-1");

beforeEach(() => {
  api.getPlanOptions.mockResolvedValue(planOptions());
  api.previewPlan.mockResolvedValue(planPreview());
  checklist.getTopicChecklist.mockResolvedValue(outline);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("New plan (board 9)", () => {
  it("shows skeletons while the options load, with the title focused", () => {
    api.getPlanOptions.mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getByTestId("new-plan-loading")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "New plan" })).toHaveFocus();
  });

  it("says when the options can't load, and tries again", async () => {
    api.getPlanOptions.mockRejectedValueOnce(new Error("404"));
    setup();
    fireEvent.click(within(await screen.findByTestId("new-plan-load-failed")).getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("new-plan-target-exam-exam-mid1")).toBeInTheDocument();
    expect(api.getPlanOptions).toHaveBeenCalledTimes(2);
  });

  it("has no bar of its own: no back, no Describe it in a chat (the Tutor sidebar beside it navigates)", async () => {
    setup();
    await ready();
    expect(screen.queryByTestId("new-plan-back")).toBeNull();
    expect(screen.queryByTestId("new-plan-chat")).toBeNull();
  });

  it("is as wide as the course page, its form four numbered steps in order, with no copy that restates them", async () => {
    setup();
    await ready();
    const page = screen.getByTestId("new-plan");
    expect(page.querySelector(".\\@container > div")?.className).toContain("12cqw");
    const steps = within(page.querySelector("form")!).getAllByRole("heading", { level: 2 });
    expect(steps.map((h) => h.textContent)).toEqual(["Studying for", "Concepts", "Sessions", "Anything else?"]);
    expect(steps.map((h) => h.previousElementSibling?.textContent)).toEqual(["1", "2", "3", "4"]);
    // Select all and the search sit in the Concepts step's head
    const head = steps[1].parentElement!;
    expect(within(head).getByTestId("new-plan-select-all")).toBeInTheDocument();
    expect(within(head).getByTestId("new-plan-search")).toBeInTheDocument();
    for (const gone of ["A goal, the concepts it needs", "Tap a tile", "From your syllabus", "Updates as you choose", "When you’ll sit down"]) {
      expect(page).not.toHaveTextContent(gone);
    }
  });

  it("is filled in before the student touches it, and previews that plan", async () => {
    setup();
    await ready();
    const mid = screen.getByTestId("new-plan-target-exam-exam-mid1");
    expect(mid).toHaveAttribute("aria-checked", "true");
    expect(mid).toHaveTextContent("Next exam");
    expect(screen.getByRole("radiogroup", { name: "Studying for" })).toBeInTheDocument();
    expect(screen.getByTestId("new-plan-concepts-caption").textContent).toBe("Up to 40 · what they build on is added for you");
    for (const c of MIDTERM_CONCEPTS) expect(tile(c.id)).toHaveAttribute("aria-pressed", "true");
    for (const c of MORE) expect(tile(c.id)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByTestId("new-plan-column").map((c) => c.textContent?.split(/\d/)[0])).toEqual(["Foundations", "Recursion", "Linked structures", "Hashing and sorting"]);
    const hashing = screen.getAllByTestId("new-plan-column")[3];
    expect(within(hashing).getAllByRole("button").map((b) => b.textContent)).toEqual(["Sorting", "Hash tables", "Graphs"].map((n) => expect.stringContaining(n)));
    expect(tile("c-bigo")).toHaveTwStyle({ backgroundColor: "var(--sap-100)" });
    expect(tile("c-sort")).toHaveTwStyle({ backgroundColor: "transparent" });
    expect(screen.getByTestId("new-plan-count-4")).toHaveAttribute("aria-pressed", "true");
    // no "How long each": no session is timed
    expect(screen.queryByText("How long each")).toBeNull();
    expect(document.querySelector("[data-testid^='new-plan-minutes']")).toBeNull();
    expect(screen.getByTestId("new-plan-checkin")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("new-plan-practice")).toHaveAttribute("aria-checked", "true");
    expect(lastDraft()).toEqual({
      course_id: CS112, target: { kind: "exam", ref_id: "exam-mid1" }, concept_ids: MIDTERM_CONCEPTS.map((c) => c.id),
      excluded_ids: [], session_count: 4, dates: [], check_in: true, practice_exam: true, note: "",
    });
  });

  it("\"Your plan\" reads the preview: counts, where you start, a row per session, the exam last", async () => {
    setup();
    await ready();
    const card = screen.getByTestId("new-plan-preview");
    expect(card).toHaveAccessibleName("Your plan");
    expect(within(card).getByTestId("new-plan-preview-title")).toHaveTextContent("Midterm 1");
    // the title alone: the sessions' list ends on the exam's day
    expect(card).not.toHaveTextContent("Exam on");
    expect(screen.getByTestId("new-plan-stat-concepts")).toHaveTextContent("6");
    expect(screen.getByTestId("new-plan-stat-concepts-of")).toHaveTextContent("/ 40");
    expect(screen.getByTestId("new-plan-stat-sessions")).toHaveTextContent("4");
    // no time: no total, no length on a session
    expect(screen.queryByTestId("new-plan-stat-total")).toBeNull();
    expect(card).not.toHaveTextContent(/\d+ min/);
    expect(screen.getByTestId("new-plan-ready")).toHaveTextContent("Where you start · 2 of 6 ready");
    expect(screen.getByTestId("new-plan-session-1")).toHaveTextContent("Today · check-in firstBig-O notation");
    expect(screen.getByTestId("new-plan-session-1").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.getByTestId("new-plan-session-4")).toHaveTextContent("Session 4 · practice examTrees, then mixed questions");
    expect(screen.getByTestId("new-plan-session-target")).toHaveTextContent("The examMidterm 1");
    // the squares alone, no legend: each square names its concept and level
    const squares = within(screen.getByTestId("new-plan-readiness")).getByRole("img");
    expect(squares).toHaveAccessibleName(expect.stringContaining("2 Proficient"));
    expect(squares.querySelector("[title^='Big-O notation']")).not.toBeNull();
    expect(screen.getByTestId("new-plan-readiness").textContent).toBe("");
    expect(tile("c-stack").closest("div")).toHaveTextContent("Needed first");
    expect(card.className).not.toMatch(/gradient|card--hero/);
  });

  it("picking a target re-scopes the concepts; my own pick starts empty and can't be made yet", async () => {
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-target-assignment-ps-5"));
    expect(tile("c-rec")).toHaveAttribute("aria-pressed", "true");
    expect(tile("c-bigo")).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(lastDraft()).toMatchObject({ target: { kind: "assignment", ref_id: "ps-5" }, concept_ids: ["c-rec"] }));
    fireEvent.click(screen.getByTestId("new-plan-target-custom"));
    // "My own pick": the card's title alone, no line restating it
    expect(within(screen.getByTestId("new-plan-preview")).queryByText("Your own pick of concepts")).toBeNull();
    expect(screen.getByTestId("new-plan-create-start")).toBeDisabled();
    expect(screen.getByTestId("new-plan-create-later")).toBeDisabled();
  });

  it("an exam the syllabus links nothing to starts with nothing picked, and says so", async () => {
    setup();
    await ready();
    const calls = api.previewPlan.mock.calls.length;
    fireEvent.click(screen.getByTestId("new-plan-target-exam-exam-final"));
    expect(screen.getByTestId("new-plan-unlinked")).toHaveTextContent("Your syllabus doesn't list topics for Final exam yet. Pick the concepts it covers.");
    for (const c of [...MIDTERM_CONCEPTS, ...MORE]) expect(tile(c.id)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("new-plan-pick-one")).toHaveTextContent("Pick at least one concept");
    expect(screen.getByTestId("new-plan-create-start")).toBeDisabled();
    expect(screen.getByTestId("new-plan-create-later")).toBeDisabled();
    await new Promise((r) => setTimeout(r, 300));
    expect(api.previewPlan.mock.calls.length).toBe(calls);  // nothing to preview
    fireEvent.click(tile("c-trees"));
    await waitFor(() => expect(lastDraft()).toMatchObject({ target: { kind: "exam", ref_id: "exam-final" }, concept_ids: ["c-trees"] }));
    expect(screen.getByTestId("new-plan-create-start")).toBeEnabled();
    fireEvent.click(screen.getByTestId("new-plan-target-exam-exam-mid1"));
    expect(screen.queryByTestId("new-plan-unlinked")).toBeNull();
  });

  it("a target due today is one session, today: no count, no days, no practice exam", async () => {
    const options = planOptions();
    options.targets[1] = { ...options.targets[1], date: "2025-12-01" };
    api.getPlanOptions.mockResolvedValue(options);
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-target-assignment-ps-5"));
    expect(screen.getByTestId("new-plan-one-day")).toHaveTextContent("Problem set 5 is due today, so this plan is one session, today.");
    expect(screen.queryByTestId("new-plan-count")).toBeNull();
    expect(screen.queryByTestId("new-plan-week")).toBeNull();
    expect(screen.queryByTestId("new-plan-practice")).toBeNull();
    expect(screen.getByTestId("new-plan-checkin")).toBeTruthy();
    await waitFor(() => expect(lastDraft()).toMatchObject({ session_count: 1, dates: [], practice_exam: false }));
    expect(screen.getByTestId("new-plan-stat-sessions")).toHaveTextContent("1");
    // another target gives the chosen count back
    fireEvent.click(screen.getByTestId("new-plan-target-exam-exam-mid1"));
    await waitFor(() => expect(lastDraft()).toMatchObject({ session_count: 4, practice_exam: true }));
    expect(screen.getByTestId("new-plan-count")).toBeTruthy();
  });

  it("asks for a note in words that fit any course", async () => {
    setup();
    await ready();
    const note = screen.getByTestId("new-plan-note");
    expect(note.getAttribute("placeholder")).toBe(`Anything ${TUTOR_NAME} should know: what confuses you, a lecture that lost you…`);
    expect(note).toHaveAccessibleName(`A note for ${TUTOR_NAME}`);
  });

  it("arrow keys move the Studying for choice", async () => {
    setup();
    await ready();
    fireEvent.keyDown(screen.getByTestId("new-plan-target-exam-exam-mid1"), { key: "ArrowRight" });
    expect(screen.getByTestId("new-plan-target-assignment-ps-5")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("new-plan-target-assignment-ps-5")).toHaveFocus();
  });

  it("a tile adds or drops its concept; Select all takes the course; the search adds one by name", async () => {
    setup();
    await ready();
    fireEvent.click(tile("c-trees"));
    expect(tile("c-trees")).toHaveAttribute("aria-pressed", "false");
    fireEvent.change(screen.getByTestId("new-plan-search"), { target: { value: "hash" } });
    fireEvent.click(await screen.findByTestId("new-plan-search-c-hash"));
    expect(tile("c-hash")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("new-plan-select-all"));
    for (const id of ["c-trees", "c-sort", "c-graphs"]) expect(tile(id)).toHaveAttribute("aria-pressed", "true");
    // everything in: Select all is Clear all
    expect(screen.queryByTestId("new-plan-select-all")).toBeNull();
    await waitFor(() => expect(lastDraft()?.concept_ids).toHaveLength(9));
  });

  it("a prerequisite the plan added drops too, stays dropped, and comes back on a tap", async () => {
    setup();
    await ready();
    expect(tile("c-stack")).toHaveAttribute("aria-pressed", "true");
    expect(tile("c-stack")).toHaveAttribute("data-needed", "true");
    fireEvent.click(tile("c-stack"));
    expect(tile("c-stack")).toHaveAttribute("aria-pressed", "false");
    expect(tile("c-stack").closest("div")).not.toHaveTextContent("Needed first");
    await waitFor(() => expect(lastDraft()?.excluded_ids).toEqual(["c-stack"]));
    // the next preview (still naming it) does not bring it back
    expect(tile("c-stack")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(tile("c-stack"));
    expect(tile("c-stack")).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(lastDraft()).toMatchObject({ excluded_ids: [], concept_ids: expect.arrayContaining(["c-stack"]) }));
    // a new target forgets what was dropped
    fireEvent.click(tile("c-stack"));
    fireEvent.click(tile("c-stack"));
    fireEvent.click(screen.getByTestId("new-plan-target-course"));
    await waitFor(() => expect(lastDraft()?.excluded_ids).toEqual([]));
  });

  it("Clear all empties the pick: nothing to make until a concept is picked", async () => {
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-select-all"));
    fireEvent.click(screen.getByTestId("new-plan-clear-all"));
    for (const c of [...MIDTERM_CONCEPTS, ...MORE]) expect(tile(c.id)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("new-plan-create-start")).toBeDisabled();
    expect(screen.getByTestId("new-plan-create-later")).toBeDisabled();
    expect(screen.getByTestId("new-plan-pick-one")).toHaveTextContent("Pick at least one concept");
    expect(screen.queryByTestId("new-plan-sessions")).toBeNull();
    fireEvent.click(tile("c-trees"));
    expect(screen.queryByTestId("new-plan-pick-one")).toBeNull();
    await waitFor(() => expect(lastDraft()).toMatchObject({ concept_ids: ["c-trees"], excluded_ids: [] }));
    expect(screen.getByTestId("new-plan-create-start")).toBeEnabled();
  });

  it("holds a pick to the options' bound: past it, says how many to drop and makes nothing", async () => {
    api.getPlanOptions.mockResolvedValue(planOptions({ concepts_max: 7 }));
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-select-all"));
    expect(await screen.findByTestId("new-plan-pick-fewer")).toHaveTextContent("A plan holds up to 7 concepts. Drop 2 concepts to make it.");
    // Said where the concepts are picked too, not only at the card's foot.
    expect(screen.getByTestId("new-plan-concepts-over")).toHaveTextContent("A plan holds up to 7 concepts. Drop 2 concepts to make it.");
    expect(screen.getByTestId("new-plan-create-start")).toBeDisabled();
    expect(screen.queryByTestId("new-plan-sessions")).toBeNull();
    fireEvent.click(tile("c-graphs"));
    fireEvent.click(tile("c-hash"));
    expect(screen.queryByTestId("new-plan-pick-fewer")).toBeNull();
    expect(screen.queryByTestId("new-plan-concepts-over")).toBeNull();
    await waitFor(() => expect(lastDraft()?.concept_ids).toHaveLength(7));
  });

  it("a target covering more than a plan holds starts under the bound, makeable, and says so", async () => {
    // Midterm 1 links six concepts; a bound of 4 keeps the four least ready.
    api.getPlanOptions.mockResolvedValue(planOptions({ concepts_max: 4 }));
    setup();
    await ready();
    expect(screen.getByTestId("new-plan-capped")).toHaveTextContent(
      "Midterm 1 covers 6 concepts. A plan holds up to 4, so this one starts with the 4 you're least ready on.");
    expect(screen.queryByTestId("new-plan-pick-fewer")).toBeNull();
    await waitFor(() => expect(lastDraft()?.concept_ids).toHaveLength(4));
    expect(screen.getByTestId("new-plan-create-start")).toBeEnabled();
  });

  it("the strip shows no session days until the plan's own are in (never a guess)", async () => {
    api.previewPlan.mockReturnValue(new Promise(() => {}));
    setup();
    await screen.findByTestId("new-plan-week");
    const pressed = screen.getAllByRole("button", { pressed: true }).filter((b) => b.dataset.testid?.startsWith("new-plan-day-"));
    expect(pressed).toEqual([]);
  });

  it("the week strip shows the session days to the exam; a tap moves the nearest; a new count spreads them again", async () => {
    setup();
    await ready();
    const pressed = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.dataset.testid).filter((id) => id?.startsWith("new-plan-day-"));
    expect(pressed()).toEqual(["new-plan-day-2025-12-01", "new-plan-day-2025-12-03", "new-plan-day-2025-12-05", "new-plan-day-2025-12-08"]);
    expect(screen.getByTestId("new-plan-day-2025-12-10")).toBeDisabled();
    expect(screen.getByTestId("new-plan-week")).toHaveTextContent("Exam");
    expect(screen.getByTestId("new-plan-week-hint").textContent).toBe("Tap a day to move one.");
    // compact: fixed cells from the left, no box, the hint under the days and describing them
    expect(screen.getByTestId("new-plan-day-2025-12-01").parentElement!.className).toContain("w-11");
    expect(screen.getByTestId("new-plan-week").className).not.toMatch(/border/);
    const hint = screen.getByTestId("new-plan-week-hint");
    expect(screen.getByTestId("new-plan-week")).toContainElement(hint);
    expect(screen.getByRole("group", { name: "Session days" })).toHaveAttribute("aria-describedby", hint.id);
    fireEvent.click(screen.getByTestId("new-plan-day-2025-12-09"));
    await waitFor(() => expect(lastDraft()?.dates).toEqual(["2025-12-01", "2025-12-03", "2025-12-05", "2025-12-09"]));
    // pick one up, then put it down elsewhere
    fireEvent.click(screen.getByTestId("new-plan-day-2025-12-01"));
    fireEvent.click(screen.getByTestId("new-plan-day-2025-12-02"));
    await waitFor(() => expect(lastDraft()?.dates).toEqual(["2025-12-02", "2025-12-03", "2025-12-05", "2025-12-09"]));
    fireEvent.click(screen.getByTestId("new-plan-count-3"));
    await waitFor(() => expect(lastDraft()).toMatchObject({ session_count: 3, dates: [] }));
  });

  it("the switches go into the draft, which asks for no length; the note does not ask for a new preview", async () => {
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-checkin"));
    await waitFor(() => expect(lastDraft()).toMatchObject({ check_in: false }));
    expect(lastDraft()).not.toHaveProperty("session_minutes");
    const calls = api.previewPlan.mock.calls.length;
    fireEvent.change(screen.getByTestId("new-plan-note"), { target: { value: "Lecture 9 lost me." } });
    await new Promise((r) => setTimeout(r, 300));
    expect(api.previewPlan.mock.calls.length).toBe(calls);
  });

  it("puts the count and the days on the left, the two switches stacked beside them with no box, wrapping under where narrow", async () => {
    setup();
    await ready();
    const row = screen.getByTestId("new-plan-sessions-row");
    expect(row.className).toContain("flex-wrap");
    const schedule = row.firstElementChild!;
    expect(schedule).toContainElement(screen.getByTestId("new-plan-count"));
    expect(schedule).toContainElement(screen.getByTestId("new-plan-week"));
    const switches = within(row).getByTestId("new-plan-switches");
    expect(within(switches).getByTestId("new-plan-checkin")).toBeInTheDocument();
    expect(within(switches).getByTestId("new-plan-practice")).toBeInTheDocument();
    expect(switches.className).toMatch(/flex-col/);
    expect(switches.className).toMatch(/flex-1/);
    expect(switches.className).not.toMatch(/(^|\s)(border|rounded|bg-)/);
  });

  it("keeps the last preview when an update fails, and says so quietly", async () => {
    setup();
    await ready();
    api.previewPlan.mockRejectedValue(new Error("500"));
    fireEvent.click(screen.getByTestId("new-plan-count-3"));
    expect(await screen.findByTestId("new-plan-preview-failed")).toHaveTextContent("Couldn't update the preview");
    expect(screen.getByTestId("new-plan-session-1")).toBeInTheDocument();
  });

  it("Create, start later makes the plan (with the note) and goes to it", async () => {
    const plan = midtermPlan();
    api.createPlan.mockResolvedValue(plan);
    const p = setup();
    await ready();
    fireEvent.change(screen.getByTestId("new-plan-note"), { target: { value: "  Base case.  " } });
    fireEvent.click(screen.getByTestId("new-plan-create-later"));
    await waitFor(() => expect(p.onCreated).toHaveBeenCalledWith(plan));
    expect(api.createPlan).toHaveBeenCalledWith("u1", expect.objectContaining({ note: "Base case.", concept_ids: MIDTERM_CONCEPTS.map((c) => c.id) }));
    expect(p.onStartSession).not.toHaveBeenCalled();
  });

  it("Create and start session 1 makes the plan then starts its first session; the buttons wait meanwhile", async () => {
    let made!: (plan: ReturnType<typeof midtermPlan>) => void;
    api.createPlan.mockReturnValue(new Promise((r) => { made = r; }));
    const p = setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-start"));
    expect(screen.getByTestId("new-plan-create-start")).toBeDisabled();
    expect(screen.getByTestId("new-plan-create-later")).toBeDisabled();
    await act(async () => made(midtermPlan()));
    expect(p.onStartSession).toHaveBeenCalledWith("plan-midterm1", 1);
  });

  it("a note the crisis screen matched shows the crisis card and saves nothing", async () => {
    api.createPlan.mockResolvedValue({
      reply: "You don't have to go through this alone.",
      crisis_support: {
        version: "1", title: "You don't have to go through this alone.", intro: ["We're here."], resources_heading: "Talk to someone now",
        resources: [{ id: "988", name: "988 Lifeline", detail: "Call or text 988", actions: [{ kind: "call", label: "Call 988", href: "tel:988" }] }],
        closing: [], dismiss_label: "Close",
      },
    });
    const p = setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-start"));
    expect(await screen.findByRole("dialog")).toHaveTextContent("988 Lifeline");
    expect(p.onStartSession).not.toHaveBeenCalled();
    expect(p.onCreated).not.toHaveBeenCalled();
    expect(screen.queryByTestId("new-plan-create-error")).toBeNull();
    expect(screen.getByTestId("new-plan-create-start")).toBeEnabled();
  });

  it("a course with a plan in progress says so and links to it", async () => {
    api.createPlan.mockRejectedValue(new ApiError('{"detail":"plan_active"}', 409));
    api.listPlans.mockResolvedValue([midtermPlan()]);
    const p = setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-later"));
    expect(await screen.findByTestId("new-plan-create-error")).toHaveTextContent("CS 112 already has a plan in progress.");
    fireEvent.click(screen.getByTestId("new-plan-open-active"));
    expect(p.onOpenPlan).toHaveBeenCalledWith(midtermPlan());
    expect(screen.getByTestId("new-plan-create-later")).toBeEnabled();
  });

  it("going into the plan in progress, refused, says so and tries again", async () => {
    api.createPlan.mockRejectedValue(new ApiError('{"detail":"plan_active"}', 409));
    api.listPlans.mockResolvedValue([midtermPlan()]);
    const p = setup({ onOpenPlan: vi.fn().mockRejectedValue(new Error("409")) });
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-later"));
    fireEvent.click(await screen.findByTestId("new-plan-open-active"));
    await waitFor(() => expect(screen.getByTestId("new-plan-create-error")).toHaveTextContent("Couldn't start that plan's session."));
    fireEvent.click(screen.getByTestId("new-plan-open-active"));
    expect(p.onOpenPlan).toHaveBeenCalledTimes(2);
  });

  it("any other failure asks to try again", async () => {
    api.createPlan.mockRejectedValue(new ApiError("boom", 500));
    setup();
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-start"));
    expect(await screen.findByTestId("new-plan-create-error")).toHaveTextContent("Couldn’t make the plan. Try again.");
  });

  it("a session that won't start leaves the made plan one tap away", async () => {
    api.createPlan.mockResolvedValue(midtermPlan());
    const p = setup({ onStartSession: vi.fn().mockRejectedValue(new Error("409")) });
    await ready();
    fireEvent.click(screen.getByTestId("new-plan-create-start"));
    expect(await screen.findByTestId("new-plan-create-error")).toHaveTextContent("Your plan is made, but session 1 couldn't start.");
    fireEvent.click(screen.getByTestId("new-plan-open-active"));
    expect(p.onOpenPlan).toHaveBeenCalledWith(midtermPlan());
  });

  it("falls back to the roadmap's layers when the course has no outline (and to one column with no links either)", async () => {
    checklist.getTopicChecklist.mockRejectedValue(new Error("404"));
    setup({ edges: [] });
    await ready();
    expect(screen.getAllByTestId("new-plan-column")).toHaveLength(1);
    expect(tile("c-bigo")).toBeInTheDocument();
  });
});
