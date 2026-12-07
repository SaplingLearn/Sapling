// @vitest-environment jsdom
/**
 * Quiz home (§5 B1) — the behaviour the screen is specified by.
 *
 * The fixtures build the `useQuizHome` shape with the REAL `lib/quiz/proposals`
 * functions rather than hand-written candidate lists: the ranking, the due set
 * and the grouping are the hook's own, so a test that hand-rolled them would
 * pass while the screen showed something else.
 *
 * What is pinned here:
 *   - the resume strip, its Resume, and its Discard (R-3 / G4)
 *   - Start's request shape and the config it carries
 *   - the due row's queue cap and per-attempt count (R-4)
 *   - the concept dialog opening off an alternative, and starting with ITS config
 *   - Adjust's Done writing settings back without starting
 *   - `?concept=` overriding the ranked proposal, and an unresolved one toasting once
 *   - both empty states, and that neither is a dead end
 *   - that every option list comes off `/config` — the counts and difficulties
 *     below are deliberately NOT the server's real ones
 */

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/types";
import {
  alternativesOf,
  dueFromPlan,
  dueSet,
  groupByCourse,
  primaryOf,
  queueFor,
  rankCandidates,
  rankFromPlan,
} from "@/lib/quiz/proposals";
import { QUEUE_COUNT } from "@/lib/quiz/session";
import type { EntryRequest } from "@/lib/quiz/source";
import type { QuizHome as QuizHomeData } from "@/lib/quiz/useQuizHome";
import type { QuizActions } from "@/lib/quiz/useQuizSession";
import { __resetReducedMotionStoreForTests } from "@/lib/usePrefersReducedMotion";
import type {
  AttemptDetail,
  AttemptSummary,
  QuizConfig,
  QuizPlan,
  QuizSession,
  WireQuestion,
} from "@/lib/quiz/types";
import { QuizHome } from "./QuizHome";

// ── Mocks ────────────────────────────────────────────────────────────────

