/**
 * Quiz v2's wire vocabulary — the twin of `backend/services/quiz_v2/`
 * (`docs/design/quiz-v2.md` §3, §4, §7).
 *
 * These mirror what the backend ACTUALLY sends, not what would be convenient
 * here. Where a field is the client's own idea it says so.
 *
 * Two shapes are deliberately absent, and their absence is the point:
 *
 * - **There is no `key` on an item.** The answer is not in the payload the
 *   render reads; the backend's `ITEM_PUBLIC_COLS` does not even select the
 *   column (invariant 6). A key arrives exactly once, on the answer response,
 *   after the student has answered.
 * - **There is no `correct` on a `QuizV2Item`.** Nothing in the browser knows
 *   whether an answer is right until the server says so, so nothing in the
 *   browser can be read to find out.
 */

/** The 26 type keys (§4). Served by `GET /config`, never enumerated by hand
 *  in a component — a type added to the catalog must not need a frontend
 *  edit to appear in the picker. */
export type QuizV2TypeKey = string;

/** §3.1. `generating` → `ready` → `in_progress` → `retry` → `completed`,
 *  or `abandoned` / `failed`. */
export type QuizV2SessionStatus =
  | "generating"
  | "ready"
  | "in_progress"
  | "retry"
  | "completed"
  | "abandoned"
  | "failed";

/** §5.1. `ungraded` is §5.4's "we couldn't check this one". */
export type QuizV2Outcome =
  | "correct"
  | "partial"
  | "wrong"
  | "ungraded"
  | "skipped";

/** §9.2. Required before Check in the main round; absent in retry. */
export type QuizV2Wager = "unsure" | "fairly" | "certain";

/** §6.2 step 4: what the source chip says, and what it is allowed to claim. */
export type QuizV2SourceKind = "material" | "catalog" | "general";

/** §6.2 step 4. A `general` source carries no document at all — not an empty
 *  string, which renders as a chip with nothing in it and reads to a student
 *  as a citation that failed to load. */
export interface QuizV2Source {
  kind: QuizV2SourceKind;
  doc_id?: string;
  doc_title?: string;
  /** Page, slide or section — the human-readable half of the chip. */
  locator?: string;
  chunk_ids?: string[];
}

/** §4.0: two or three consecutive items that share one scenario. The stem is
 *  shown above EVERY member, so a student never has to remember it. */
export interface QuizV2Group {
  id: string;
  stem: string;
  /** 1-based, for "2 of 3". */
  position: number;
  of: number;
  /** Drawn on the member that needs it, not on all of them. */
  chart?: unknown;
}

/**
 * One question, as the student receives it (§3.2, §4).
 *
 * `payload` is the per-type shape; each type module in
 * `components/quizV2/types/` narrows it. It is `unknown` here on purpose:
 * a shared interface that guessed at 26 different shapes would be wrong for
 * 25 of them.
 */
export interface QuizV2Item {
  id: string;
  session_id: string;
  position: number;
  type: QuizV2TypeKey;
  variant?: string | null;
  concept_node_id?: string | null;
  difficulty: "easy" | "medium" | "hard";
  payload: Record<string, unknown>;
  source_json?: QuizV2Source;
  question_hash?: string;
  /** §4's per-type budget. Dormant: nothing displays it (build manual §1b). */
  recommended_ms: number;
  is_prereq_warmup?: boolean;
  group_id?: string | null;
  group_position?: number | null;
  /** §9.2: re-served at the end after a skip. */
  is_returning?: boolean;
  /** Plaintext enums and numbers only (§3.2). Never student or model text. */
  generation_meta?: Record<string, unknown>;
  /** Present once the student has answered it; `[]` before. */
  responses?: QuizV2Response[];
  /** Revealed by `GET /history/{id}` only — the session is over by then. */
  key?: Record<string, unknown>;
}

/** §3.3. One graded attempt. */
export interface QuizV2Response {
  id: string;
  item_id: string;
  round: "main" | "retry";
  attempt: number;
  outcome: QuizV2Outcome;
  credit: number;
  wager?: QuizV2Wager | null;
  hints_used: number;
  time_ms: number;
  grader: "deterministic" | "ai" | "self";
  feedback?: QuizV2Feedback;
  xp_delta?: number;
  answered_at?: string;
}

