/**
 * The shared vocabulary of the quiz redesign (#537) — §2 of
 * `docs/superpowers/specs/2026-08-22-quiz-frontend-contract.md`.
 *
 * Wire shapes here mirror what `backend/routes/quiz.py` actually returns; they
 * are NOT aspirational. Anything the backend does not send (feedback mode, the
 * session/scope model, the phase machine) is marked as a client concept.
 */

import type { StudentConfidence } from "@/lib/api";
import type { GamificationMe } from "@/lib/types";
import type { QuizError } from "./errors";
import type { SkillBand } from "@/lib/levels";

/** `GET /api/quiz/config` — the ONLY source of option lists (never enumerate
 *  counts or difficulties in code; `services/quiz_config.py::quiz_config_payload`). */
export interface QuizConfig {
  num_questions: { min: number; max: number; options: number[] };
  difficulties: string[];
  question_types: string[];
}

/** Client concept (R-2): the backend records every answer as it happens; this
 *  only decides when the verdict is shown. There is no `/config` list for it. */
export type FeedbackMode = "as-you-go" | "at-end";

/**
 * W7.8: Practice (learning evidence path) vs Exam Twin (score-only, tool-light).
 * Wire twin of `learning/quiz_session_mode.py`. Default Practice keeps
 * pre-W7.8 behaviour.
 */
export type QuizSessionMode = "practice" | "exam_twin";

/** Persisted under `sapling_quiz_prefs`. `null` means "no stored preference —
 *  fall back to the config-derived default". */
export interface QuizPrefs {
  questionFormat?: string;
  count: number | null;
  difficulty: string | null;
  feedback: FeedbackMode;
  /** W7.8: omitted → Practice. */
  sessionMode?: QuizSessionMode;
}

/** An answer option as the keyless projection sends it (`include_answer_key: false`
 *  strips `correct`; quiz.py::_strip_answer_key). */
export interface WireOption {
  label: string;
  text: string;
}

export type QuestionType = "multiple_choice" | "short_answer" | "numeric" | "symbolic";

/** Answered by typing, graded on the server. Mirrors backend
 *  `services/quiz_grading.py::WRITTEN_TYPES`; anything else (including a type
 *  this client does not know) is answered by choosing an option, exactly as
 *  the backend treats it. The ONE place this decision is made client-side. */
export const WRITTEN_TYPES: ReadonlySet<string> = new Set(["short_answer", "numeric", "symbolic"]);

export function isWrittenType(type: string | null | undefined): boolean {
  return typeof type === "string" && WRITTEN_TYPES.has(type);
}

/**
 * W7.2 interactive kit (phased): Sort (7.1), Sequence (7.2), Label (7.4),
 * Build (~7.x construct), Compare. Optional on a `short_answer` wire question —
 * generation does not emit them yet. The UI serialises placements into
 * `answerText` via `lib/quiz/sortInteraction` / `sequenceInteraction` /
 * `labelInteraction` / `buildInteraction` / `compareInteraction`.
 */
export interface SortInteractionItem {
  id: string;
  label: string;
}

export interface SortInteraction {
  kind: "sort";
  buckets: string[];
  items: SortInteractionItem[];
}

/** One card in a Sequence (design kit 7.2) ordered list. */
export interface SequenceInteractionStep {
  id: string;
  label: string;
}

export interface SequenceInteraction {
  kind: "sequence";
  steps: SequenceInteractionStep[];
}

/** One numbered region on the diagram stub (design kit spot). */
export interface LabelInteractionSpot {
  id: string;
  /** Caption on the pin (often "1"… or a short name). */
  label: string;
}

/** One tray card the student assigns to a spot. */
export interface LabelInteractionItem {
  id: string;
  label: string;
}

export interface LabelInteraction {
  kind: "label";
  spots: LabelInteractionSpot[];
  labels: LabelInteractionItem[];
}

/** One target slot in a Build (W7.2d / design kit ~7.x construct). */
export interface BuildInteractionSlot {
  id: string;
  label: string;
}

