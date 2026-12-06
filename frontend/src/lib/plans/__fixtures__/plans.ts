/**
 * Plan fixtures for tests, built on the contract (`../types`) and shaped like
 * the boards (docs/design/tutor-plans/): board 1's Midterm 1 plan for CS 112
 * (6 concepts, 4 sessions, 2 done, session 3 today) and board 10's finished
 * Quiz 2 and stopped Quiz 3. Dates are the boards' (Fri Dec 5 2025 is
 * "today"); pass `FIXTURE_TODAY` wherever a helper takes `today`.
 */
import type { GraphNode } from "@/lib/data";
import { LEVEL_TIER, levelFor } from "@/lib/levels";
import type { Plan, PlanOptions, PlanPreview, PlanSession } from "../types";

/** A timestamp at `hour` local time on `date`: the plan pages date a timestamp
 *  by the student's local day, so a fixture pinned in UTC would move a day
 *  in some zones. */
export const localAt = (date: string, hour: number): string => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, hour).toISOString();
};

export const FIXTURE_TODAY = new Date(2025, 11, 5);

export const CS112 = "course-cs112";
export const MA242 = "course-ma242";

/** Board 1's concepts, in learning order, with their beliefs (null: not started). */
export const MIDTERM_CONCEPTS: { id: string; name: string; skill: number | null }[] = [
  { id: "c-bigo", name: "Big-O notation", skill: 0.86 },
  { id: "c-arrays", name: "Arrays, stacks and queues", skill: 0.81 },
  { id: "c-rec", name: "Recursion", skill: 0.52 },
  { id: "c-stack", name: "The call stack", skill: null },
  { id: "c-lists", name: "Linked lists", skill: 0.24 },
  { id: "c-trees", name: "Trees", skill: null },
];

/** The course graph's nodes for those concepts (a skill graph, `getGraph` normalised). */
export function planNodes(concepts = MIDTERM_CONCEPTS, courseId = CS112): GraphNode[] {
  return concepts.map((c) => ({
    id: c.id, name: c.name, subject: "Data Structures", color: "", course_id: courseId,
    mastery_score: c.skill ?? 0, mastery_tier: LEVEL_TIER[levelFor(c.skill)], skill: c.skill,
  }));
}

/** The beliefs by id, as `skillByIdOf(planNodes())` reads them. */
export const MIDTERM_SKILLS: ReadonlyMap<string, number | null> = new Map(MIDTERM_CONCEPTS.map((c) => [c.id, c.skill]));

export const nameOf = (id: string): string => MIDTERM_CONCEPTS.find((c) => c.id === id)?.name ?? id;

function session(index: number, over: Partial<PlanSession>): PlanSession {
  return {
    index, kind: "learn", state: "upcoming", date: null, concept_ids: [], check_in: false,
    session_id: null, finished_at: null, ...over,
  };
}

/** Board 1's sessions: Mon Dec 1 and Wed Dec 3 done, today (Fri Dec 5) next, Mon Dec 8 the practice exam. */
export function midtermSessions(): PlanSession[] {
  return [
    session(1, { state: "done", date: "2025-12-01", concept_ids: ["c-bigo"], check_in: true, session_id: "s-1", finished_at: localAt("2025-12-01", 19) }),
    session(2, { state: "done", date: "2025-12-03", concept_ids: ["c-arrays"], session_id: "s-2", finished_at: localAt("2025-12-03", 19) }),
    session(3, { state: "next", date: "2025-12-05", concept_ids: ["c-rec", "c-stack", "c-lists"] }),
    session(4, { kind: "practice_exam", date: "2025-12-08", concept_ids: ["c-trees"] }),
  ];
}

/** Board 1's active Midterm 1 plan for CS 112. */
export function midtermPlan(over: Partial<Plan> = {}): Plan {
  return {
    id: "plan-midterm1",
    course_id: CS112,
    target: { kind: "exam", ref_id: "exam-mid1", title: "Midterm 1", date: "2025-12-10", concept_ids: MIDTERM_CONCEPTS.map((c) => c.id) },
    status: "active",
    concept_ids: MIDTERM_CONCEPTS.map((c) => c.id),
    prerequisite_ids: ["c-stack"],
    note: "",
    sessions: midtermSessions(),
    readiness_start: { "c-bigo": 0.7, "c-arrays": 0.5, "c-rec": 0.3, "c-stack": null, "c-lists": null, "c-trees": null },
    readiness_end: null,
    created_at: localAt("2025-11-30", 15),
    ended_at: null,
    ...over,
  };
}