const toast = vi.hoisted(() => ({
  show: vi.fn(),
  dismiss: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

// R-8's per-concept sentence. Resolved empty so the dialog renders its built
// fallback deterministically, with no floating network promise.
vi.mock("@/lib/quiz/api", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/quiz/api")>()),
  describeConcept: vi.fn().mockResolvedValue(""),
}));

// ── Fixtures ─────────────────────────────────────────────────────────────

/** Two courses; the prototype's own pair. */
const COURSES: EnrolledCourse[] = [
  course("c-cs", "CS101", "Intro to Computer Science", "#7b4b99"),
  course("c-math", "MATH210", "Linear Algebra", "#3e6f8a"),
];

function course(id: string, code: string, name: string, color: string): EnrolledCourse {
  return {
    enrollment_id: `e-${id}`,
    course_id: id,
    course_code: code,
    course_name: name,
    school: "Test University",
    department: "TEST",
    color,
    nickname: null,
    node_count: 4,
    enrolled_at: "2026-01-01T00:00:00Z",
    term: "Spring 2026",
  };
}

function node(
  id: string,
  name: string,
  courseId: string,
  mastery: number,
  tier: GraphNode["mastery_tier"],
  timesStudied: number,
): GraphNode {
  return {
    id,
    concept_name: name,
    mastery_score: mastery,
    mastery_tier: tier,
    times_studied: timesStudied,
    last_studied_at: timesStudied > 0 ? "2026-08-18T00:00:00Z" : null,
    subject: courseId === "c-cs" ? "Intro to Computer Science" : "Linear Algebra",
    course_id: courseId,
    is_subject_root: false,
  };
}

/** Seven due concepts across two courses — enough to prove the queue cap. */
const NODES: GraphNode[] = [
  node("recursion", "Recursion", "c-cs", 0.29, "struggling", 3),
  node("base-cases", "Base cases", "c-cs", 0.52, "learning", 1),
  node("stack-frames", "Stack frames", "c-cs", 0.3, "struggling", 0),
  node("tail-recursion", "Tail recursion", "c-cs", 0.12, "struggling", 0),
  node("eigenvalues", "Eigenvalues", "c-math", 0.31, "struggling", 1),
  node("matrices", "Matrices", "c-math", 0.44, "struggling", 2),
  node("determinants", "Determinants", "c-math", 0.05, "unexplored", 0),
];

const EDGES: GraphEdge[] = [
  { id: "e1", source: "recursion", target: "base-cases", strength: 0.9 },
  { id: "e2", source: "recursion", target: "stack-frames", strength: 0.7 },
  { id: "e3", source: "recursion", target: "tail-recursion", strength: 0.4 },
  { id: "e4", source: "eigenvalues", target: "matrices", strength: 0.8 },
];

/**
 * Deliberately NOT the server's real lists: if any option row is hardcoded
 * rather than read off `/config`, "2 questions" and "gentle" disappear and a
 * 3/5/10 or "medium" shows up instead.
 */
const CONFIG: QuizConfig = {
  num_questions: { min: 2, max: 4, options: [2, 4] },
  difficulties: ["gentle", "fierce"],
  question_types: ["multiple_choice"],
};

const SESSION_CONFIG = { count: 2, difficulty: "gentle", feedback: "at-end" as const };

function session(over: Partial<QuizSession> = {}): QuizSession {
  return {
    intent: "practice",
    scope: { kind: "concept", conceptId: "" },
    source: { kind: "nav" },
    config: SESSION_CONFIG,
    conceptId: "",
    courseId: null,
    attemptId: null,
    items: [],
    cursor: 0,
    queueIndex: 0,
    phase: "home",
    error: null,
    result: null,
    xp: null,
    deliveredShort: false,
    sourceAttemptId: null,
    reserved: null,
    prereq: null,
    ...over,
  };
}

function entry(over: Partial<EntryRequest> = {}): EntryRequest {
  return { source: { kind: "nav" }, ...over };
}

function question(id: number): WireQuestion {
  return {
    id,
    question: `Question ${id}`,
    options: [{ label: "A", text: "one" }],
    difficulty: "gentle",
  };
}

function attemptDetail(over: Partial<AttemptDetail> = {}): AttemptDetail {
  return {
    quiz_id: "attempt-1",
    status: "in_progress",
    resumable: true,
    difficulty: "gentle",
    concept_node_id: "recursion",
    questions: [question(1), question(2), question(3), question(4), question(5)],
    responses: [
      { question_index: 0, selected_index: 1, is_correct: true, answered_at: "2026-08-22T00:00:00Z" },
      { question_index: 1, selected_index: 0, is_correct: false, answered_at: "2026-08-22T00:01:00Z" },
    ],
    score: null,
    total: null,
    created_at: "2026-08-22T00:00:00Z",
    ...over,
  };
}

function buildHome(over: Partial<QuizHomeData> = {}): QuizHomeData {
  const nodes = over.nodes ?? NODES;
  const courses = over.courses ?? COURSES;
  const attempts: AttemptSummary[] = over.attempts ?? [];
  const candidates = rankCandidates(nodes, courses, attempts);
  const primary = primaryOf(candidates);
  return {
    status: "ready",
    error: null,
    nodes,
    edges: over.edges ?? EDGES,
    courses,
    attempts,
    candidates,
    primary,
    alternatives: alternativesOf(candidates, primary),
    due: dueSet(nodes),
    dueQueue: queueFor("due", nodes),
    planned: false,
    byCourse: groupByCourse(nodes, courses),
    resumable: null,
    // A2 fix round 5: the hook now describes the concept the CARD shows, which a
    // deep link overrides. `primaryDescription` is a deprecated alias.
    cardConceptId: primary?.node.id ?? null,
    cardDescription: null,
    primaryDescription: null,
    // Settled by default: a failed or finished fetch, so the built sentence
    // shows; the in-flight placeholder has its own test.
    cardDescriptionPending: false,
    prefetchDescription: vi.fn(),
    refresh: vi.fn(),
    discard: vi.fn(),
    ...over,
  };
}

function buildActions(): QuizActions {
  return {
    configure: vi.fn(),
    setConfig: vi.fn(),
    start: vi.fn(),
    select: vi.fn(),
    submitAnswer: vi.fn(),
    next: vi.fn(),
    finish: vi.fn(),
    requestLeave: vi.fn(),
    cancelLeave: vi.fn(),
    confirmLeave: vi.fn(),
    resume: vi.fn(),
    practiseMissed: vi.fn(),
    nextInQueue: vi.fn(),
    exit: vi.fn(),
    cancel: vi.fn(),
    flag: vi.fn(),
    dismissError: vi.fn(),
    retry: vi.fn(),
  };
}

function mount(
  over: {
    home?: Partial<QuizHomeData>;
    entry?: EntryRequest;
    config?: QuizConfig | null;
    /** The live session. Cancel reads `session.source`, NOT the entry's. */
    session?: QuizSession;
  } = {},
) {
  const home = buildHome(over.home);
  const actions = buildActions();
  const onPickedChange = vi.fn();
  const view = render(
    <QuizHome
      userId="u1"
      home={home}
      config={over.config === undefined ? CONFIG : over.config}
      entry={over.entry ?? entry()}
      session={over.session ?? session()}
      actions={actions}
      onPickedChange={onPickedChange}
    />,
  );
  return { home, actions, view, onPickedChange };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

// ── Tests ────────────────────────────────────────────────────────────────

describe("QuizHome — the proposal", () => {
  it("offers the ranked primary and starts it with the session config", () => {
    const { actions } = mount();

    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("Recursion");
    // The config line is read, not written: [2, 4] / gentle came off `/config`.
    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("2 questions, gentle");

    fireEvent.click(screen.getByTestId("quiz-start"));

    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "concept", conceptId: "recursion" },
        conceptId: "recursion",
        courseId: "c-cs",
      },
      SESSION_CONFIG,
    );
  });

  it("captions a deep-linked card with the sentence fetched for THAT concept", () => {
    // The hook describes the concept the CARD shows, deep link included (A2 fix
    // round 5) — so the paragraph belongs to Matrices, not to the ranked primary.
    mount({
      home: { cardConceptId: "matrices", cardDescription: "A rectangular array of numbers." },
      entry: entry({ concept: "matrices", source: { kind: "tree" } }),
    });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(proposal).toHaveTextContent("Matrices");
    expect(proposal).toHaveTextContent("A rectangular array of numbers.");
  });

  it("holds a placeholder, not a stand-in sentence, while the description is in flight", () => {
    // Showing the built sentence and then replacing it a moment later read as
    // a glitch; the stand-in is only for a fetch that failed.
    mount({ home: { cardDescription: null, cardDescriptionPending: true } });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(screen.getByTestId("quiz-definition-pending")).toBeInTheDocument();
    expect(proposal).not.toHaveTextContent("connected concepts");
  });

  it("falls back to the built sentence when the description could not be fetched", () => {
    mount({ home: { cardDescription: null, cardDescriptionPending: false } });

    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent(
      "CS101 · struggling · 3 connected concepts",
    );
  });

  it("warms a row's description once the student rests on it, not on a sweep", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { home } = mount();
    // A pass over a row on the way somewhere else costs nothing.
    fireEvent.pointerEnter(screen.getByTestId("quiz-pick-eigenvalues"));
    fireEvent.pointerLeave(screen.getByTestId("quiz-pick-eigenvalues"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(home.prefetchDescription).not.toHaveBeenCalled();

    fireEvent.pointerEnter(screen.getByTestId("quiz-pick-determinants"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(home.prefetchDescription).toHaveBeenCalledWith("determinants");

    fireEvent.focus(screen.getByTestId("quiz-pick-base-cases"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(home.prefetchDescription).toHaveBeenCalledWith("base-cases");
    expect(home.prefetchDescription).toHaveBeenCalledTimes(2);
  });

  it("does not let the pointer leaving one row cancel keyboard focus on another", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { home } = mount();
    fireEvent.focus(screen.getByTestId("quiz-pick-base-cases"));
    fireEvent.pointerEnter(screen.getByTestId("quiz-pick-eigenvalues"));
    fireEvent.pointerLeave(screen.getByTestId("quiz-pick-eigenvalues"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(home.prefetchDescription).toHaveBeenCalledWith("base-cases");
    expect(home.prefetchDescription).not.toHaveBeenCalledWith("eigenvalues");
  });

  it("has no Cancel link and no eyebrow labels — the sidebar is the way out", () => {
    mount();
    expect(screen.queryByTestId("quiz-cancel")).toBeNull();
    expect(screen.queryByText("Ready for you")).toBeNull();
    expect(screen.queryByText("Choose a topic")).toBeNull();
    // The topic column keeps its name for assistive tech.
    expect(screen.getByRole("region", { name: "Choose a topic" })).toBeInTheDocument();
  });

  it("has no Cancel link when there is nothing to propose either", () => {
    mount({ home: { nodes: [], edges: [] } });
    expect(screen.getByTestId("quiz-empty-state")).toHaveTextContent("Your tree is empty");
    expect(screen.queryByTestId("quiz-cancel")).toBeNull();
  });
});

describe("QuizHome — the resume strip", () => {
  it("names the concept and resumes the attempt", () => {
    const { actions } = mount({
      home: { resumable: { attempt: attemptDetail(), session: null, answered: 2 } },
    });

    const strip = screen.getByTestId("quiz-resume-strip");
    expect(strip).toHaveTextContent("You left a quiz on Recursion — 2 of 5 answered");

    fireEvent.click(within(strip).getByTestId("quiz-resume"));
    expect(actions.resume).toHaveBeenCalledWith("attempt-1");
  });

  it("hands Discard to the hook, which abandons it server-side (G4)", () => {
    // The screen states the intent and nothing else: hiding the row locally,
    // the abandon call and the reload are one operation, and splitting them
    // across the component is how they drifted apart before (the row used to
    // be hidden here and never closed anywhere).
    const { home } = mount({
      home: { resumable: { attempt: attemptDetail(), session: null, answered: 2 } },
    });

    fireEvent.click(screen.getByTestId("quiz-resume-discard"));

    expect(home.discard).toHaveBeenCalledWith("attempt-1");
  });

  it("is absent when nothing is resumable", () => {
    mount();
    expect(screen.queryByTestId("quiz-resume-strip")).toBeNull();
  });
});

describe("QuizHome — the due row", () => {
  it("starts a capped queue of short attempts (R-4)", () => {
    const { actions } = mount();

    const row = screen.getByTestId("quiz-review-due");
    expect(row).toHaveTextContent("7 concepts across 2 courses");

    fireEvent.click(row);

    const [request, config] = (actions.start as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(request.intent).toBe("review");
    expect(request.scope.kind).toBe("due");
    // Seven concepts are due; a session runs at most QUEUE_MAX of them.
    expect(request.scope.queue).toHaveLength(5);
    // Weakest first, and the first one is what generates.
    expect(request.scope.queue[0]).toBe("determinants");
    expect(request.conceptId).toBe("determinants");
    expect(config.count).toBe(QUEUE_COUNT);
  });

  it("is hidden when nothing is due", () => {
    const mastered = NODES.map(n => ({ ...n, mastery_tier: "mastered" as const }));
    mount({ home: { nodes: mastered } });
    expect(screen.queryByTestId("quiz-review-due")).toBeNull();
  });
});

describe("QuizHome — picking a concept", () => {
  it("makes a topic row the card, and Start acts on it", () => {
    const { actions, onPickedChange } = mount();

    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));

    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Determinants");
    expect(screen.getByTestId("quiz-pick-reset")).toBeInTheDocument();
    // No dialog: the card beside the list is where it is started from.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onPickedChange).toHaveBeenLastCalledWith("determinants");

    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "concept", conceptId: "determinants" },
        conceptId: "determinants",
        courseId: "c-math",
      },
      SESSION_CONFIG,
    );
  });

  it("swaps the list too: the picked row leaves, the old card's concept returns, tinted once", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));

    const list = screen.getByTestId("quiz-pick-list");
    expect(within(list).queryByTestId("quiz-pick-determinants")).toBeNull();
    expect(within(list).getByTestId("quiz-pick-recursion")).toHaveAttribute("data-returned", "true");
    // The tint runs once; a later re-render of the list must not replay it.
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(within(screen.getByTestId("quiz-pick-list")).getByTestId("quiz-pick-recursion")).not.toHaveAttribute(
      "data-returned",
    );
  });

  it("plays the card's entrance on a swap, not on arrival", () => {
    // Motion allowed, explicitly: the entrance is skipped under "reduce".
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    __resetReducedMotionStoreForTests();
    mount();
    expect(screen.getByTestId("quiz-proposal")).not.toHaveAttribute("data-entering");
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(screen.getByTestId("quiz-proposal")).toHaveAttribute("data-entering", "true");
    window.matchMedia = original;
    __resetReducedMotionStoreForTests();
  });

  it("opens Adjust on the picked concept", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-base-cases"));
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(screen.getByTestId("quiz-adjust-dialog")).toHaveTextContent("Base cases · CS101");
  });

  it("goes back to the suggestion", () => {
    const { onPickedChange } = mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    fireEvent.click(screen.getByTestId("quiz-pick-reset"));

    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Recursion");
    expect(screen.queryByTestId("quiz-pick-reset")).toBeNull();
    expect(onPickedChange).toHaveBeenLastCalledWith(null);
  });

  it("treats picking the suggested concept back as returning to the suggestion", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    // Recursion — the suggestion — is back in the list; picking it is "back".
    fireEvent.click(screen.getByTestId("quiz-pick-recursion"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Recursion");
    expect(screen.queryByTestId("quiz-pick-reset")).toBeNull();
  });

  it("lets a queue card's first concept be picked, and Back returns to the queue", () => {
    mount({ entry: entry({ course: "c-cs", source: { kind: "dashboard" } }) });
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Practice CS101");

    // The queue opens on Tail recursion, which stays in the list; picking it
    // must do something.
    fireEvent.click(screen.getByTestId("quiz-pick-tail-recursion"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Tail recursion");
    expect(screen.getByTestId("quiz-pick-reset")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("quiz-pick-reset"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Practice CS101");
  });

  it("drops a deep link's reason once the student picks something else", () => {
    mount({ entry: entry({ concept: "matrices", source: { kind: "notes", noteId: "n1" } }) });
    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("From your note");
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(screen.getByTestId("quiz-proposal")).not.toHaveTextContent("From your note");
  });

  it("holds the definition's placeholder until the hook has described the pick", () => {
    // The hook describes ITS card, and catches up with a pick a render later;
    // until then there is no sentence to show for the new concept.
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-base-cases"));
    expect(screen.getByTestId("quiz-definition-pending")).toBeInTheDocument();
  });

  it("lists each course weakest first, without the concept already proposed", () => {
    mount();

    const list = screen.getByTestId("quiz-pick-list");
    const ids = Array.from(list.querySelectorAll("[data-testid^='quiz-pick-']")).map(el =>
      el.getAttribute("data-testid"),
    );
    // Recursion is on the card, so it is not offered again beside it. Each
    // row carries the same meta line as the card.
    expect(ids).toEqual([
      "quiz-pick-tail-recursion",
      "quiz-pick-stack-frames",
      "quiz-pick-base-cases",
      "quiz-pick-determinants",
      "quiz-pick-eigenvalues",
      "quiz-pick-matrices",
    ]);
    expect(within(list).getByTestId("quiz-pick-base-cases")).toHaveTextContent("52% · learning");
  });

  it("heads each course group with its name alone when there are several", () => {
    mount();
    const list = screen.getByTestId("quiz-pick-list");
    expect(within(list).getByRole("heading", { name: "Intro to Computer Science" })).toBeInTheDocument();
    expect(within(list).queryByText(/CS101 ·/)).toBeNull();
  });

  it("draws no course heading when there is only one course", () => {
    const csOnly = NODES.filter(n => n.course_id === "c-cs");
    mount({ home: { nodes: csOnly } });

    const list = screen.getByTestId("quiz-pick-list");
    expect(within(list).queryByRole("heading", { name: "Intro to Computer Science" })).toBeNull();
    expect(within(list).getByTestId("quiz-pick-base-cases")).toBeInTheDocument();
  });
});

describe("QuizHome — searching the topic list", () => {
  const search = (q: string) =>
    fireEvent.change(screen.getByTestId("quiz-topic-search"), { target: { value: q } });
  const rowIds = () =>
    Array.from(
      screen.getByTestId("quiz-pick-list").querySelectorAll("[data-testid^='quiz-pick-']"),
    ).map(el => el.getAttribute("data-testid"));

  it("filters by concept name, case-insensitively", () => {
    mount();
    search("STACK");
    expect(rowIds()).toEqual(["quiz-pick-stack-frames"]);
  });

  it("clears on Escape", () => {
    mount();
    search("stack");
    fireEvent.keyDown(screen.getByTestId("quiz-topic-search"), { key: "Escape" });
    expect(screen.getByTestId("quiz-topic-search")).toHaveValue("");
  });

  it("matches a course code", () => {
    mount();
    search("cs101");
    expect(rowIds()).toEqual([
      "quiz-pick-tail-recursion",
      "quiz-pick-recursion",
      "quiz-pick-stack-frames",
      "quiz-pick-base-cases",
    ]);
  });

  it("finds the concept on the card too", () => {
    // Recursion is held back from the list while it is the proposal, but a
    // student who types its name expects to see it.
    mount();
    search("recursion");
    expect(rowIds()).toContain("quiz-pick-recursion");
  });

  it("says so when nothing matches, and restores the list when cleared", () => {
    mount();
    search("zzz");
    expect(screen.getByTestId("quiz-topic-search-empty")).toHaveTextContent("No concepts match “zzz”");
    search("");
    expect(screen.queryByTestId("quiz-topic-search-empty")).toBeNull();
  });
});

describe("QuizHome — narrowing the topic list to a course", () => {
  const rowIds = () =>
    Array.from(
      screen.getByTestId("quiz-pick-list").querySelectorAll("[data-testid^='quiz-pick-']"),
    ).map(el => el.getAttribute("data-testid"));

  it("offers All plus one pill per course, and a pill shows only that course", () => {
    mount();
    expect(screen.getByTestId("quiz-course-all")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByTestId("quiz-course-c-math"));
    expect(screen.getByTestId("quiz-course-c-math")).toHaveAttribute("aria-pressed", "true");
    expect(rowIds()).toEqual(["quiz-pick-determinants", "quiz-pick-eigenvalues", "quiz-pick-matrices"]);
    // One course on screen: no heading restating the pill.
    expect(within(screen.getByTestId("quiz-pick-list")).queryByText(/MATH/)).toBeNull();

    fireEvent.click(screen.getByTestId("quiz-course-all"));
    expect(rowIds()).toHaveLength(6);
  });

  it("composes with the search", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-course-c-cs"));
    fireEvent.change(screen.getByTestId("quiz-topic-search"), { target: { value: "re" } });
    // Both filters apply: CS101 concepts whose name contains "re".
    expect(rowIds()).toEqual(["quiz-pick-tail-recursion", "quiz-pick-recursion"]);
  });

  it("names the course when it has nothing else to offer", () => {
    const csOnlyOne = NODES.filter(n => n.course_id === "c-math" || n.id === "recursion");
    mount({ home: { nodes: csOnlyOne } });
    fireEvent.click(screen.getByTestId("quiz-course-c-cs"));
    // Recursion is the card, so CS101 has nothing left to list.
    expect(screen.getByTestId("quiz-topic-search-empty")).toHaveTextContent("Nothing else in CS101 yet");
  });

  it("draws no pills for a single course", () => {
    mount({ home: { nodes: NODES.filter(n => n.course_id === "c-cs") } });
    expect(screen.queryByTestId("quiz-course-all")).toBeNull();
  });
});

describe("QuizHome — the due set", () => {
  it("is a link under the card's actions, not a row in the topic list", () => {
    mount();
    const due = screen.getByTestId("quiz-review-due");
    expect(within(screen.getByTestId("quiz-proposal")).getByTestId("quiz-review-due")).toBe(due);
    expect(within(screen.getByTestId("quiz-pick-list")).queryByTestId("quiz-review-due")).toBeNull();
  });
});

describe("QuizHome — the live neighbourhood", () => {
  it("keeps the same graph when another topic is picked, so it moves rather than rebuilds", () => {
    mount();
    const before = screen.getByTestId("quiz-neighbourhood");
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Determinants");
    // Same element: only the card's text remounts (and fades up).
    expect(screen.getByTestId("quiz-neighbourhood")).toBe(before);
  });

  it("draws the card's concept with its neighbours, and a neighbour becomes the card", () => {
    mount();
    const graph = screen.getByTestId("quiz-neighbourhood");
    const ids = Array.from(graph.querySelectorAll("[data-testid='graph-node-item']")).map(li =>
      li.getAttribute("data-node-id"),
    );
    // Recursion's real neighbours, from EDGES.
    expect(ids).toEqual(expect.arrayContaining(["recursion", "base-cases", "stack-frames", "tail-recursion"]));

    const activate = (id: string) =>
      graph.querySelector(`[data-node-id='${id}'] [data-testid='graph-node-activate']`) as HTMLElement;
    // The centre already is the card.
    fireEvent.click(activate("recursion"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Recursion");
    expect(screen.queryByTestId("quiz-pick-reset")).toBeNull();

    fireEvent.click(activate("base-cases"));
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Base cases");
  });
});

describe("QuizHome — the adjust dialog", () => {
  it("marks the link active while open and writes the choices back on Done", () => {
    const { actions } = mount();

    const link = screen.getByTestId("quiz-adjust");
    expect(link).not.toHaveAttribute("data-active");

    fireEvent.click(link);
    expect(screen.getByTestId("quiz-adjust")).toHaveAttribute("data-active", "true");
    expect(actions.configure).toHaveBeenCalledWith(true);

    const dialog = screen.getByTestId("quiz-adjust-dialog");
    expect(dialog).toHaveTextContent("Recursion · CS101");
    fireEvent.click(within(dialog).getByTestId("quiz-seg-difficulty-fierce"));
    fireEvent.click(within(dialog).getByTestId("quiz-adjust-done"));

    expect(actions.setConfig).toHaveBeenCalledWith({
      count: 2,
      difficulty: "fierce",
      feedback: "at-end",
    });
    expect(actions.start).not.toHaveBeenCalled();
    expect(screen.queryByTestId("quiz-adjust-dialog")).toBeNull();
  });

  it("explains what the Answers choice changes", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));

    const dialog = screen.getByTestId("quiz-adjust-dialog");
    expect(dialog).toHaveTextContent("Answers stay hidden while you work");

    fireEvent.click(within(dialog).getByTestId("quiz-seg-feedback-as-you-go"));
    expect(dialog).toHaveTextContent("After each answer you'll see whether it was right");
  });

  it("starts with its own config", () => {
    const { actions } = mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));

    const dialog = screen.getByTestId("quiz-adjust-dialog");
    fireEvent.click(within(dialog).getByTestId("quiz-seg-count-4"));
    fireEvent.click(within(dialog).getByTestId("quiz-adjust-start"));

    expect(actions.start).toHaveBeenCalledWith(
      expect.objectContaining({ conceptId: "recursion" }),
      { count: 4, difficulty: "gentle", feedback: "at-end" },
    );
  });

  it("picks up settings that land after it was opened, instead of starting stale ones", () => {
    // Open Adjust before `GET /api/quiz/config` resolves and the `SET_CONFIG`
    // that follows moves `session.config` underneath the dialog. The draft used
    // to keep the pre-config values, so Start ran a quiz the card behind it had
    // already stopped describing.
    const home = buildHome();
    const actions = buildActions();
    const screenFor = (s: QuizSession) => (
      <QuizHome
        userId="u1"
        home={home}
        config={CONFIG}
        entry={entry()}
        session={s}
        actions={actions}
      />
    );
    const { rerender } = render(screenFor(session()));

    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(screen.getByTestId("quiz-adjust-start")).toHaveTextContent("Start · 2 gentle");

    rerender(
      screenFor(session({ config: { count: 4, difficulty: "fierce", feedback: "at-end" } })),
    );
    expect(screen.getByTestId("quiz-adjust-start")).toHaveTextContent("Start · 4 fierce");

    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    expect(actions.start).toHaveBeenCalledWith(expect.objectContaining({ conceptId: "recursion" }), {
      count: 4,
      difficulty: "fierce",
      feedback: "at-end",
    });
  });

  it("keeps a choice made in the dialog when nothing outside it moved", () => {
    // The other half of the effect above: re-seeding must not fire on a plain
    // re-render, or the settings row would snap back while it is being used.
    const { actions, home, view } = mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.click(within(screen.getByTestId("quiz-adjust-dialog")).getByTestId("quiz-seg-count-4"));

    view.rerender(
      <QuizHome
        userId="u1"
        home={home}
        config={CONFIG}
        entry={entry()}
        session={session()}
        actions={actions}
      />,
    );
    expect(screen.getByTestId("quiz-adjust-start")).toHaveTextContent("Start · 4 gentle");
  });
});