/** One tray part the student assigns to a slot. */
export interface BuildInteractionPart {
  id: string;
  label: string;
}

/**
 * W7.2 Build — assemble parts into slots (`parts.length >= slots.length`).
 * Prefer `kind: "build"` over design "construct" naming.
 */
export interface BuildInteraction {
  kind: "build";
  slots: BuildInteractionSlot[];
  parts: BuildInteractionPart[];
}

/** One fixed panel in a Compare (left / right). */
export interface CompareInteractionSide {
  id: string;
  label: string;
}

/** One relation chip the student may pick (e.g. only left / both). */
export interface CompareInteractionOption {
  id: string;
  label: string;
}

/**
 * W7.2 Compare — two sides + ≥2 relation options; answer is one option id.
 */
export interface CompareInteraction {
  kind: "compare";
  left: CompareInteractionSide;
  right: CompareInteractionSide;
  options: CompareInteractionOption[];
}

/**
 * W7.2 Dialogue (design kit 7.17) — scripted partner turns + student replies.
 * Opening and follow-up are fixed copy; the student sends ≥ `minReplies`
 * messages (default 2). Answer encodes as joined reply text.
 */
export interface DialogueInteraction {
  kind: "dialogue";
  /** Partner label shown above their bubbles (e.g. "Confused Classmate"). */
  role: string;
  /** Partner's opening line. */
  open: string;
  /** Partner's follow-up after the student's first reply. */
  follow: string;
  /** Composer placeholder. */
  placeholder?: string;
  /** Replies required before Check unlocks (default 2). */
  minReplies?: number;
  /** Cap on student messages (default 4). */
  maxReplies?: number;
}

/**
 * W7.2 Explain (design kit 7.16) — multi-line explanation on short_answer.
 * Optional rubric lines are display-only until richer grading lands; mic is
 * refused (W6). Answer is the typed prose as `answerText`.
 */
export interface ExplainInteraction {
  kind: "explain";
  placeholder?: string;
  /** Criteria shown under the field (informational; not scored client-side). */
  rubric?: string[];
}

/** One clickable passage / value in a Highlight (design kit 7.10). */
export interface HighlightInteractionPassage {
  id: string;
  label: string;
}

/**
 * W7.2 Highlight (7.10) — toggle one or more passages; answer is selected ids.
 */
export interface HighlightInteraction {
  kind: "highlight";
  passages: HighlightInteractionPassage[];
  /** Optional instruction above the list. */
  note?: string;
  /** Selections required before Check (default 1). */
  minSelected?: number;
}

/**
 * W7.2 Calculate (7.13) — numeric value + unit (+ optional working steps).
 * Encode: `value|unit` or `value|unit|steps`. Grading uses value|unit only.
 */
export interface CalculateInteraction {
  kind: "calculate";
  /** Unit field placeholder (default "Units"). */
  unitLabel?: string;
  /** Value field placeholder. */
  placeholder?: string;
  /** Working-steps placeholder. */
  stepsPlaceholder?: string;
}

/** One marker the student places on a Position scale (7.12). */
export interface PositionInteractionMarker {
  id: string;
  label: string;
}

/** One stop on the Position continuum. */
export interface PositionInteractionStop {
  id: string;
  label: string;
}

/**
 * W7.2 Position (7.12) — place every marker on a stop.
 * Encode: `marker=stop;…` (Build-shaped).
 */
export interface PositionInteraction {
  kind: "position";
  markers: PositionInteractionMarker[];
  stops: PositionInteractionStop[];
  /** Optional axis caption (e.g. "pH scale"). */
  axisLabel?: string;
}

/** One card in a Rank & Judge list (7.15). */
export interface RankInteractionItem {
  id: string;
  label: string;
}

/**
 * W7.2 Rank (7.15) — order items best→worst plus a short why.
 * Encode: `id;id;…` + record-separator + why prose.
 */