/** Board 10's finished Quiz 2 (CS 112): 4 sessions Nov 12 to Nov 20, 4 of 5 ready at the end. */
export function finishedPlan(over: Partial<Plan> = {}): Plan {
  const ids = ["c-q1", "c-q2", "c-q3", "c-q4", "c-q5"];
  const days = ["2025-11-12", "2025-11-14", "2025-11-17", "2025-11-20"];
  return {
    id: "plan-quiz2",
    course_id: CS112,
    target: { kind: "exam", ref_id: "quiz-2", title: "Quiz 2", date: "2025-11-21", concept_ids: ids },
    status: "finished",
    concept_ids: ids,
    prerequisite_ids: [],
    note: "",
    sessions: days.map((date, i) => session(i + 1, {
      state: "done", date, concept_ids: [ids[i]], session_id: `s-q${i + 1}`, finished_at: localAt(date, 19),
    })),
    readiness_start: { "c-q1": 0.4, "c-q2": null, "c-q3": null, "c-q4": null, "c-q5": null },
    readiness_end: { "c-q1": 0.92, "c-q2": 0.88, "c-q3": 0.84, "c-q4": 0.81, "c-q5": 0.6 },
    created_at: localAt("2025-11-11", 15),
    ended_at: localAt("2025-11-20", 19),
    ...over,
  };
}

/** Board 10's Quiz 3 (MA 242), stopped after 1 of 3 sessions on Nov 6. */
export function stoppedPlan(over: Partial<Plan> = {}): Plan {
  const ids = ["c-m1", "c-m2", "c-m3"];
  return {
    id: "plan-quiz3",
    course_id: MA242,
    target: { kind: "exam", ref_id: "quiz-3", title: "Quiz 3", date: "2025-11-10", concept_ids: ids },
    status: "stopped",
    concept_ids: ids,
    prerequisite_ids: [],
    note: "",
    sessions: [
      session(1, { state: "done", date: "2025-11-06", concept_ids: ["c-m1"], session_id: "s-m1", finished_at: localAt("2025-11-06", 19) }),
      session(2, { state: "next", date: "2025-11-07", concept_ids: ["c-m2"] }),
      session(3, { date: "2025-11-09", concept_ids: ["c-m3"] }),
    ],
    readiness_start: { "c-m1": null, "c-m2": null, "c-m3": null },
    readiness_end: { "c-m1": 0.55, "c-m2": 0.2, "c-m3": null },
    created_at: localAt("2025-11-05", 15),
    ended_at: new Date(2025, 10, 6, 19, 30).toISOString(),
    ...over,
  };
}

/** Board 9's New plan options for CS 112: Midterm 1 pre-selected. */
export function planOptions(over: Partial<PlanOptions> = {}): PlanOptions {
  return {
    targets: [
      { kind: "exam", ref_id: "exam-mid1", title: "Midterm 1", date: "2025-12-10", concept_ids: MIDTERM_CONCEPTS.map((c) => c.id) },
      { kind: "assignment", ref_id: "ps-5", title: "Problem set 5", date: "2025-12-12", concept_ids: ["c-rec"] },
      { kind: "exam", ref_id: "exam-final", title: "Final exam", date: "2025-12-18", concept_ids: [] },
      { kind: "course", ref_id: null, title: "Whole course", date: null, concept_ids: [] },
      { kind: "custom", ref_id: null, title: "My own pick", date: null, concept_ids: [] },
    ],
    default_index: 0,
    defaults: { session_count: 4, check_in: true, practice_exam: true },
    session_counts: [3, 4, 5, 6],
    concepts_max: 40,
    custom_concepts_max: 12,
    note_max: 500,
    ...over,
  };
}

/** The preview the Midterm 1 draft makes (board 9's "Your plan"). */
export function planPreview(over: Partial<PlanPreview> = {}): PlanPreview {
  const plan = midtermPlan();
  return {
    concept_ids: plan.concept_ids,
    prerequisite_ids: plan.prerequisite_ids,
    sessions: plan.sessions.map((s) => ({ ...s, state: s.index === 1 ? "next" : "upcoming", session_id: null, finished_at: null })),
    readiness_start: Object.fromEntries(MIDTERM_CONCEPTS.map((c) => [c.id, c.skill])),
    ...over,
  };
}