/** One mark inside an item — a blank, a step, a role, a cell (§5.1). */
export interface QuizV2PartMark {
  label: string;
  /** Tri-state: `null` is "the grader has not decided", which is not "no". */
  correct: boolean | null;
  credit: number;
  expected?: string | null;
  note?: string | null;
}

export interface QuizV2Feedback {
  verdict: QuizV2Outcome;
  explanation: string;
  parts: QuizV2PartMark[];
  misconception?: string | null;
  /** §5.4: why we could not check it. Drives the self-assess card. */
  unchecked_reason?: string | null;
}

/** §7: what one concept's meter did. `before`/`after` are the SHOWN mastery,
 *  the same number the graph displays (§9.4). */
export interface QuizV2MasteryChange {
  concept_id: string;
  name: string;
  before: number;
  after: number;
}

/**
 * §8.2. `moved: false` with a reason is a RULE, not a failure — "this didn't
 * count, and here's why" is the difference, and the summary must say it
 * rather than showing an unexplained flat bar.
 */
export interface QuizV2Mastery {
  moved: boolean;
  unmoved_reason?: string | null;
  concepts: QuizV2MasteryChange[];
}

/** §9.4. `enabled: false` means the `mastery_xp` flag is off, and the chip is
 *  hidden entirely — not shown as zero. */
export interface QuizV2Xp {
  delta: number;
  total: number;
  enabled: boolean;
}

/** `POST /items/{id}/answer` (§7). */
export interface QuizV2AnswerResult {
  outcome: QuizV2Outcome;
  credit: number;
  feedback: QuizV2Feedback;
  /** The reveal. The ONLY place a key reaches the browser during a session. */
  key: Record<string, unknown>;
  mastery: QuizV2Mastery;
  xp: QuizV2Xp;
  /** §9.2: Try again is offered once, after a wrong main-round answer. */
  can_try_again: boolean;
  /** The session's `version` after this answer. */
  version?: number;
}

/** §3.1. */
export interface QuizV2Session {
  id: string;
  course_id?: string | null;
  entry: string;
  status: QuizV2SessionStatus;
  length: "quick" | "standard" | "deep";
  preset: string;
  types: QuizV2TypeKey[];
  stopwatch_on: boolean;
  elapsed_ms: number;
  /** Σ of the served items' recommended times (§3.1). */
  budget_ms: number;
  xp_delta?: number;
  /** How many answers and skips the session has taken. Sent back with each
   *  write so the server can refuse a tab it has left behind (§3.6). */
  version?: number;
  /** The answer being written when the page was last open (§9.2), for the
   *  question it names. */
  draft?: QuizV2Draft | null;
  /** Counts and enums only: served, wanted, drop reasons, gate verdicts. */
  generation_json?: Record<string, unknown>;
  /** The plan behind the quiz, written when the session is created and
   *  before any question is (handoff §10.3). `slots` is what Session start
   *  counts — the type mix and the number of questions — while the
   *  questions themselves are still being written. `notes` is §16.4's
   *  substitution lines ("Label isn't available for these concepts, so we
   *  used Sequence instead"). */
  plan?: { notes?: string[]; slots?: QuizV2PlanSlot[]; concepts?: string[] };
  created_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
  abandoned_at?: string | null;
}

/** One planned question: what it will be, before it is written. */
export interface QuizV2PlanSlot {
  position: number;
  type: QuizV2TypeKey;
  concept_node_id?: string;
  difficulty?: string;
}

/** `POST /sessions` (handoff §10.3): the session exists; its questions are
 *  being written and are followed on `GET /sessions/{id}/events`. */
export interface QuizV2Created {
  session_id: string;
  wanted: number;
}