export interface RankInteraction {
  kind: "rank";
  items: RankInteractionItem[];
  hint?: string;
  whyPlaceholder?: string;
}

/** One node in a Connect match (design kit 7.3). */
export interface ConnectInteractionNode {
  id: string;
  label: string;
}

/**
 * W7.2 Connect — `mode: "match"` (7.3, default) left↔right pairs, or
 * `mode: "map"` undirected edges among `nodes` (concept-map).
 * Match encode: `left=right;…`. Map encode: sorted undirected `a=b;…`.
 */
export interface ConnectInteraction {
  kind: "connect";
  /** Default `"match"` when omitted. */
  mode?: "match" | "map";
  left: ConnectInteractionNode[];
  right: ConnectInteractionNode[];
  /** Concept-map chips; required when `mode === "map"` (≥3). */
  nodes?: ConnectInteractionNode[];
  note?: string;
}

export type QuestionInteraction =
  | SortInteraction
  | SequenceInteraction
  | LabelInteraction
  | BuildInteraction
  | CompareInteraction
  | DialogueInteraction
  | ExplainInteraction
  | HighlightInteraction
  | CalculateInteraction
  | PositionInteraction
  | RankInteraction
  | ConnectInteraction;

export interface WireQuestion {
  material_context?: "course_material" | "catalog" | "general";
  type?: QuestionType;
  id: number;
  question: string;
  options: WireOption[];
  concept_tested?: string;
  difficulty: string;
  /** Only on a quiz over several concepts (`concept_node_ids`): the one this
   *  question tests, and the one its answer moves. `concept_tested` is then
   *  that concept's name. */
  concept_node_id?: string;
  /** W7.2 kit stub — ignored unless `kind` is recognised client-side. */
  interaction?: QuestionInteraction;
}

/**
 * G5: how a "practise the ones you missed" generate was actually assembled.
 *
 * Present only when the request named a `source_attempt_id`, and then always —
 * so the three outcomes stay distinguishable: re-served everything
 * (`regenerated_count === 0`), re-served some, re-served nothing and fell back
 * to generation (`reserved_count === 0`). The results screen labels each
 * honestly instead of promising "the ones you missed" for a quiz that wrote
 * new questions.
 */
export interface GenerateSource {
  attempt_id: string;
  reserved_count: number;
  regenerated_count: number;
}

/**
 * W7.6: generate preferred a weak prerequisite (fringe readiness). Present
 * only with a real prereq edge; empty/upload-flat
 * graphs omit it. `redirected` means the attempt was written under the
 * prereq, not the requested dependent.
 */
export interface QuizPrereqBanner {
  prereq_id: string;
  prereq_name: string;
  dependent_id: string;
  dependent_name: string;
  course_id: string | null;
  redirected: boolean;
}

export interface GenerateResult {
  quiz_id: string;
  questions: WireQuestion[];
  requested_difficulty: string;
  resolved_difficulty: string;
  requested_count: number;
  delivered_count: number;
  /** W7.8: Practice | Exam Twin — echoed from the stored attempt. */
  session_mode?: QuizSessionMode;
  /** W7.6: posed concept when generate redirected to a weak prerequisite. */
  concept_node_id?: string;
  /** W7.6: session banner when a weak prerequisite steered the pose. */
  prereq?: QuizPrereqBanner;
  source?: GenerateSource;
}

export interface AnswerResult {
  answer_text?: string;
  correct_answer?: string | null;
  question_index: number;
  question_id: number;
  is_correct: boolean;
  /** -1 for a malformed item with no correct option (quiz.py:1637-1647). */
  correct_index: number;
  explanation: string;
  next_question: WireQuestion | null;
  /** false = idempotent replay or a lost race; the answer still stands. */
  recorded: boolean;
}

