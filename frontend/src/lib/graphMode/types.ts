/**
 * The shape of `GET /api/graph-mode/{userId}/map`, mirroring what
 * `backend/services/graph_mode/map.py::get_map` assembles.
 *
 * The server is the one place these rules live. Every field here is COMPUTED
 * there — a stage, the links a concept needs and unlocks, whether it is ready,
 * the signals it wears — so the client stops deriving them and the two can no
 * longer drift.
 *
 * What stays in the browser is layout and copy. `model.ts` and `stageOf`
 * remain for one reader only: the dashboard's concept card, which is drawn
 * from `/api/graph` and so has no server status to read.
 */
import type { Signal } from "@/components/study/studyModel";
import type { GraphEdge, GraphNode } from "@/lib/data";

/** A concept's stage, as `services/graph_mode/status.py` names them. */
export type ServerStage =
  | "mastered"
  | "progress"
  | "review"
  | "new"
  | "ready"
  | "fading"
  | "growing";

/** What a concept's recent history says that its mastery alone does not. */
export type ServerSignal = {
  /** One of Study's signals (`components/study/studyModel.ts`). */
  key: Signal;
  name: string;
  /** One sentence a student reads, with a number in it. */
  says: string;
  /** The short label beside the concept on the map ("12 tries, no streak"). */
  label?: string;
};

/** The computed fields the server adds to each concept node. */
export type ConceptExtras = {
  stage: ServerStage;
  stage_reason: string;
  /** Ids of the concepts it rests on. */
  needs: string[];
  /** Ids of the concepts that rest on it. */
  unlocks: string[];
  ready: boolean;
  /** Every concept further along, and how many of those are not mastered. */
  further: number;
  further_open: number;
  /** Whole days since it was studied; null when it never was. */
  ago: number | null;
  /** The map tools that have an answer for it. */
  tools: MapTool[];
  signals: ServerSignal[];
  /** Its forecast for the soonest exam that covers it; null when none does. */
  slip: { exam_id: string; then: number; at_risk: boolean } | null;
};

export type MapTool = "route" | "trace" | "what_if";

/** A graph node as the map returns it: the dashboard's node plus the above. */
export type MapNode = GraphNode & Partial<ConceptExtras>;

/** Where an exam's concept list came from. `"course"` means the course has no
 *  topic checklist linking concepts to this exam, so the lens covers the whole
 *  course and the UI should say so. */
export type Coverage = "topics" | "course";

export type ServerExam = {
  id: string;
  title: string;
  course_id: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  due: string;
  /** Whole days from today; 0 = today. */
  days: number;
  concept_ids: string[];
  coverage: Coverage;
};

/** The thresholds the server decides by, sent so no client hard-codes them. */
export type MapConstants = {
  mastered: number;
  review_after_days: number;
  growing_week: number;
  /** What a pretend-mastered concept counts as in what-if. */
  pretend: number;
  stage_names: Record<ServerStage, string>;
  key_order: ServerStage[];
};

/** What one exam's lens found (`services/graph_mode/lenses.py`). */
export type ExamLens = {
  id: string;
  /** Drawn as Fading while this exam is picked; what its hub badge counts. */
  at_risk: string[];
  /** Mastery on the exam's day if nothing is studied, per covered concept. */
  then: Record<string, number>;
  rows: { concept_id: string; now: number; then: number }[];
};

/** The three lenses' lists and counts, computed once on the server. */
export type MapLenses = {
  ready: { ids: string[]; count: number; by_course: Record<string, number> };
  exam: { count: number; exams: ExamLens[] };
  bridges: { count: number };
};

/** The same idea in two courses: `a` is the side to learn, `b` the side known. */
export type ServerBridge = { id: string; a: string; b: string; why: string | null; strength: number };

/** An open plan item: a concept the student chose with "Plan these" and has not studied since. */
export type PlanItem = { node_id: string; source: "what_if" | "ready" | "route" | null; added_at: string | null };

export type GraphMap = {
  nodes: MapNode[];
  edges: GraphEdge[];
  courses: unknown[];
  exams: ServerExam[];
  lenses: MapLenses;
  bridges?: ServerBridge[];
  plan?: PlanItem[];
  constants: MapConstants;
  stats: Record<string, number>;
};
