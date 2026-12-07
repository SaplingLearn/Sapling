// The session's own artifacts, built from what the session
// panel already reads: the plan and its cursor, each concept's measured
// skill, where each planned concept started (`/plan`'s `starting`), the map,
// and the course's materials. Pure: LoopLearn's state in, artifacts out.
import type { LoopPanelConcept, LoopPlanStarting } from "@/lib/api";
import { nameList } from "../../plan/PlanV2";
import type { Artifact, ConceptRow, PlanStage, SummaryStats } from "./model";

export type SessionArtifactsInput = {
  plan: readonly LoopPanelConcept[] | null;
  currentNodeId: string | null;
  /** The approved plan's cursor: concepts before it are passed. Absent: read
   *  off `currentNodeId` (everything before the concept being taught). */
  cursor?: number;
  /** The concepts with a graded answer this session. Given, a passed concept
   *  that is not among them is "skipped", never "done". */
  checked?: readonly string[];
  /** Each concept's measured skill (SessionPanel's `skills`). */
  skills: readonly { nodeId: string; name: string; score: number | null }[];
  /** Where each planned concept started; empty before the plan. */
  starting: readonly LoopPlanStarting[];
  ladder: boolean;
  /** The session has wrapped up: the summary joins the plan. */
  closed: boolean;
  hasMap: boolean;
  materials: readonly { id: string; file_name: string; category?: string | null; page_count?: number | null;
    summary?: string | null; concept_notes?: { name: string; description?: string | null }[] | null }[] | null;
  /** The wrap-up's close (POST /loop/close): its readouts (`stats`), the
   *  if-then plan (`close.if_then`) and its one-paragraph summary. Optional:
   *  without it the summary shows the rows and the fixed "Next time" line. */
  close?: { stats?: { graded_checks: number; right_first_time: number; hints_used: number } | null; close?: { if_then?: string; summary?: string } | null } | null;
};

/** The plan's rows: the concept being taught is now, the ones the plan has
 *  passed are done (skipped, when `checked` says no graded answer was given on
 *  it: the plan moves past a concept that has no question ready), the rest next. */
export function planRows(input: Pick<SessionArtifactsInput, "plan" | "currentNodeId" | "skills" | "closed" | "cursor" | "checked">): ConceptRow[] {
  const plan = input.plan ?? [];
  const at = input.currentNodeId ? plan.findIndex((c) => c.node_id === input.currentNodeId) : -1;
  const passedTo = input.cursor ?? Math.max(0, at);
  const score = new Map(input.skills.map((s) => [s.nodeId, s.score]));
  const past = (id: string): ConceptRow["state"] => (input.checked && !input.checked.includes(id) ? "skipped" : "done");
  return plan.map((c, i) => ({
    id: c.node_id,
    name: c.concept_name,
    score: score.get(c.node_id) ?? null,
    state: i === at && !input.closed ? "now" : input.closed || i < passedTo ? past(c.node_id) : "next",
    kind: c.kind ?? null,
    reason: c.reason ?? null,
  }));
}

/** The session's step, off what LoopLearn passes: wrapped up (`closed`), a
 *  concept being taught or an approved plan's cursor (Learn, or Wrap up once
 *  the cursor has passed every concept), else the plan is still proposed. */
export function planStage(rows: readonly ConceptRow[], input: Pick<SessionArtifactsInput, "closed" | "cursor">): PlanStage {
  if (input.closed) return "closed";
  if (rows.some((r) => r.state === "now")) return "learn";
  if (input.cursor === undefined) return "plan";
  return rows.every((r) => r.state === "done" || r.state === "skipped") ? "wrap" : "learn";
}

/** A goal session's goal: the concepts the plan carries as `reason: "goal"`. */
function goalOf(plan: SessionArtifactsInput["plan"]): string | null {
  const names = (plan ?? []).filter((c) => c.reason === "goal" && c.concept_name).map((c) => c.concept_name);
  return names.length > 0 ? nameList(names) : null;
}

/** The summary's parts the close carries; absent ones are left out. */
export function closeParts(close: SessionArtifactsInput["close"]): { stats?: SummaryStats; nextTime?: string; recap?: string } {
  const out: { stats?: SummaryStats; nextTime?: string; recap?: string } = {};
  const st = close?.stats;
  if (st) out.stats = { graded: st.graded_checks, firstTime: st.right_first_time, hints: st.hints_used };
  const ifThen = close?.close?.if_then?.trim();
  if (ifThen) out.nextTime = ifThen;
  const recap = close?.close?.summary?.trim();
  if (recap) out.recap = recap;
  return out;
}

export function sessionArtifacts(input: SessionArtifactsInput): Artifact[] {
  const out: Artifact[] = [];
  const rows = planRows(input);
  if (rows.length > 0) {
    out.push({ kind: "plan", id: "plan", title: "Today's plan", goal: goalOf(input.plan), rows, ladder: input.ladder,
      stage: planStage(rows, input), checkIn: input.starting.length > 0 });
  }
  if (input.closed && input.starting.length > 0 && rows.length > 0) {
    const start = new Map(input.starting.map((s) => [s.node_id, s.p_known]));
    const moved = rows.filter((r) => start.has(r.id)).map((r) => ({ ...r, start: start.get(r.id) ?? null }));
    if (moved.length > 0) out.push({ kind: "summary", id: "summary", title: "Session summary", rows: moved, ladder: input.ladder, ...closeParts(input.close) });
  }
  if (input.hasMap) out.push({ kind: "map", id: "map", title: "Concept map" });
  for (const m of input.materials ?? []) out.push({ kind: "material", id: `material:${m.id}`, title: m.file_name, category: m.category ?? null, pages: m.page_count ?? null,
    summary: m.summary ?? null, concepts: m.concept_notes ?? null });
  return out;
}