/** `GET /sessions/{id}` (§7, §9.6). */
export interface QuizV2SessionView {
  session: QuizV2Session;
  items: QuizV2Item[];
  /** The student's own quiz settings (handoff §6.5). Absent on an older
   *  server, which is the default: hints before skip. */
  prefs?: { skip_anytime?: boolean };
  /** Where a resume lands: the first unanswered position, or `null` when
   *  every item is answered. */
  resume_position: number | null;
  /** The concepts this session asks about, in the order it asks about them,
   *  with the mastery the graph shows today. Rides beside the items rather
   *  than inside them: §3.2 keeps names out of an item row, and the preview
   *  still has to call a concept something a student recognises. Absent on
   *  an older server, so every reader treats it as optional. */
  concepts?: QuizV2SessionConcept[];
  /** §3.3's header star, before any answer has been graded. The design
   *  shows a running XP total from question one; without this the chip
   *  had nothing to read until the first result came back, so the star
   *  was simply missing for the whole first question. Absent on an older
   *  server, so every reader treats it as optional. */
  xp?: QuizV2Xp;
}

/** One row of the preview's "Focus concepts" list. */
export interface QuizV2SessionConcept {
  concept_id: string;
  name: string;
  /** Shown mastery, 0..1 — the same number the graph displays (Q10). */
  mastery: number;
}

/** §6.8: what kind of document a set was built from. */
export type QuizV2SourceSetKind = "exam" | "homework" | "study_guide";

/** §6.8: one question the blueprint agent read off the student's file.
 *
 *  `stem_summary` is a summary of THEIR exam question — it is what the
 *  student recognises the row by, and it is the one thing the twin must
 *  not reproduce. */
export interface QuizV2Blueprint {
  id: string;
  set_id: string;
  position: number;
  type: QuizV2TypeKey;
  concept_node_id?: string | null;
  points?: number | null;
  skill?: string | null;
  stem_summary?: string | null;
  include: boolean;
  /** The concept's name on the student's graph; absent when the paper's
   *  wording matched no node. */
  concept?: string | null;
}

/** `POST /source-sets` and `GET|PATCH /source-sets/{id}` (§6.8). */
export interface QuizV2SourceSet {
  id: string;
  kind: QuizV2SourceSetKind;
  /** `reading` while the agent works, then `ready` or `failed`. */
  status: "reading" | "ready" | "failed";
  course_id?: string | null;
  document_ids?: string[];
  /** The names of the documents the set was read from. */
  titles?: string[];
  created_at?: string;
  questions: QuizV2Blueprint[];
}

/** One session made from a set, as the library counts it (§6.8). */
export interface QuizV2PracticeRun {
  session_id: string;
  status: string;
  created_at?: string | null;
  total: number;
  answered: number;
  /** Credit earned over the answered items, 0..total. */
  earned: number;
}

/** `GET /source-sets`: one past set, without its rows. */
export interface QuizV2SourceSetSummary {
  id: string;
  kind: QuizV2SourceSetKind;
  status: "reading" | "ready" | "failed";
  course_id?: string | null;
  created_at?: string | null;
  question_count: number;
  included_count: number;
  points: number;
  titles: string[];
  practice: QuizV2PracticeRun[];
}

/** `GET /items/{id}/source` (§9.2): what the study-guide drawer renders.
 *
 *  A `catalog` or `general` question has no paragraphs — it was not written
 *  from a passage, and the drawer says so rather than inventing one. */
export interface QuizV2ItemSource {
  concept: string;
  kind: QuizV2SourceKind;
  title: string;
  /** "Lecture 7, slide 14" — the same words as the chip above the question. */
  source: string;
  paragraphs: string[];
}

/** `GET /resume` (§9.6). Everything the hub's card says, in one request. */
export interface QuizV2Resumable {
  session: QuizV2Session | null;
  progress?: { answered: number; total: number };
  concepts?: QuizV2SessionConcept[];
}

/** `GET /config` (§7). The one source of the type list — a component that
 *  hard-coded 26 keys would need an edit to show the 27th. */
export interface QuizV2TypeInfo {
  key: QuizV2TypeKey;
  name: string;
  group: string;
  recommended_ms: number;
  grader: string;
  partial_credit: boolean;
  long_form: boolean;
  variants: string[];
}