/** What the `quiz_completed` award paid. Free to send — the server already
 *  holds all three — and none of them is reconstructable client-side.
 *
 *  All three are `null` TOGETHER when the XP write failed and the server
 *  swallowed it (XP must never fail the submit that earned it). That is the
 *  signal to omit the XP line, not to render a zero: `xp_awarded: 0` is a
 *  real, different answer, reachable three ways — a disabled rule, a
 *  zero-amount rule, and an idempotent replay — and `duplicate` is what tells
 *  the replay apart from a misconfigured rule. */
export interface SubmitAward {
  /** The amount written to the `xp_events` ledger by this submit. */
  xp_awarded: number | null;
  /** Whether this award crossed a level boundary. Without it, a migrated
   *  client cannot detect a level-up except by re-adding the `/me` round trip
   *  this whole block exists to remove. */
  leveled_up: boolean | null;
  /** True when the ledger already had this award (a retried submit). */
  duplicate: boolean | null;
}

/** G8: the XP line, inline in the submit reply — what the award paid plus the
 *  same `GET /api/gamification/me` snapshot, taken right after it (both built
 *  by `backend/services/gamification_service.py`, so they cannot disagree).
 *
 *  The two halves fail independently, and neither ever invents a number. If
 *  the SNAPSHOT read fails the block carries the award half ALONE — the card
 *  fields are absent, not zeroed. Narrow on a card field before reading one:
 *
 *      if (g && g.total_xp !== undefined) { ...render the card... }
 *
 *  The award half survives that failure on purpose: it cost no query, and the
 *  `/me` fallback that would otherwise supply it is aimed at the same database
 *  that just failed.
 *
 *  READ THIS BEFORE MIGRATING OFF `useGamificationDelta` (R-9a).
 *  `xp_awarded` is the `quiz_completed` ledger amount — NOT the student's
 *  total XP change across the submit. A badge earned by the same quiz pays
 *  its own `xp_reward`, which lands in `total_xp` here but not in
 *  `xp_awarded`. Today's line renders `after - before` from two `/me` reads
 *  and therefore INCLUDES that badge XP; a client that drops the pre-session
 *  read and renders `xp_awarded` will show the smaller number on those
 *  submits. Deliberate — the ledger amount is the one value the server can
 *  name without guessing. If the badge delta must survive the migration, the
 *  server needs an `xp_before` field; that call has not been made. */
export type SubmitGamification =
  | (SubmitAward & GamificationMe)
  | (SubmitAward & { [K in keyof GamificationMe]?: undefined });

/** One concept's share of a quiz over several: scored on its own questions,
 *  and moved by them alone. */
export interface ConceptResult {
  concept_node_id: string;
  concept_name: string;
  score: number;
  total: number;
  mastery_before: number;
  mastery_after: number;
  /** False when this concept's course could not be written (the score still
   *  stands, and `mastery_after` is then `mastery_before`). */
  mastery_written?: boolean;
}

/** Learning-loop spec §13 A143: why the learner model
 *  proposes a concept — an FSRS review is due, the student holds an open
 *  misconception on it, or everything it builds on is proficient. */
export type PlanReason = "due" | "misconception" | "ready";

/** The skill bands of the learner model (`learning/bkt.py::band`); the one
 *  ladder's words for them are `lib/levels.ts`. */
export type { SkillBand };

/** One concept of `GET /api/quiz/plan`, in the learner model's order. */
export interface PlannedConcept {
  node_id: string;
  concept_name: string;
  course_id: string | null;
  reason: PlanReason;
  /** Decayed BKT p_known, 0–1: the skill meter. */
  p_known: number;
  band: SkillBand;
  due_at: string | null;
  open_misconceptions: number;
}

export interface QuizPlan {
  concepts: PlannedConcept[];
}

/** Learning-loop spec §13 A147: what the quiz did to the learner model, in
 *  the submit reply. */
