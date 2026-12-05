/**
 * The shape of `GET /api/graph-mode/{userId}/map`, mirroring what
 * `backend/services/graph_mode/map.py::get_map` assembles.
 *
 * The server is the one place these rules live. Every field here is COMPUTED
 * there — a stage, the links a concept needs and unlocks, whether it is ready,
 * the signals it wears — so the client stops deriving them and the two can no
 * longer drift.
 *
 * The TypeScript port under `lib/graphMode/` stays for now: it draws the
 * instant preview while this call is in flight (handoff §5). It is deleted
 * once the parity fixtures confirm the Python answers identically.
 */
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
  key: "mix_up" | "stuck" | "resting";
  name: string;
  /** One sentence a student reads, with a number in it. */
  says: string;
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
  signals: ServerSignal[];
};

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

export type ServerBridge = {
  strong_id: string;
  weak_id: string;
  gap: number;
  /** Why they are the same idea; null until stored bridges carry one. */
  why: string | null;
};

/** The thresholds the server decides by, sent so no client hard-codes them. */
export type MapConstants = {
  mastered: number;
  review_after_days: number;
  growing_week: number;
  stage_names: Record<ServerStage, string>;
  key_order: ServerStage[];
};

export type GraphMap = {
  nodes: MapNode[];
  edges: GraphEdge[];
  courses: unknown[];
  exams: ServerExam[];
  bridges: ServerBridge[];
  constants: MapConstants;
  stats: Record<string, number>;
};

/** `GET /api/graph-mode/{userId}/week` — the week replay's digest. */
export type WeekDigest = {
  concepts: {
    concept_id: string;
    change: number;
    answers: number;
    signal: ServerSignal["key"] | null;
  }[];
  days: { day: string; gain: number; loss: number }[];
  window_days: number;
};