export interface QuizV2Preset {
  key: string;
  name: string;
  types: QuizV2TypeKey[];
  /** The one-line "Common exam formats" under the name. `catalog.py` sends
   *  it as `blurb`; the exam preset's is deliberately empty, because
   *  "Best for next exam" already says what it is. */
  blurb?: string;
}

export interface QuizV2Length {
  key: string;
  name: string;
  items: number;
}

export interface QuizV2Config {
  types: QuizV2TypeInfo[];
  presets: QuizV2Preset[];
  lengths: QuizV2Length[];
}

/** `GET /setup` (§7). */
export interface QuizV2ConceptTile {
  concept_id: string;
  name: string;
  /** 0..1, the shown mastery (§9.4). */
  mastery: number;
  stale: boolean;
  /** §6.3's `need`: higher means more items. Orders the tiles. */
  need: number;
  /** §16.4: the student has a logged mix-up on this concept. The card's
   *  "Weak point" flag, and the single most useful reason to pick one. */
  misconception?: boolean;
  /** The course outline's unit, so the Builder shelves a concept where the
   *  roadmap already does. Empty when the course has no outline yet. */
  unit?: string;
  /** The exams this concept is on, by title. */
  exams?: string[];
}

export interface QuizV2Setup {
  /** The concepts the request asked for that the student actually has. */
  chosen?: string[];
  concepts: QuizV2ConceptTile[];
  presets: QuizV2Preset[];
  lengths: QuizV2Length[];
  entry?: string | null;
}

/**
 * §6.1's SSE frames. One `data:` line each, with `event` INSIDE the JSON so
 * the client has one handler and one parse.
 *
 * The stream always ends in `ready` or `error` — never silence, which would
 * leave the loading screen spinning forever.
 */
export type QuizV2GenerationFrame =
  | { event: "status"; step: "read" | "concepts" | "write" | "check"; detail: string }
  | { event: "tip"; text: string }
  /** One verified question has been stored (handoff §10.3). */
  | { event: "question_ready"; item_id: string; position: number; ready: number; wanted: number }
  | { event: "ready"; session_id: string; items: number; short: boolean }
  | { event: "error"; code: string; retryable: boolean };

/** §7's error envelope. `retryable` is a property of the CODE, not of the
 *  call site, so two screens cannot offer different buttons for one failure. */
export interface QuizV2ErrorBody {
  code: string;
  message: string;
  retryable: boolean;
}

/** What `POST /sessions` is given (§6.1, §7). */
export interface QuizV2GenerateRequest {
  course_id?: string | null;
  entry?: string;
  length?: string;
  preset?: string;
  types?: QuizV2TypeKey[];
  concepts?: string[];
  stopwatch_on?: boolean;
  prereq_warmups?: boolean;
  /** §6.8: build twins of this set's blueprint questions. Present means
   *  the student's own paper chose the concepts and the types, so
   *  `concepts`, `preset` and `types` are not consulted. */
  source_set_id?: string;
}

/** What `POST /items/{id}/answer` is given (§7's shared envelope). */
/** A half-written answer, as `PATCH /sessions/{id}/progress` keeps it. */
export interface QuizV2Draft {
  item_id: string;
  draft: Record<string, unknown>;
  wager?: QuizV2Wager | null;
}

export interface QuizV2AnswerRequest {
  /** The session's `version` as this tab last saw it. */
  version?: number;
  round: "main" | "retry";
  attempt: number;
  answer: Record<string, unknown>;
  wager?: QuizV2Wager | null;
  hints_used: number;
  dictated?: boolean;
  /** §7: makes a retried POST idempotent. The same id returns the stored
   *  result with a 200 instead of a 409, so a flaky network never costs a
   *  student their answer. */
  client_request_id: string;
}

/** `POST /items/{id}/hint` (§19.3.2). */
export interface QuizV2Hint {
  rung: number;
  text: string;
  /** True when the leak check refused it. Withheld hints charge NO help:
   *  the student saw nothing, and flooring their grade for a sentence we
   *  chose not to show would charge them for our caution. */
  withheld: boolean;
  help_floor: number;
  /** §9.2: Skip unlocks at the third hint. */
  skip_unlocked: boolean;
}