export interface QuizLearning {
  /** Each skill meter that moved (the quizzed concept first, then the
   *  prerequisites and dependents its evidence reached). */
  changes: {
    concept_id: string;
    concept_name: string;
    before: number;
    after: number;
    band_before: SkillBand;
    band_after: SkillBand;
  }[];
  review: {
    /** Concepts of the course due for review now. */
    due_count: number;
    /** When the quizzed concept is next due, or null when it has no schedule. */
    next_due_at: string | null;
  };
  /** The server's next step: review what is due, practise in Learn, or none. */
  next_step: "review" | "learn" | "none";
  /** The weakest concept the student is ready to learn, when there is one. */
  learn: { concept_id: string; concept_name: string; course_id: string | null } | null;
}

/** #866 K40: each is true of at least one question of the submit; `write_failed`
 *  is the evidence claim or the graph write failing (#760), and comes alone. */
export type MasteryUnmovedReason =
  | "not_verified"
  | "already_counted"
  | "helped"
  | "write_failed"
  | "exam_twin";

export interface SubmitResult {
  score: number;
  total: number;
  mastery_before: number;
  mastery_after: number;
  /** Only for a quiz over several concepts, in request order (the four
   *  numbers above then describe the FIRST one). A concept the quiz ended up
   *  with no question on is absent: it did not move. */
  concept_results?: ConceptResult[];
  /** PKG-14b: `mastery_after − mastery_before` of the evidence the submit applied. */
  p_delta?: number;
  /** Spec §13 A147: what the quiz did to the learner model. */
  learning?: QuizLearning;
  /** #866 K40: why no question of this submit could move the mastery
   *  (backend services/quiz/unmoved.py). Present only then: absent, a
   *  question could have moved it, whatever the shown percent did. */
  mastery_unmoved?: MasteryUnmovedReason[];
  results: {
    question_id: string;
    selected: string;
    correct: boolean;
    correct_answer: string;
    explanation: string;
  }[];
  /** Optional while `useGamificationDelta` still reads `/me` around the
   *  submit (R-9); the client migration to this field is a later pass. The
   *  `?` also covers the deploy window against a backend older than G8.
   *
   *  Not `| null`: the server always sends the block. A failed snapshot read
   *  ships the award half ALONE rather than nulling the whole thing, so
   *  `null` is a state it can no longer produce — narrow on a card field
   *  (see `SubmitGamification`), not on the block itself. */
  gamification?: SubmitGamification;
}

export type AttemptStatus = "completed" | "abandoned" | "in_progress";

export interface AttemptSummary {
  quiz_id: string;
  status: AttemptStatus;
  /** The first concept of a quiz over several. */
  concept_node_id: string;
  concept_name: string;
  /** Only for a quiz over several concepts: every one, in request order, and
   *  their names (`null` for one since deleted). */
  concept_node_ids?: string[];
  concept_names?: (string | null)[];
  course_id: string | null;
  score: number | null;
  total: number | null;
  difficulty: string;
  mastery_before: number | null;
  mastery_after: number | null;
  /** `mastery_after − mastery_before` (PKG-14b renamed it from the legacy delta key). */
  p_delta: number | null;
  created_at: string;
  completed_at: string | null;
}

export interface AttemptsPage {
  total: number;
  limit: number;
  offset: number;
  attempts: AttemptSummary[];
}

export interface AttemptDetail {
  quiz_id: string;
  status: AttemptStatus;
  resumable: boolean;
  difficulty: string;
  concept_node_id: string;
  /** Only for a quiz over several concepts: every one, in request order. */
  concept_node_ids?: string[];
  /** Always keyless; `[]` once the attempt is no longer resumable. */
  questions: WireQuestion[];
  responses: {
    question_index: number;
    selected_index: number | null;
    answer_text?: string | null;
    is_correct: boolean;
    /** Learning-loop spec §13 A132: the confidence stated with this answer, as
     *  the label the answer body took; null when none was (a skip, an idk). */
    confidence?: StudentConfidence | null;
    answered_at: string;
  }[];
  score: number | null;
  total: number | null;
  created_at: string;
}