describe("QuizHome — arrival", () => {
  it("makes a `?concept=` link the proposal, with its own reason", () => {
    const { actions } = mount({
      entry: entry({ concept: "matrices", source: { kind: "tree", conceptId: "matrices" } }),
    });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(proposal).toHaveTextContent("Matrices");
    expect(proposal).toHaveTextContent("From your tree");

    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      expect.objectContaining({ conceptId: "matrices", courseId: "c-math" }),
      SESSION_CONFIG,
    );
  });

  it("resolves a legacy `?topic=` name the same way", () => {
    // The other half of the deep-link path: `topic` is a concept NAME, matched
    // case-insensitively (the tree's and dashboard's old links).
    const { actions } = mount({
      entry: entry({ topic: "matrices", source: { kind: "link" } }),
    });

    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("Matrices");
    expect(toast.info).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      expect.objectContaining({ conceptId: "matrices", courseId: "c-math" }),
      SESSION_CONFIG,
    );
  });

  it("says where a note's concept came from", () => {
    mount({
      entry: entry({ concept: "matrices", source: { kind: "notes", noteId: "n1" } }),
    });
    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("From your note");
  });

  it("keeps the topic list beside a deep link when nothing is due", () => {
    // A deep link onto a tree with nothing left to review: the card stands,
    // nothing is due, and every other concept is still one click away.
    const mastered = NODES.map(n => ({ ...n, mastery_tier: "mastered" as const }));
    mount({
      home: { nodes: mastered },
      entry: entry({ concept: "matrices", source: { kind: "tree" } }),
    });

    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("Matrices");
    expect(screen.queryByTestId("quiz-review-due")).toBeNull();
    const list = screen.getByTestId("quiz-pick-list");
    expect(within(list).queryByTestId("quiz-pick-matrices")).toBeNull();
    expect(within(list).getByTestId("quiz-pick-recursion")).toBeInTheDocument();
  });

  it("says so once when the link names something outside the semester", () => {
    const { view } = mount({
      entry: entry({ concept: "not-in-this-term", source: { kind: "link" } }),
    });

    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith("That concept isn't in your current semester");
    // …and the ordinary home renders underneath.
    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("Recursion");

    view.rerender(
      <QuizHome
        userId="u1"
        home={buildHome()}
        config={CONFIG}
          entry={entry({ concept: "not-in-this-term", source: { kind: "link" } })}
        session={session()}
        actions={buildActions()}
      />,
    );
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it("turns `?course=` into a course queue", () => {
    const { actions } = mount({
      entry: entry({ course: "c-cs", source: { kind: "tree", returnTo: "/tree" } }),
    });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(proposal).toHaveTextContent("Practice CS101");
    expect(proposal).toHaveTextContent("4 concepts to practice");
    expect(proposal).toHaveTextContent(`${QUEUE_COUNT} questions each, gentle`);

    fireEvent.click(screen.getByTestId("quiz-start"));
    const [request, config] = (actions.start as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(request.scope).toEqual({
      kind: "course",
      courseId: "c-cs",
      queue: ["tail-recursion", "recursion", "stack-frames", "base-cases"],
    });
    expect(config.count).toBe(QUEUE_COUNT);
  });

  it("turns `?scope=due` into the due card", () => {
    const { actions } = mount({ entry: entry({ scope: "due", source: { kind: "dashboard" } }) });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(proposal).toHaveTextContent("Review everything due");
    expect(proposal).toHaveTextContent("7 concepts across 2 courses, starting with the 5 weakest");
    // The card already is the due set, so the list does not offer it again.
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Review everything due");
    expect(screen.queryByTestId("quiz-review-due")).toBeNull();

    fireEvent.click(screen.getByTestId("quiz-start"));
    const [request] = (actions.start as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(request.intent).toBe("review");
    expect(request.scope.queue).toHaveLength(5);
  });
});

describe("QuizHome — the states with no proposal", () => {
  it("sends a student with no courses somewhere they can add one", () => {
    mount({ home: { nodes: [], courses: [], edges: [] } });

    const empty = screen.getByTestId("quiz-empty-state");
    expect(empty).toHaveTextContent("Add a course to start quizzing");
    expect(within(empty).getByRole("link")).toHaveAttribute("href", "/dashboard");
  });

  it("offers both ways to grow an empty tree", () => {
    mount({ home: { nodes: [], edges: [] } });

    const empty = screen.getByTestId("quiz-empty-state");
    expect(empty).toHaveTextContent("Your tree is empty");
    const hrefs = within(empty)
      .getAllByRole("link")
      .map(a => a.getAttribute("href"));
    expect(hrefs).toEqual(["/library", "/learn"]);
  });

  it("still offers the list when everything is mastered", () => {
    const mastered = NODES.map(n => ({ ...n, mastery_tier: "mastered" as const }));
    mount({ home: { nodes: mastered } });

    expect(screen.getByTestId("quiz-empty-state")).toHaveTextContent("Nothing needs review");
    // No card, so nothing is held back from the list.
    expect(
      within(screen.getByTestId("quiz-pick-list")).getByTestId("quiz-pick-recursion"),
    ).toBeInTheDocument();
  });

  it("offers a retry when the load failed", () => {
    const { home } = mount({
      home: {
        status: "error",
        error: { code: "NETWORK", message: "You look offline.", retryable: true },
      },
    });

    expect(screen.getByTestId("quiz-home-error")).toHaveTextContent("You look offline.");
    fireEvent.click(screen.getByTestId("quiz-home-retry"));
    expect(home.refresh).toHaveBeenCalled();
  });

  it("shows no options at all until `/config` lands", () => {
    mount({ config: null });
    fireEvent.click(screen.getByTestId("quiz-adjust"));

    const dialog = screen.getByTestId("quiz-adjust-dialog");
    expect(within(dialog).queryByTestId("quiz-seg-count")).toBeNull();
    expect(within(dialog).queryByTestId("quiz-seg-difficulty")).toBeNull();
    // The one list that is a client concept (R-2) is always there.
    expect(within(dialog).getByTestId("quiz-seg-feedback")).toBeInTheDocument();
  });
});

// ── Characterization (pinned before the complexity split) ─────────────────
//
// The rendered DOM of every state the home can be in, byte for byte, plus the
// handler effects the specification tests above leave unpinned. The
// neighbourhood's own graph is emptied first: it is `KnowledgeGraph2D`'s
// output, not this screen's, and its layout is a simulation.

function homeDom(): string {
  // A string edit rather than a clone: jsdom cannot clone some inline styles.
  return screen
    .getByTestId("quiz-home")
    .outerHTML.replace(
      /(data-testid="quiz-neighbourhood">)[\s\S]*?(<\/div><div class="quiz-home__actions">)/,
      "$1$2",
    );
}

function withMatchMedia(matches: (query: string) => boolean) {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  __resetReducedMotionStoreForTests();
  return () => {
    window.matchMedia = original;
    __resetReducedMotionStoreForTests();
  };
}

describe("QuizHome — characterization: rendered DOM per state", () => {
  // The meta line ("last studied N days ago") counts CALENDAR days from the
  // real clock in the LOCAL timezone, so a snapshot of it depends on both the
  // day and the machine's TZ. Pin both: only Date is faked (the tests' other
  // timers stay real), and the zone is UTC so the fixture's 2026-08-18T00:00Z
  // and this instant fall on the same calendar dates everywhere (84 days).
  beforeEach(() => {
    vi.stubEnv("TZ", "UTC");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const mastered = NODES.map(n => ({ ...n, mastery_tier: "mastered" as const }));
  const cases: [string, Parameters<typeof mount>[0]][] = [
    ["the ranked proposal", {}],
    ["a description on the card", { home: { cardDescription: "Calling yourself." } }],
    ["a description in flight", { home: { cardDescriptionPending: true } }],
    ["a course queue", { entry: entry({ course: "c-cs", source: { kind: "dashboard" } }) }],
    ["the due card", { entry: entry({ scope: "due", source: { kind: "dashboard" } }) }],
    ["a tree deep link", { entry: entry({ concept: "matrices", source: { kind: "tree" } }) }],
    ["a link deep link", { entry: entry({ concept: "matrices", source: { kind: "link" } }) }],
    ["the resume strip", { home: { resumable: { attempt: attemptDetail(), session: null, answered: 2 } } }],
    ["answers as you go", { session: session({ config: { ...SESSION_CONFIG, feedback: "as-you-go" } }) }],
    [
      "a queue answering as it goes",
      {
        entry: entry({ course: "c-cs", source: { kind: "dashboard" } }),
        session: session({ config: { ...SESSION_CONFIG, feedback: "as-you-go" } }),
      },
    ],
    ["everything mastered", { home: { nodes: mastered } }],
    ["one course", { home: { nodes: NODES.filter(n => n.course_id === "c-cs") } }],
    ["loading", { home: { status: "loading", nodes: [], edges: [], courses: [] } }],
    [
      "an error",
      { home: { status: "error", error: { code: "NETWORK", message: "You look offline.", retryable: true } } },
    ],
    ["no courses", { home: { nodes: [], courses: [], edges: [] } }],
    ["an empty tree", { home: { nodes: [], edges: [] } }],
  ];

  it.each(cases)("%s", (_name, over) => {
    mount(over);
    expect(homeDom()).toMatchSnapshot();
  });

  it("a picked concept", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(homeDom()).toMatchSnapshot();
  });

  it("a picked concept, the hook caught up", () => {
    const { home, actions, view } = mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    view.rerender(
      <QuizHome
        userId="u1"
        home={{ ...home, cardConceptId: "determinants", cardDescription: "The scaling factor." }}
        config={CONFIG}
        entry={entry()}
        session={session()}
        actions={actions}
      />,
    );
    expect(homeDom()).toMatchSnapshot();
  });

  it("a search with no match, and a narrowed course", () => {
    mount();
    fireEvent.change(screen.getByTestId("quiz-topic-search"), { target: { value: "  ZZZ " } });
    expect(homeDom()).toMatchSnapshot();
    fireEvent.change(screen.getByTestId("quiz-topic-search"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("quiz-course-c-math"));
    expect(homeDom()).toMatchSnapshot();
  });

  it("the adjust dialog on a course queue", () => {
    mount({ entry: entry({ course: "c-cs", source: { kind: "dashboard" } }) });
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(homeDom()).toMatchSnapshot();
    const dialog = screen.getByTestId("quiz-adjust-dialog");
    expect(dialog).toHaveTextContent("Tail recursion · CS101");
    expect(dialog).toHaveAttribute("style", "--quiz-accent: #7b4b99;");
  });
});

describe("QuizHome — characterization: behaviour", () => {
  it("binds the card's course accent on the root, and none without a card", () => {
    mount();
    expect(screen.getByTestId("quiz-home")).toHaveAttribute("style", "--quiz-accent: #7b4b99;");
    cleanup();
    const mastered = NODES.map(n => ({ ...n, mastery_tier: "mastered" as const }));
    mount({ home: { nodes: mastered } });
    expect(screen.getByTestId("quiz-home")).not.toHaveAttribute("style");
  });

  it("reports no pick on arrival", () => {
    const { onPickedChange } = mount();
    expect(onPickedChange).toHaveBeenCalledWith(null);
    expect(onPickedChange).not.toHaveBeenCalledWith(expect.any(String));
  });

  it("forgets a pick when a new deep link arrives", () => {
    const { home, actions, onPickedChange } = mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(onPickedChange).toHaveBeenLastCalledWith("determinants");
    cleanup();
    render(
      <QuizHome
        userId="u1"
        home={home}
        config={CONFIG}
        entry={entry({ concept: "matrices", source: { kind: "tree" } })}
        session={session()}
        actions={actions}
        onPickedChange={onPickedChange}
      />,
    );
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Matrices");
  });

  it("drops a pick, in place, when the entry changes underneath it", () => {
    const { home, actions, view, onPickedChange } = mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    view.rerender(
      <QuizHome
        userId="u1"
        home={home}
        config={CONFIG}
        entry={entry({ concept: "matrices", source: { kind: "tree" } })}
        session={session()}
        actions={actions}
        onPickedChange={onPickedChange}
      />,
    );
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Matrices");
    expect(screen.queryByTestId("quiz-pick-reset")).toBeNull();
    expect(onPickedChange).toHaveBeenLastCalledWith(null);
  });

  it("tints no row when a queue card's concept is picked", () => {
    mount({ entry: entry({ course: "c-cs", source: { kind: "dashboard" } }) });
    fireEvent.click(screen.getByTestId("quiz-pick-base-cases"));
    expect(screen.getByTestId("quiz-pick-list").querySelector("[data-returned]")).toBeNull();
  });

  it("skips the entrance under reduced motion", () => {
    // The default stub reports reduced motion.
    mount();
    fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
    expect(screen.getByTestId("quiz-proposal")).not.toHaveAttribute("data-entering");
  });

  it("scrolls the card into view on a phone, smoothly when motion is allowed", () => {
    const restore = withMatchMedia(q => q.includes("max-width"));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      mount();
      fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
      expect(scroll.mock.contexts[0]).toBe(screen.getByTestId("quiz-proposal"));
    } finally {
      restore();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("scrolls without animation on a phone under reduced motion", () => {
    const restore = withMatchMedia(() => true);
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      mount();
      fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
      expect(scroll).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    } finally {
      restore();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("scrolls when the laid-out grid is one column, whatever the viewport says", () => {
    // the columns stack by the page column's width (a container query), so a
    // wide window with the side nav open can still be stacked
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      mount();
      (document.querySelector(".quiz-home__grid") as HTMLElement).style.gridTemplateColumns = "846px";
      fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("does not scroll when the laid-out grid has its two columns, whatever the viewport says", () => {
    const restore = withMatchMedia(q => q.includes("max-width"));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      mount();
      (document.querySelector(".quiz-home__grid") as HTMLElement).style.gridTemplateColumns = "500px 1px 340px";
      fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      restore();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("does not scroll on a wide screen", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    try {
      mount();
      fireEvent.click(screen.getByTestId("quiz-pick-determinants"));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("prevents Escape's default only when there is a query to clear", () => {
    mount();
    const input = screen.getByTestId("quiz-topic-search");
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(true);
    fireEvent.change(input, { target: { value: "stack" } });
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
    expect(input).toHaveValue("stack");
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
    expect(input).toHaveValue("");
  });

  it("falls back to every course when the narrowed one leaves the list", () => {
    const { home, actions, view } = mount();
    fireEvent.click(screen.getByTestId("quiz-course-c-math"));
    const csOnly = NODES.filter(n => n.course_id === "c-cs");
    const next = buildHome({ nodes: [...csOnly, node("other", "Other", "c-other", 0.2, "struggling", 0)] });
    view.rerender(
      <QuizHome
        userId="u1"
        home={{ ...next, courses: home.courses, byCourse: groupByCourse(next.nodes, COURSES) }}
        config={CONFIG}
        entry={entry()}
        session={session()}
        actions={actions}
      />,
    );
    // Only CS101 is left; a single course draws no pills and lists everything.
    expect(screen.queryByTestId("quiz-course-all")).toBeNull();
    expect(within(screen.getByTestId("quiz-pick-list")).getByTestId("quiz-pick-base-cases")).toBeInTheDocument();
  });

  it("closes Adjust from its own close path without keeping or starting anything", () => {
    const { actions } = mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.keyDown(screen.getByTestId("quiz-adjust-dialog"), { key: "Escape" });
    expect(screen.queryByTestId("quiz-adjust-dialog")).toBeNull();
    expect(actions.configure).toHaveBeenLastCalledWith(false);
    expect(actions.setConfig).not.toHaveBeenCalled();
    expect(actions.start).not.toHaveBeenCalled();
    expect(screen.getByTestId("quiz-adjust")).toHaveAttribute("aria-pressed", "false");
  });

  it("remembers the dialog's choices when it starts, and closes", () => {
    const { actions } = mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.click(within(screen.getByTestId("quiz-adjust-dialog")).getByTestId("quiz-seg-count-4"));
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    expect(JSON.parse(window.localStorage.getItem("sapling_quiz_prefs") ?? "null")).toEqual({
      count: 4,
      difficulty: "gentle",
      feedback: "at-end",
      sessionMode: "practice",
    });
    expect(actions.configure).toHaveBeenLastCalledWith(false);
    expect(screen.queryByTestId("quiz-adjust-dialog")).toBeNull();
  });

  it("does not remember the dialog's choices on Done", () => {
    mount();
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.click(screen.getByTestId("quiz-adjust-done"));
    expect(window.localStorage.getItem("sapling_quiz_prefs")).toBeNull();
  });

  it("remembers a question format the session carries", () => {
    mount({ session: session({ config: { ...SESSION_CONFIG, questionFormat: "multiple_choice" } }) });
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    // The dialog's draft re-seeds from the scalar Adjust edits only (not Format).
    expect(JSON.parse(window.localStorage.getItem("sapling_quiz_prefs") ?? "null")).toEqual({
      count: 2,
      difficulty: "gentle",
      feedback: "at-end",
      sessionMode: "practice",
    });
  });

  it("starts a course queue from Adjust with the queue's own count", () => {
    const { actions } = mount({ entry: entry({ course: "c-cs", source: { kind: "dashboard" } }) });
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(screen.getByTestId("quiz-adjust-start")).toHaveTextContent(`Start · ${QUEUE_COUNT} gentle`);
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "course", courseId: "c-cs", queue: ["tail-recursion", "recursion", "stack-frames", "base-cases"] },
        conceptId: "tail-recursion",
        courseId: "c-cs",
      },
      { count: QUEUE_COUNT, difficulty: "gentle", feedback: "at-end" },
    );
  });

  it("starts the due set from the due card with the queue's count", () => {
    const { actions } = mount({ entry: entry({ scope: "due", source: { kind: "dashboard" } }) });
    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "review",
        scope: { kind: "due", queue: ["determinants", "tail-recursion", "recursion", "stack-frames", "eigenvalues"] },
        conceptId: "determinants",
        courseId: "c-math",
      },
      { ...SESSION_CONFIG, count: QUEUE_COUNT },
    );
  });

  it("starts the due link from a course card with the session's settings and the queue's count", () => {
    const { actions } = mount({
      entry: entry({ course: "c-cs", source: { kind: "dashboard" } }),
      session: session({ config: { count: 4, difficulty: "fierce", feedback: "as-you-go" } }),
    });
    fireEvent.click(screen.getByTestId("quiz-review-due"));
    const [request, config] = (actions.start as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(request.scope.kind).toBe("due");
    expect(config).toEqual({ count: QUEUE_COUNT, difficulty: "fierce", feedback: "as-you-go" });
  });

  // #872: the card used to be titled "Review everything due" here while every
  // other part of it (accent, neighbourhood, Adjust subtitle) described the
  // ranked primary, and Start ran another course's due queue. The card mode is
  // now derived from the queue the arrival actually proposes, so a `?course=`
  // with nothing due reads as the ordinary ranked card — the same as the
  // `?course=` with no `?scope=` below.
  it("offers the ranked concept, not the due queue, when a `?course=` with nothing due says `?scope=due` (#872)", () => {
    const { actions } = mount({
      entry: entry({ course: "c-none", scope: "due", source: { kind: "dashboard" } }),
    });
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Recursion");
    expect(screen.getByTestId("quiz-proposal")).not.toHaveTextContent("Review everything due");
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(screen.getByTestId("quiz-adjust-dialog")).toHaveTextContent("Recursion · CS101");
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    const [request] = (actions.start as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(request.intent).toBe("practice");
    expect(request.scope.kind).toBe("concept");
  });

  it("offers the ranked card when a `?course=` has nothing due", () => {
    mount({ entry: entry({ course: "c-none", source: { kind: "dashboard" } }) });
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Recursion");
    expect(screen.getByTestId("quiz-proposal")).not.toHaveTextContent("Suggested for you");
  });

  it("explains an unknown deep-link source with the default reason", () => {
    mount({ entry: entry({ concept: "matrices", source: { kind: "dashboard" } }) });
    expect(screen.getByTestId("quiz-proposal")).toHaveTextContent("Suggested for you");
  });

  it("does not toast an unresolved link until the tree has loaded", () => {
    const { home, actions, view } = mount({
      home: { status: "loading" },
      entry: entry({ concept: "not-in-this-term", source: { kind: "link" } }),
    });
    expect(toast.info).not.toHaveBeenCalled();
    view.rerender(
      <QuizHome
        userId="u1"
        home={{ ...home, status: "ready" }}
        config={CONFIG}
        entry={entry({ concept: "not-in-this-term", source: { kind: "link" } })}
        session={session()}
        actions={actions}
      />,
    );
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it("names a resumable attempt off the history, then generically, and counts its total", () => {
    mount({
      home: {
        resumable: {
          attempt: attemptDetail({ concept_node_id: "gone", questions: [], total: 7 }),
          session: null,
          answered: 1,
        },
        attempts: [{ quiz_id: "attempt-1", concept_name: "Old concept" } as AttemptSummary],
      },
    });
    expect(screen.getByTestId("quiz-resume-strip")).toHaveTextContent(
      "You left a quiz on Old concept — 1 of 7 answered",
    );
    cleanup();
    mount({
      home: {
        resumable: {
          attempt: attemptDetail({ concept_node_id: "gone", questions: [], total: null }),
          session: null,
          answered: 0,
        },
      },
    });
    expect(screen.getByTestId("quiz-resume-strip")).toHaveTextContent(
      "You left a quiz on a concept — 0 of 0 answered",
    );
  });
});

// ── Learning-loop spec §13 A143: the learner model's plan ───────────────────

describe("QuizHome with the learner model's plan (quiz_concept_plan)", () => {
  const PLAN: QuizPlan = {
    concepts: [
      { node_id: "matrices", concept_name: "Matrices", course_id: "c-math", reason: "due", p_known: 0.91, band: "profic", due_at: null, open_misconceptions: 0 },
      { node_id: "base-cases", concept_name: "Base cases", course_id: "c-cs", reason: "misconception", p_known: 0.47, band: "develop", due_at: null, open_misconceptions: 1 },
    ],
  };

  function planned(): Partial<QuizHomeData> {
    const candidates = rankFromPlan(PLAN, NODES, COURSES, []);
    const due = dueFromPlan(PLAN, NODES);
    return {
      candidates,
      primary: candidates[0],
      alternatives: alternativesOf(candidates, candidates[0]),
      due,
      dueQueue: due.conceptIds,
      planned: true,
      cardConceptId: "matrices",
    };
  }

  it("proposes the plan's first concept and says why, with its skill meter", () => {
    mount({ home: planned() });
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Matrices");
    expect(screen.getByTestId("quiz-plan-reason")).toHaveTextContent(
      "Due for review — bring it back before it fades. Skill meter: 91%.",
    );
  });

  it("states one measure on the card: the plan's skill meter, never the graph's score beside it", () => {
    mount({ home: planned() });
    const meta = document.querySelector(".quiz-home__meta");
    // the plan line says "Skill meter: 91%"; the meta keeps the band, no second number
    expect(meta?.textContent).toMatch(/^proficient · last studied /);
    expect(meta?.textContent).not.toMatch(/%/);
    expect(screen.getByTestId("quiz-proposal").textContent).not.toMatch(/44%|struggling/);
  });

  it("a picked concept the plan proposes reads its skill meter, the same number as its row", () => {
    mount({ home: planned() });
    const row = screen.getByTestId("quiz-pick-base-cases");
    expect(row.textContent).toMatch(/47% · developing · last studied /);
    fireEvent.click(row);
    expect(screen.queryByTestId("quiz-plan-reason")).toBeNull();
    expect(document.querySelector(".quiz-home__meta")?.textContent).toMatch(/^47% · developing · last studied /);
  });

  it("a concept the plan does not propose keeps the graph's score and tier", () => {
    mount({ home: planned() });
    expect(screen.getByTestId("quiz-pick-recursion").textContent).toMatch(/29% · struggling · last studied /);
  });

  it("orders a course's rows by the measure they show", () => {
    mount({ home: planned() });
    const rows = [...screen.getByTestId("quiz-pick-list").querySelectorAll("[data-testid^='quiz-pick-']")]
      .map(el => el.getAttribute("data-testid"));
    // c-cs: tail 12%, recursion 29%, stack 30%, base-cases skill 47% (graph 52%)
    expect(rows.indexOf("quiz-pick-base-cases")).toBeGreaterThan(rows.indexOf("quiz-pick-stack-frames"));
    // c-math: matrices is the card (hidden); eigenvalues 31% after determinants 5%
    expect(rows.indexOf("quiz-pick-eigenvalues")).toBeGreaterThan(rows.indexOf("quiz-pick-determinants"));
  });

  it("calls the due queue's order the most overdue", () => {
    mount({ home: planned(), entry: entry({ scope: "due" }) });
    expect(screen.getByTestId("quiz-proposal-name")).toHaveTextContent("Review everything due");
    expect(screen.getByText(/starting with the 1 most overdue/)).toBeInTheDocument();
  });

  it("Start generates on the plan's first concept, not the tier primary", () => {
    // Tier primary would be determinants (mastery 0.05); the plan leads with matrices.
    const { actions } = mount({ home: planned() });
    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "concept", conceptId: "matrices" },
        conceptId: "matrices",
        courseId: "c-math",
      },
      SESSION_CONFIG,
    );
  });

  it("Adjust Start keeps the plan's concept and only changes session config", () => {
    const { actions } = mount({ home: planned() });
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    expect(screen.getByTestId("quiz-adjust-dialog")).toHaveTextContent("Matrices · MATH210");
    fireEvent.click(within(screen.getByTestId("quiz-adjust-dialog")).getByTestId("quiz-seg-count-4"));
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "concept", conceptId: "matrices" },
        conceptId: "matrices",
        courseId: "c-math",
      },
      { count: 4, difficulty: "gentle", feedback: "at-end" },
    );
  });

  it("Start on a planned ?course= queues the course in plan order", () => {
    // Tier weakest-first for c-cs is tail → recursion → stack → base-cases;
    // the plan for this course is base-cases first (misconception).
    const candidates = rankFromPlan(PLAN, NODES, COURSES, []);
    const { actions } = mount({
      home: {
        ...planned(),
        courseCandidates: candidates.filter(c => c.node.course_id === "c-cs"),
        cardConceptId: "base-cases",
      },
      entry: entry({ course: "c-cs", source: { kind: "dashboard" } }),
    });
    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "practice",
        scope: { kind: "course", courseId: "c-cs", queue: ["base-cases"] },
        conceptId: "base-cases",
        courseId: "c-cs",
      },
      { ...SESSION_CONFIG, count: QUEUE_COUNT },
    );
  });

  it("Adjust Start on a planned due queue keeps overdue-first order", () => {
    const { actions } = mount({
      home: planned(),
      entry: entry({ scope: "due", source: { kind: "dashboard" } }),
    });
    fireEvent.click(screen.getByTestId("quiz-adjust"));
    fireEvent.click(screen.getByTestId("quiz-adjust-start"));
    expect(actions.start).toHaveBeenCalledWith(
      {
        intent: "review",
        scope: { kind: "due", queue: ["matrices"] },
        conceptId: "matrices",
        courseId: "c-math",
      },
      { ...SESSION_CONFIG, count: QUEUE_COUNT },
    );
  });

  it("explains nothing on the tier ranking's card", () => {
    mount();
    expect(screen.queryByTestId("quiz-plan-reason")).toBeNull();
  });
});

describe("QuizHome — arriving to start (`?start=1`)", () => {
  const startCalls = (actions: QuizActions) => (actions.start as ReturnType<typeof vi.fn>).mock.calls;
  // The page reads the live URL too (a remounted home must not restart), so
  // each case arrives on a URL that still carries the marker.
  beforeEach(() => { window.history.replaceState(null, "", "/quiz?from=link&start=1"); });

  it("does not start again once the marker has left the URL (closing a quiz remounts the home)", () => {
    window.history.replaceState(null, "", "/quiz?concept=base-cases&from=link");
    const { actions } = mount({ entry: entry({ concept: "base-cases", start: true, source: { kind: "link" } }) });
    expect(startCalls(actions)).toHaveLength(0);
  });

  it("starts a linked concept without a click, once", () => {
    const { actions, view } = mount({
      entry: entry({ concept: "base-cases", start: true, source: { kind: "link", returnTo: "/study" } }),
    });
    expect(startCalls(actions)).toHaveLength(1);
    const [request, config] = startCalls(actions)[0];
    expect(request.scope).toEqual({ kind: "concept", conceptId: "base-cases" });
    expect(config).toEqual(SESSION_CONFIG);
    // A re-render with the same entry does not start a second quiz.
    view.rerender(
      <QuizHome userId="u1" home={buildHome()} config={CONFIG}
        entry={entry({ concept: "base-cases", start: true, source: { kind: "link", returnTo: "/study" } })}
        session={session()} actions={actions} />,
    );
    expect(startCalls(actions)).toHaveLength(1);
  });

  it("starts a linked course's queue", () => {
    const { actions } = mount({ entry: entry({ course: "c-cs", start: true, source: { kind: "link" } }) });
    expect(startCalls(actions)).toHaveLength(1);
    const [request, config] = startCalls(actions)[0];
    expect(request.scope.kind).toBe("course");
    expect(config.count).toBe(QUEUE_COUNT);
  });

  it("starts a scope=due Practice cue stream with the entry queue (W3.3c)", () => {
    window.history.replaceState(null, "", "/quiz?scope=due&queue=determinants,recursion&from=link&start=1");
    const { actions } = mount({
      entry: entry({
        scope: "due",
        queue: ["determinants", "recursion"],
        start: true,
        source: { kind: "link", returnTo: "/study?course=c-math" },
      }),
    });
    expect(startCalls(actions)).toHaveLength(1);
    const [request, config] = startCalls(actions)[0];
    expect(request).toEqual({
      intent: "review",
      scope: { kind: "due", queue: ["determinants", "recursion"] },
      conceptId: "determinants",
      courseId: "c-math",
    });
    expect(config.count).toBe(QUEUE_COUNT);
  });

  it("drops the marker from the URL once it has acted", () => {
    window.history.replaceState(null, "", "/quiz?concept=base-cases&from=link&start=1");
    mount({ entry: entry({ concept: "base-cases", start: true, source: { kind: "link" } }) });
    expect(window.location.search).toBe("?concept=base-cases&from=link");
  });

  it("waits for the graph and /config before starting", () => {
    const { actions } = mount({
      entry: entry({ concept: "base-cases", start: true, source: { kind: "link" } }),
      config: null,
    });
    expect(startCalls(actions)).toHaveLength(0);
  });

  it("stays on the home when the link does not resolve", () => {
    const { actions } = mount({
      entry: entry({ concept: "not-in-this-term", start: true, source: { kind: "link" } }),
    });
    expect(startCalls(actions)).toHaveLength(0);
    expect(screen.getByTestId("quiz-proposal")).toBeInTheDocument();
  });

  it("never starts without the marker", () => {
    const { actions } = mount({ entry: entry({ concept: "base-cases", source: { kind: "link" } }) });
    expect(startCalls(actions)).toHaveLength(0);
  });
});

describe("QuizHome — arriving with several concepts (`?concepts=`)", () => {
  const startCalls = (actions: QuizActions) => (actions.start as ReturnType<typeof vi.fn>).mock.calls;
  const circled = (over: Partial<EntryRequest> = {}) =>
    entry({
      concepts: ["matrices", "base-cases", "recursion"],
      source: { kind: "dashboard", returnTo: "/dashboard/graph" },
      ...over,
    });

  it("proposes ONE quiz over them, at the student's own question count", () => {
    const { actions } = mount({ entry: circled() });

    const proposal = screen.getByTestId("quiz-proposal");
    expect(proposal).toHaveTextContent("One quiz on 3 concepts");
    expect(proposal).toHaveTextContent("Matrices · Base cases · Recursion");
    expect(toast.info).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(startCalls(actions)).toHaveLength(1);
    const [request, config] = startCalls(actions)[0];
    expect(request).toEqual({
      intent: "practice",
      scope: { kind: "concepts", conceptIds: ["matrices", "base-cases", "recursion"] },
      conceptId: "matrices",
      // Two courses, so no one course.
      courseId: null,
    });
    // Not a queue: the count is the session's, not the queue's.
    expect(config).toEqual(SESSION_CONFIG);
  });

  it("starts on arrival with `start=1`, once", () => {
    window.history.replaceState(null, "", "/quiz?concepts=matrices,base-cases&from=dashboard&start=1");
    const { actions } = mount({ entry: circled({ concepts: ["matrices", "base-cases"], start: true }) });
    expect(startCalls(actions)).toHaveLength(1);
    expect(startCalls(actions)[0][0].scope).toEqual({ kind: "concepts", conceptIds: ["matrices", "base-cases"] });
    // The marker is dropped; the list stays (re-encoded by URLSearchParams).
    expect(window.location.search).toBe("?concepts=matrices%2Cbase-cases&from=dashboard");
  });

  it("says so and offers the ordinary home when one of them is not in this term", () => {
    window.history.replaceState(null, "", "/quiz?concepts=matrices,elsewhere&from=dashboard&start=1");
    const { actions } = mount({ entry: circled({ concepts: ["matrices", "elsewhere"], start: true }) });
    expect(startCalls(actions)).toHaveLength(0);
    expect(toast.info).toHaveBeenCalledWith("Those concepts aren't all in your current semester");
    expect(screen.getByTestId("quiz-proposal")).not.toHaveTextContent("One quiz on");
  });

  it("becomes that one concept's quiz when the student picks a concept instead", () => {
    const { actions } = mount({ entry: circled() });
    fireEvent.click(screen.getByTestId("quiz-pick-eigenvalues"));
    expect(screen.getByTestId("quiz-proposal")).not.toHaveTextContent("One quiz on");
    fireEvent.click(screen.getByTestId("quiz-start"));
    expect(startCalls(actions)[0][0].scope).toEqual({ kind: "concept", conceptId: "eigenvalues" });
  });
});