/** `POST /sessions/{id}/retry` (§9.3). */
/**
 * One question the retry round is about to fix, as the intro lists it
 * (handoff §6.7): the question the student MISSED, not the new version
 * they are about to be asked.
 */
export interface QuizV2RetryMissed {
  item_id: string;
  /** The missed question's concept, named. Empty when it has none. */
  concept: string;
  /** The missed question's own prompt. */
  prompt: string;
  type: QuizV2TypeKey;
  /** Why it was picked: "sure" is a wrong answer wagered Fairly sure or
   *  Certain ("You were sure"), "weak" a weak concept ("Weak point"). */
  reason: "sure" | "weak" | null;
}

/**
 * The Study Hub's progress update for one finished session (handoff §8.6).
 * Every number is the server's, read from the same evidence result the
 * summary shows; the Hub animates from `before` to `after` and computes
 * nothing.
 */
export interface QuizV2HubDelta {
  session_id: string;
  /** True once the update has been played: draw the final state. */
  seen: boolean;
  /** The new first row of Recent activity. */
  activity: {
    title: string;
    questions: number;
    minutes: number;
    correct: number;
    answered: number;
  };
  /** In session order. `before`/`after` are 0..1 shown mastery. */
  concepts: QuizV2MasteryChange[];
  /** Today's study minutes, before and after this session. */
  minutes: { before: number; after: number };
  /** How many concepts this session added to Quick Reviews. */
  reviews_added: number;
}

/** One concept of a finished session, as `GET /history` lists it. */
export interface QuizV2HistoryConcept {
  concept_id: string;
  /** "" when the student's graph no longer has the concept (or its names
   *  could not be read): the id still says what the quiz covered. */
  name: string;
  /** Shown mastery 0..1 when the quiz was built and when it ended. `null`
   *  when the session recorded no starting value for the concept. Equal
   *  while nothing measures mastery, which is "no change", not "+0". */
  before: number | null;
  after: number | null;
  /** Main-round answers on this concept. `null` for a session that ended
   *  before these were kept: not recorded, which is not zero. */
  answered: number | null;
  correct: number | null;
}

/**
 * `GET /history`: one FINISHED session, newest `completed_at` first.
 *
 * The snapshot taken when the quiz ended, and nothing worked out later: a
 * session that ended before a number was kept sends `null` for it. Never the
 * session row itself (no plan, no owner).
 */
export interface QuizV2HistoryRow {
  id: string;
  course_id: string | null;
  completed_at: string | null;
  /** Questions in the session; answered and correct in its main round. */
  questions: number | null;
  answered: number | null;
  correct: number | null;
  /** In the order the session asked about them. */
  concepts: QuizV2HistoryConcept[];
}

export interface QuizV2RetrySet {
  /** One per retry question, in the round's order. */
  missed?: QuizV2RetryMissed[];
  /** Missed QUESTIONS that did not make the round ("N more questions
   *  saved to your Quick Review"). */
  more_saved?: number;
  /** The spare ITEMS themselves, not ids: §9.3's spares are written with
   *  the main batch but are not in the main round's list, so there is
   *  nothing for a client to look an id up in — and a second fetch here
   *  is exactly the wait writing them in advance was meant to avoid. */
  items: QuizV2Item[];
  /** Concepts, not items: what the student will actually meet in the review
   *  queue. */
  saved_to_quick_review: number;
}

/** `POST /sessions/{id}/complete` (§7). */
/** §19.3.6: one exit the result earned. Ids and a concept NAME, never
 *  copy — the label is `learningHandoffs`', so "Continue in Tutor" is
 *  spelled one way across the app. */
export interface QuizV2SummaryHandoff {
  key: string;
  concept_id?: string | null;
  concept_name?: string | null;
  course_id?: string | null;
  isomorph_of?: string | null;
  confront?: string | null;
}

export interface QuizV2Summary {
  session: QuizV2Session;
  score: { correct: number; answered: number; total: number };
  items: QuizV2Item[];
  /** §19.3.6's "What next". Empty is a real answer: when nothing became
   *  evidence there is no next step to offer. */
  handoffs?: QuizV2SummaryHandoff[];
}