/**
 * `POST /api/quiz/attempts/{id}/abandon` (G4). Idempotent: a second call
 * answers with the stamp already on the row rather than re-writing it.
 *
 * `status` is DERIVED server-side from the timestamps, exactly as the read
 * paths derive it, and `abandoned_at` is nullable for the same reason: the
 * route reports the state it actually observed. It never substitutes its own
 * clock for a write it did not make, so a claim it lost to a concurrent
 * writer that then left the row open reads back `in_progress` / `null`
 * instead of a fabricated success. Read `status`, not the timestamp.
 */
export interface AbandonResult {
  quiz_id: string;
  status: AttemptStatus;
  abandoned_at: string | null;
}

export type SourceKind = "tree" | "dashboard" | "notes" | "nav" | "link" | "quiz";

export interface QuizSource {
  kind: SourceKind;
  returnTo?: string;
  conceptId?: string;
  noteId?: string;
}

export type QuizIntent = "practice" | "review";

/** `course` and `due` run as a queue of single-concept attempts (R-4): one
 *  `/generate` per `concept_node_id`. `concepts` is the other thing — ONE
 *  attempt over 2 to 6 concepts (`concept_node_ids`, Graph Mode's Circle to
 *  quiz), each question tagged with the concept it tests. `missed` carries
 *  `conceptIds` when the quiz it practises was one of those. */
export type QuizScope =
  | { kind: "concept"; conceptId: string }
  | { kind: "concepts"; conceptIds: string[] }
  | { kind: "course"; courseId: string; queue: string[] }
  | { kind: "due"; queue: string[] }
  | { kind: "missed"; conceptId: string; missedCount: number; conceptIds?: string[] };

export interface QuizItem {
  answerText?: string;
  index: number;
  question: WireQuestion;
  selectedIndex: number | null;
  verdict: { isCorrect: boolean; correctIndex: number; explanation: string; correctAnswer?: string | null } | null;
  flagged: boolean;
  /**
   * Learning-loop spec §13 A132: the student's optional stated confidence
   * ("Guessing" / "Fairly sure" / "Sure", A127). Null (or absent, in a record
   * saved before A132) = none chosen, which `/answer` sends as nothing at all.
   * Persisted with the session; on resume an answered question's comes from
   * its recorded response.
   */
  confidence?: StudentConfidence | null;
}

export type Phase =
  | "home"
  | "configuring"
  | "generating"
  | "active"
  | "answered"
  | "confirm-leave"
  | "submitting"
  | "results"
  | "paused"
  | "error";

export interface QuizSession {
  intent: QuizIntent;
  scope: QuizScope;
  source: QuizSource;
  config: {
    count: number;
    difficulty: string;
    feedback: FeedbackMode;
    questionFormat?: string;
    /** W7.8: Practice when omitted (pre-W7.8 sessions / fixtures). */
    sessionMode?: QuizSessionMode;
  };
  /** The concept being quizzed; the first one of a `concepts` scope. */
  conceptId: string;
  courseId: string | null;
  attemptId: string | null;
  items: QuizItem[];
  /** Index of the current item. */
  cursor: number;
  /** Position in `scope.queue` (0 for concept/missed scopes). */
  queueIndex: number;
  phase: Phase;
  error: QuizError | null;
  result: SubmitResult | null;
  xp: { before: number; after: number; streak: number } | null;
  /** `delivered_count < requested_count` on the generate that produced `items`. */
  deliveredShort: boolean;
  /** G5: the completed attempt whose misses this session is practising, set by
   *  `PRACTISE_MISSED` and sent on the next generate. `null` for every other
   *  way into a quiz. */
  sourceAttemptId: string | null;
  /** G5: what that generate re-served versus regenerated. `null` unless the
   *  request named a source attempt — which is exactly when the results
   *  eyebrow may claim "the ones you missed, again". */
  reserved: { reservedCount: number; regeneratedCount: number } | null;
  /** W7.6: weak-prerequisite banner from generate; null when none / flags off. */
  prereq: QuizPrereqBanner | null;
}
