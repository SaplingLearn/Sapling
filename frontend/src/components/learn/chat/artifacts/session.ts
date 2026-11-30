// The session's own artifacts (`tutor_chat`), built from what the session
// panel already reads: the plan and its cursor, each concept's measured
// skill, where each planned concept started (`/plan`'s `starting`), the map,
// and the course's materials. Pure: LoopLearn's state in, artifacts out.
import type { LoopPanelConcept, LoopPlanStarting } from "@/lib/api";
import type { Artifact, ConceptRow } from "./model";

export type SessionArtifactsInput = {
  plan: readonly LoopPanelConcept[] | null;
  currentNodeId: string | null;
  /** Each concept's measured skill (SessionPanel's `skills`). */
  skills: readonly { nodeId: string; name: string; score: number | null }[];
  /** Where each planned concept started; empty before the plan. */
  starting: readonly LoopPlanStarting[];
  ladder: boolean;
  /** The session has wrapped up: the summary joins the plan. */
  closed: boolean;
  hasMap: boolean;
  materials: readonly { id: string; file_name: string; category?: string | null }[] | null;
};

/** The plan's rows: before the concept being taught are done, it is now, the rest next. */
export function planRows(input: Pick<SessionArtifactsInput, "plan" | "currentNodeId" | "skills" | "closed">): ConceptRow[] {
  const plan = input.plan ?? [];
  const at = input.currentNodeId ? plan.findIndex((c) => c.node_id === input.currentNodeId) : -1;
  const score = new Map(input.skills.map((s) => [s.nodeId, s.score]));
  return plan.map((c, i) => ({
    id: c.node_id,
    name: c.concept_name,
    score: score.get(c.node_id) ?? null,
    state: input.closed || (at >= 0 && i < at) ? "done" : i === at ? "now" : "next",
  }));
}

export function sessionArtifacts(input: SessionArtifactsInput): Artifact[] {
  const out: Artifact[] = [];
  const rows = planRows(input);
  if (rows.length > 0) out.push({ kind: "plan", id: "plan", title: "Today's plan", goal: null, rows, ladder: input.ladder });
  if (input.closed && input.starting.length > 0 && rows.length > 0) {
    const start = new Map(input.starting.map((s) => [s.node_id, s.p_known]));
    const moved = rows.filter((r) => start.has(r.id)).map((r) => ({ ...r, start: start.get(r.id) ?? null }));
    if (moved.length > 0) out.push({ kind: "summary", id: "summary", title: "Session summary", rows: moved, ladder: input.ladder });
  }
  if (input.hasMap) out.push({ kind: "map", id: "map", title: "Concept map" });
  for (const m of input.materials ?? []) out.push({ kind: "material", id: `material:${m.id}`, title: m.file_name, category: m.category ?? null });
  return out;
}
