// Today's plan as board 2 draws it (docs/design/tutor-plans/hf-2-today.dc.html):
// session 3 of a four-session Midterm 1 plan, on the plan contract
// (lib/plans/types.ts).
import type { Plan, PlanSession } from "@/lib/plans/types";
import type { Artifact, ConceptRow } from "../model";
import type { PlanContext } from "../PlanView";

export const TODAY_ROWS: ConceptRow[] = [
  { id: "bigo", name: "Big-O notation", score: 0.86, state: "done", kind: "review" },
  { id: "rec", name: "Recursion", score: 0.52, state: "now", kind: "started" },
  { id: "stack", name: "The call stack", score: null, state: "next", kind: "new" },
  { id: "ll", name: "Linked lists", score: 0.24, state: "next", kind: "started" },
];

export const todayPlan = (over: Partial<Extract<Artifact, { kind: "plan" }>> = {}): Extract<Artifact, { kind: "plan" }> => ({
  kind: "plan", id: "plan", title: "Today's plan", goal: null, rows: TODAY_ROWS, ladder: true, stage: "learn", checkIn: true, ...over,
});

const session = (index: number, state: PlanSession["state"], concept_ids: string[]): PlanSession => ({
  index, kind: "learn", state, date: null, concept_ids, check_in: index === 1, session_id: state === "upcoming" ? null : `s${index}`,
  finished_at: state === "done" ? "2026-12-01T10:00:00Z" : null,
});

export const MIDTERM: Plan = {
  id: "p1", course_id: "cs112",
  target: { kind: "exam", ref_id: "mid1", title: "Midterm 1", date: "2026-12-10", concept_ids: ["bigo", "arrays", "rec", "stack", "ll", "trees"] },
  status: "active",
  concept_ids: ["bigo", "arrays", "rec", "stack", "ll", "trees"],
  prerequisite_ids: [],
  note: "",
  sessions: [
    session(1, "done", ["bigo", "arrays"]),
    session(2, "done", ["arrays"]),
    session(3, "next", ["rec", "stack", "ll"]),
    session(4, "upcoming", ["trees"]),
  ],
  readiness_start: {},
  readiness_end: null,
  created_at: "2026-11-28T10:00:00Z",
  ended_at: null,
};

export const MIDTERM_CONTEXT: PlanContext = {
  plan: MIDTERM,
  session: MIDTERM.sessions[2],
  concepts: new Map([
    ["bigo", { name: "Big-O", score: 0.86 }],
    ["arrays", { name: "Arrays", score: 0.9 }],
    ["rec", { name: "Recursion", score: 0.52 }],
    ["stack", { name: "Call stack", score: null }],
    ["ll", { name: "Linked lists", score: 0.24 }],
    ["trees", { name: "Trees", score: null }],
  ]),
};
