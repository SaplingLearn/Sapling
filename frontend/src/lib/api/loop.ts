import { API_URL, fetchJSON } from './client';
import { type ChatResult, consumeChatStream, type StreamChatHandlers } from './stream';
import type { WithCrisisSupport } from '@/lib/crisisSupport';
import type { LoopBudgetNotice } from '@/lib/loopBudget';
import type { LoopCreditFields } from '@/lib/loopCredit';
import type {
  LoopChatCheck, LoopChatCheckSkipped, LoopSessionStatus, SessionKind, WithChatArtifact,
} from '@/lib/loopStatusTypes';
import type {
  ReviewAnswerBody,
  ReviewAnswerResponse,
  ReviewNextResponse,
  ReviewSummaryResponse,
} from '@/lib/reviewTypes';

// The learning loop (PKG-12/13): the daily review queue, the loop tutor's
// phases (probe, plan, teach, check, feedback, close), the retention check and
// the question report — backend/routes/learn_loop.py over services/loop/.
//
// The daily-AI-limit and budget-pause readers the loop surfaces share live in
// lib/loopBudget.ts; re-exported here, where callers have always imported them.
export { aiLimitOf, budgetPauseOf, loopPauseOf, type LoopBudgetNotice, type LoopBudgetPause } from '@/lib/loopBudget';

// Learning loop (PKG-12): the daily review queue (backend/routes/learn_loop.py
// /review/*). Every route 404s while the loop is off for this student (spec §7),
// so callers treat a 404 as "inactive", never as an error. Its wire types live in
// lib/reviewTypes.ts and are re-exported here.
export type {
  ReviewAnswerBody, ReviewAnswerResponse, ReviewItemPayload, ReviewNextResponse, ReviewSr, ReviewSummaryResponse,
} from '@/lib/reviewTypes';

const reviewQuery = (userId: string, courseId?: string) => {
  const params = new URLSearchParams({ user_id: userId });
  if (courseId) params.set('course_id', courseId);
  return params.toString();
};
/** #866 K17: the review queue keeps the student's LOCAL day (one session and one
 *  daily budget per day), from JS getTimezoneOffset, as the Daily Goal panel does. */
const localTzOffset = () => new Date().getTimezoneOffset();
const reviewDayQuery = (userId: string, courseId?: string) =>
  `${reviewQuery(userId, courseId)}&tz_offset_min=${localTzOffset()}`;

export const getReviewNext = (userId: string, courseId?: string) =>
  fetchJSON<ReviewNextResponse>(`/api/learn/loop/review/next?${reviewDayQuery(userId, courseId)}`);

export const answerReview = (body: ReviewAnswerBody) =>
  fetchJSON<ReviewAnswerResponse>('/api/learn/loop/review/answer', {
    method: 'POST',
    body: JSON.stringify({ ...body, tz_offset_min: localTzOffset() }),
  });

export const getReviewSummary = (userId: string, courseId?: string) =>
  fetchJSON<ReviewSummaryResponse>(`/api/learn/loop/review/summary?${reviewDayQuery(userId, courseId)}`);

// ── Learning loop (PKG-13) ──────────────────────────────────────────────────
// Clients for the loop tutor routes (backend/routes/learn_loop.py; shapes from
// the code and HANDOFF-07/08/09, which override the PKG-13 prompt's table).
// No loop client takes or sends
// model_pref: the tier is chosen in code (spec §13 A15/A26). The attempt box
// submits ONLY through streamLoopCheckAnswer, never as a chat turn (A16).
export type LoopPhase = 'probe' | 'plan' | 'teach' | 'check' | 'feedback' | 'close';
export type LoopBand = 'novice' | 'develop' | 'profic';
export type LoopFormat = 'free' | 'teachback' | 'mc_reason';
/** Explicit learner-confirmed concepts; null means exploring the whole course. */
export interface LoopGoal { text: string; target_node_ids: string[] }
export interface LoopDiagnosisSkill {
  node_id: string;
  status: 'bracketed' | 'partial' | 'above_range' | 'below_range' | 'untested' | 'inconsistent';
  floor_difficulty: number | null;
  ceiling_difficulty: number | null;
  independent_correct: number;
  independent_incorrect: number;
  independent_observations: number;
  observations: number;
  tested_difficulties: number[];
  available_difficulties: number[];
  contradictory_difficulties: number[];
}
export interface LoopDiagnosis {
  status: 'bracketed' | 'limited' | 'in_progress' | 'not_assessed';
  stop_reason: string | null;
  skills: LoopDiagnosisSkill[];
}
export interface LoopLearningScope {
  goal_version?: number;
  goal?: LoopGoal | null;
  diagnosis?: LoopDiagnosis | null;
  goal_progress?: LoopGoalProgress | null;
  /** Goal-frontier concepts without a fresh, non-reserved practice item.
   *  These remain unresolved; teaching/source review does not assess them. */
  practice_unavailable_node_ids?: string[];
}
export interface LoopGoalProgress {
  status: 'continue_available' | 'needs_more_practice' | 'session_plan_finished';
  target_node_ids: string[];
  remaining_target_node_ids: string[];
  unresolved_prerequisite_ids: string[];
  attempted_node_ids: string[];
}
export interface LoopGoalResult extends LoopLearningScope, WithCrisisSupport { phase: LoopPhase }

/** A served option (A22): stored letter + text, never marked correct. */
export interface LoopOption { letter: string; text: string }
/** The check pose (`_pose_payload`). The `check` stream event carries only
 *  `question_hash`/`format`/`difficulty`; `done.check` and `/check/next` carry
 *  the whole pose. The pose never names its concept node. */
export interface LoopCheckItem {
  question_hash: string;
  format: LoopFormat;
  difficulty: number;
  prompt?: string;
  options?: LoopOption[] | null;
  /** Spec §13 A122: the item opens on its worked example (a novice without the
   *  prerequisite) and it is still owed — ask for it at once: /hint grants H4
   *  with no attempt first, the hint turn serves it. Present only when true. */
  worked_first?: boolean;
  /** W4.4: the bank already confirmed this item's key (canonical_verified /
   *  blind-key or audit). Present only when true — calm "Key verified" chrome
   *  on the check card; never invented client-side. */
  key_verified?: boolean;
  /** W4.1a: optional figure slot on the pose. `withheld` = visual surface with
   *  no drawable asset yet (honest empty). Never invents SVG client-side. */
  figure?: { status: "withheld" | "illustrative" };
}
/** `number`/`max_questions` (/probe/next): this question's N (1-based) and an upper bound M. */
export interface LoopProbeItem extends LoopCheckItem { check_item_id: string; node_id: string; prompt: string; number?: number; max_questions?: number }
/** Spec §13 A138: the ungraded guess that opens a
 *  teaching segment — a vetted item of the concept, asked before any teaching
 *  on it; "No idea" is always allowed and nothing is graded. Served options
 *  are never marked correct (A22). `text` is the exact assistant row the
 *  server saved for the pose: the log hides that row while the card shows it.
 *  `answered` (GET /status only): the guess is saved and its explanation is
 *  still owed — the card offers to show it. */
export interface LoopPrequestion {
  question_hash: string;
  format: 'mc_reason' | 'free';
  difficulty: number;
  prompt: string;
  options: LoopOption[] | null;
  text: string;
  answered?: boolean;
}
/** A guess at the prequestion. `no_idea` sends no answer fields; once a guess
 *  is saved the server ignores these and re-serves the explanation. */
export interface LoopPrequestionGuess {
  answer?: string;
  option?: string;
  reason?: string;
  no_idea: boolean;
}
/** Spec §13 A139: the turn's single question is
 *  a "why does this follow?" prompt at a juncture code chose. `prompt` is the
 *  turn's last line (already in the turn's reply text). The reply is stored for
 *  diagnosis only: never graded, never evidence. */
export interface LoopSelfExplain {
  prompt_id: string;
  juncture: 'worked_example' | 'released_solution' | 'first_correct';
  prompt: string;
}
/** POST /self-explain: the reply (or skip) recorded; `prequestion` is the next
 *  segment's guess when the closed prompt was holding it back (A138/A139: one
 *  open prompt at a time). */
export type LoopSelfExplainResult = WithCrisisSupport & (
  | { recorded: true; status: 'replied' | 'skipped'; prequestion?: LoopPrequestion | null }
  // docs/safety/crisis-support.md: the card instead of a recorded reply
  | { recorded: false });
/** Opaque saved grading result; never includes the answer, key or checkpoint. */
export interface LoopPendingGrade { kind: 'check' | 'probe'; question_hash: string }
export type LoopProbeNext = LoopLearningScope & (
  | ({ done: false } & LoopProbeItem)
  | { done: false; pending_grade: LoopPendingGrade } | { done: false; exam: { concept_ids: string[]; questions: number } } // lib/loopExam.ts
  // A128: `preparing` (present only when true) — none yet: the student's upload is being drafted
  | { done: true; phase: LoopPhase; no_check_items?: boolean; preparing?: boolean });
export type LoopProbeAnswerResult = LoopLearningScope & WithCrisisSupport & (
  | { graded: true; correct: boolean; p_known: number; probe_done: boolean; novice_floor: boolean; reference_answer?: string; feedback_dwell_ms?: number }
  // unavailable → counted as not asked; refused (A33) → the item stays posed;
  // recorded: false → graded but lost to a stale claim (the probe moved on)
  | { graded: false; unavailable?: boolean; refused?: boolean; recorded?: boolean });
/** `measured: false` (#866 K52; present only then): the concept has no stored
 *  state yet — p_known/band are the prior, never shown as the student's skill. */
export interface LoopLearnerState { node_id: string; p_known: number; band: LoopBand; measured?: false }
export interface LoopPlanConcept {
  node_id: string;
  concept_name: string;
  /** One kind per concept (`learning/planner.py::PlanKind`): `started` is new
   *  material the student has already made progress on (a map tier past
   *  unexplored). `string`: a kind this client does not know shows no badge. */
  kind: 'review' | 'new' | 'started' | 'sibling' | string;
  p_known: number;
  /** Sent only in a goal session: 'goal' | 'prerequisite'. 'review' and
   *  'related' are what servers before #866 sent outside a goal; they stay in
   *  the union for deploy skew and are never shown (`planGoalReason`). */
  reason?: 'goal' | 'prerequisite' | 'review' | 'related';
  target_node_ids?: string[];
}
/** W3.1: prereq pairs among today's plan proposal ∪ goal targets (GET /plan). */
export interface LoopPlanPrereqEdge { prerequisite: string; dependent: string }
export interface LoopPlan extends LoopLearningScope {
  concepts: LoopPlanConcept[];
  order: string[];
  /** Nothing to plan: the server moved the session straight to `teach`. */
  empty?: boolean;
  phase?: LoopPhase;
  /** W3.1 prerequisite edges; `starting`: the planner's belief per concept the check-in answered. */
  prereq_edges?: LoopPlanPrereqEdge[]; starting?: LoopPlanStarting[];
}
export interface LoopPlanStarting { node_id: string; p_known: number }
export interface LoopOpenSession { session_id: string; topic: string; started_at: string; phase: LoopPhase; kind?: SessionKind; plan_id?: string | null }
export interface LoopStartResult extends LoopLearningScope, WithCrisisSupport {
  session_id: string;
  /** "" for a just-ask chat (no greeting). A chat's first message starts on the stream (lib/chatStart.ts). */
  initial_message: string;
  graph_state?: unknown;
  /** Present at the hard level: the opener is then a template, never a 429 (A27). */
  budget?: LoopBudgetNotice | null;
  /** W4.3: the opener's prompt included course passages (present only when true). */
  materials_grounded?: boolean;
}
/** #866 K08: the approved plan as GET /status lists it, sent by a turn or
 *  "Check me" only when that request moved it (its cursor, or band repair's
 *  list); absent, nothing moved. */
export interface LoopPlanMoved { approved_plan?: { concepts: LoopPanelConcept[]; cursor: number } }
/** A loop turn's `done.data` / JSON body (HANDOFF-07 §Symbols). */
/** `artifact`: what the student's message asked the Tutor to make (WithChatArtifact). */
export interface LoopTurnResult extends ChatResult, LoopPlanMoved, LoopCreditFields, WithChatArtifact { // #866 K07: credit
  phase?: string;
  check?: LoopCheckItem | null;
  budget?: LoopBudgetNotice | null;
  learner_state?: LoopLearnerState[];
  hint_offer?: { rung: number } | null;
  /** W4.3: this turn's prompt included retrieved course passages — present
   *  (true) only then; the UI's calm "Grounded in your materials" chrome. */
  materials_grounded?: boolean;
  // submissions (/check/answer) add these
  graded?: boolean;
  verdict?: string | null;
  unavailable?: boolean;
  answer_released?: boolean;
  refused?: boolean;
  /** PKG-14: present (true) on the graded check that reached ZPD_RATING_EVERY_N_CHECKS. */
  ask_rating?: boolean;
  /** W2.5: ms Continue must wait after high-confidence wrong feedback (present only then). */
  feedback_dwell_ms?: number;
  correct_option?: string; // a GRADED mc item's key letter (never before the grade)
  /** Spec §13 A138: this turn opened a new segment on its ungraded guess (present only then). */
  prequestion?: LoopPrequestion | null;
  /** Spec §13 A139: this turn's question is a self-explanation prompt (present only then). */
  self_explain?: LoopSelfExplain | null;
  /** Spec §13 A138: the prequestion answer route's turn (its guess is saved). */
  prequestion_answered?: boolean;
}

/** #866 K07: what a correct check answer earned — lib/loopCredit.ts. */
export type { LoopCredit, LoopCreditReason } from '@/lib/loopCredit';
/** The perceived-difficulty answer (spec §3.4, §6 zpd.rating). */
export type LoopRating = 'too_easy' | 'appropriate' | 'too_hard';
export interface LoopCheckNext extends LoopLearningScope, LoopPlanMoved {
  phase: LoopPhase;
  check?: LoopCheckItem | null;
  pending_grade?: LoopPendingGrade | null;
  plan_done?: boolean;
  /** A128: no check yet because the student's upload is still being drafted. */
  preparing?: boolean;
  /** With `check` null: the plan's concepts that have no check question yet
   *  (nothing was checked on them) — "Check me" names them. */
  checks_unavailable_node_ids?: string[];
}
/** POST /hint moves the rung only: `{denied}` or `{rung, intent}`; the hint TEXT
 *  is the next `[ACTION: hint]` turn (requestLoopHintTurn). */
/** `lifts: 'attempt'` (#866 K32; an `h6_gate` denial only): another genuine try opens it. */
export interface LoopHintResponse { denied?: string; rung?: number; intent?: string; lifts?: 'attempt' }
/** `wait_s` (#866 K32): present when only the independent-time gate kept a real attempt from counting. */
export interface LoopAttemptResult extends WithCrisisSupport { genuine: boolean; counted: boolean; attempts: number; independent_s: number; wait_s?: number }
/** A60: `close_json` as stored — no student answer to `self_eval`/`if_then`. */
/** Spec §13 A117 (backend learning/session_close.py::Baseline): where a concept's
 *  reported change starts. `pre_session` — the estimate it had before the session;
 *  `check_in` / `teaching` — no evidence before the session, so its first
 *  measurement this session (never the BKT prior). */
export type LoopCloseBaseline = 'pre_session' | 'check_in' | 'teaching';
export interface LoopCloseConcept {
  node_id: string;
  /** Where the reported change starts (see `baseline`). */
  p_before: number;
  p_after: number;
  /** Absent on a close stored before A117: read it as `pre_session`. */
  baseline?: LoopCloseBaseline;
}
export interface LoopCloseRecord {
  summary: string;
  self_eval: string;
  if_then: string;
  concepts: LoopCloseConcept[];
  misconceptions: string[];
  model_written: boolean;
}
export interface LoopCloseResponse { close: LoopCloseRecord; model_written: boolean; close_phase: string | null; stats?: { graded_checks: number; right_first_time: number; hints_used: number } }
/** Spec §13 A127: the student's stated confidence ("Guessing" / "Fairly sure" /
 *  "Sure") — the answer bodies' enum (backend learning.evidence.StudentConfidence).
 *  Optional: a skip sends nothing, never a default. */
export type StudentConfidence = 'guessing' | 'fairly_sure' | 'sure';
/** PKG-07's LoopCheckAnswerBody answer fields (the probe takes the same ones).
 *  `reasoning` is W2.3's optional free/teachback "show your reasoning" — check
 *  submit only; never graded / never evidence (no Tutor surface sends it). */
export interface LoopCheckAnswer {
  answer?: string;
  option?: string;
  reason?: string;
  reasoning?: string;
  idk: boolean;
  /** A127: sent only when chosen, and never with an idk (which states none). */
  confidence?: StudentConfidence | null;
}

const loopPost = <T>(path: string, body: Record<string, unknown>) =>
  fetchJSON<T>(`/api/learn/loop${path}`, { method: 'POST', body: JSON.stringify(body) });

const loopAnswerFields = (a: LoopCheckAnswer): Record<string, unknown> => ({
  ...(a.idk ? {} : a.option !== undefined ? { option: a.option, reason: a.reason ?? '' } : { answer: a.answer ?? '' }),
  idk: a.idk,
  ...(!a.idk && a.confidence ? { confidence: a.confidence } : {}),
  ...(!a.idk && a.reasoning?.trim() ? { reasoning: a.reasoning.trim() } : {}),
});

/** The student's open loop sessions for a course, newest first (PKG-13's
 *  GET /sessions; read-only, never rate-limited). */
export const listLoopSessions = async (userId: string, courseId: string): Promise<LoopOpenSession[]> => {
  const params = new URLSearchParams({ user_id: userId, course_id: courseId });
  const r = await fetchJSON<{ sessions: LoopOpenSession[] }>(`/api/learn/loop/sessions?${params}`);
  return r.sessions ?? [];
};

/** An open loop session `?resume=` named, wherever it lives (another course,
 *  past the list limit): the listed shape plus its abstract course. */
export interface LoopResumeSession extends LoopOpenSession { course_id: string }
/** `complete` (#866 K29): the list holds every open session of the course — it
 *  is the newest few, so false means an older open one is not in it. */
export interface LoopSessionList { sessions: LoopOpenSession[]; resume: LoopResumeSession | null; complete: boolean }

/** GET /sessions plus, for a `/learn?resume=<id>` deep link, that session when
 *  it is the student's open loop session in ANY course (null: a legacy or closed
 *  one — shown read-only). */
export const listLoopSessionsFor = async (
  userId: string, courseId: string, resumeId: string | null,
): Promise<LoopSessionList> => {
  const params = new URLSearchParams({ user_id: userId, course_id: courseId });
  if (resumeId) params.set('resume', resumeId);
  const r = await fetchJSON<{ sessions?: LoopOpenSession[]; resume?: LoopResumeSession | null; complete?: boolean }>(
    `/api/learn/loop/sessions?${params}`,
  );
  return { sessions: r.sessions ?? [], resume: r.resume ?? null, complete: r.complete !== false };
};

// with a chat turn's artifact types (docs/design/tutor-artifacts-in-chat.md)
export type { ChatArtifactFailure, ChatArtifactKind, ChatArtifactRow, LoopArtifactMaking, LoopChatCheck, LoopChatCheckSkipped, LoopSessionStatus, LoopTurnArtifact, SessionKind } from '@/lib/loopStatusTypes';
/** A concept as the Tutor's session panel lists it. */
export interface LoopPanelConcept { node_id: string; concept_name: string; kind: string; reason?: LoopPlanConcept['reason'] }
export const getLoopSessionStatus = (sessionId: string, userId: string) => fetchJSON<LoopSessionStatus>(`/api/learn/loop/status?${new URLSearchParams({ user_id: userId, session_id: sessionId })}`);
/** GET /checkable (backend services/loop/quick_check.py `checkable_concepts`):
 *  a chat's course concepts that have a check to pose the student now — "Check
 *  me on <concept>" shows only for these. Its own read, made after the chat's
 *  status (which never waits on it); [] for a session that is not a chat. */
export const getLoopCheckable = async (sessionId: string, userId: string): Promise<string[]> =>
  (await fetchJSON<{ checkable_node_ids: string[] }>(`/api/learn/loop/checkable?${new URLSearchParams({ user_id: userId, session_id: sessionId })}`)).checkable_node_ids;

/** The teaching modes StartSessionBody.mode knows (the legacy deep links' ?mode=). */
export const LOOP_DEEP_LINK_MODES = ['socratic', 'expository', 'teachback'] as const;

/** `fromNoteId`: Send to tutor's note, sent only while `topic` is still that
 *  note's title — the backend screens the note as stored material, so a crisis
 *  match puts the card beside the session (`crisis_support_alongside`) instead
 *  of in place of it (docs/safety/crisis-support.md). */
export const startLoopSession = (userId: string, courseId: string, topic: string, mode?: string | null, goal?: LoopGoal | null, fromNoteId?: string | null) =>
  loopPost<LoopStartResult>('/start-session', {
    user_id: userId,
    topic,
    course_id: courseId,
    ...(mode && (LOOP_DEEP_LINK_MODES as readonly string[]).includes(mode) ? { mode } : {}),
    ...(goal !== undefined ? { goal } : {}),
    ...(fromNoteId ? { from_note_id: fromNoteId } : {}),
  });

export const setLoopGoal = (sessionId: string, userId: string, goal: LoopGoal | null) =>
  loopPost<LoopGoalResult>('/goal', { session_id: sessionId, user_id: userId, goal });

export const nextLoopProbe = (sessionId: string, userId: string) =>
  loopPost<LoopProbeNext>('/probe/next', { session_id: sessionId, user_id: userId });

export const answerLoopProbe = (sessionId: string, userId: string, questionHash: string, a: LoopCheckAnswer) =>
  loopPost<LoopProbeAnswerResult>('/probe/answer', {
    session_id: sessionId, user_id: userId, question_hash: questionHash, ...loopAnswerFields(a),
  });

export const getLoopPlan = (sessionId: string, userId: string) =>
  fetchJSON<LoopPlan>(`/api/learn/loop/plan?${new URLSearchParams({ session_id: sessionId, user_id: userId })}`);

export const approveLoopPlan = (sessionId: string, userId: string, conceptIds: string[], goalVersion?: number) =>
  // spec §13 A138: `prequestion` — the first segment opens on an ungraded guess
  loopPost<{ phase: LoopPhase; concept_ids: string[]; prequestion?: LoopPrequestion | null }>('/plan/approve', {
    session_id: sessionId, user_id: userId, concept_ids: conceptIds,
    ...(goalVersion !== undefined ? { goal_version: goalVersion } : {}),
  });

/** #866 K10: a loop turn's `done` is its saved result, kept when Stop comes after it. */
export const LOOP_STREAM = { keepDoneOnStop: true };

export const streamLoopChat = (
  sessionId: string, userId: string, message: string, handlers: StreamChatHandlers = {},
  documentIds: readonly string[] = [], imageIds: readonly string[] = [],
) =>
  consumeChatStream(
    '/api/learn/loop/chat/stream', {
      session_id: sessionId, user_id: userId, message,
      ...(documentIds.length ? { document_ids: documentIds } : {}),
      ...(imageIds.length ? { image_ids: imageIds } : {}),
    }, handlers, LOOP_STREAM,
  ) as Promise<LoopTurnResult>;

/** One screenshot for a tutor message, uploaded before the message that names
 *  it (chat/Screenshots.tsx). The answer is the id the turn sends as
 *  `image_ids`, with the stored size — the server normalises every image to at
 *  most 1568 px on its long edge, so this is rarely what was picked.
 *
 *  Not through `fetchJSON`: it sets `Content-Type: application/json`, and a
 *  multipart body needs the browser to set the type WITH its boundary
 *  (lib/api/documents.ts::uploadDocument does the same for the same reason). */
export const uploadScreenshot = async (
  userId: string, file: File,
): Promise<{ id: string; width: number; height: number }> => {
  const body = new FormData();
  body.append('user_id', userId);
  body.append('file', file);
  const res = await fetch(`${API_URL}/api/learn/loop/screenshot`, {
    method: 'POST', body, credentials: 'include',
  });
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
  return res.json();
};

/** Forget one screenshot — the composer's Remove, and the only way a student
 *  takes a picture back. Without it Remove was local only: the thumbnail left
 *  the composer and the bytes stayed until the orphan sweep came for them.
 *
 *  Best effort by design: the caller has already dropped the thumbnail, and a
 *  failure here leaves an upload the sweep will take. Never surfaced. */
export const deleteScreenshot = (userId: string, imageId: string): Promise<void> =>
  fetchJSON<void>(
    `/api/learn/loop/screenshot/${encodeURIComponent(imageId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  ).catch(() => undefined);

/** The attempt box's ONLY submit path (spec §13 A16): an explicit answer, never a chat message. */
export const streamLoopCheckAnswer = (
  sessionId: string, userId: string, questionHash: string, a: LoopCheckAnswer, handlers: StreamChatHandlers = {},
) =>
  consumeChatStream('/api/learn/loop/check/answer/stream', {
    session_id: sessionId, user_id: userId, question_hash: questionHash, ...loopAnswerFields(a),
  }, handlers, LOOP_STREAM) as Promise<LoopTurnResult>;

/** Spec §13 A138: the guess at a segment's ungraded prequestion, then — in the
 *  same stream — its explanation turn (the answer first, from code). Nothing is
 *  graded. `answer` only for a free item, `option` (+ an optional `reason`) only
 *  for multiple choice, `no_idea: true` with no answer fields. */
export const streamLoopPrequestionAnswer = (
  sessionId: string, userId: string, questionHash: string, guess: LoopPrequestionGuess,
  handlers: StreamChatHandlers = {},
) =>
  consumeChatStream('/api/learn/loop/prequestion/answer/stream', {
    session_id: sessionId,
    user_id: userId,
    question_hash: questionHash,
    ...(guess.no_idea
      ? {}
      : guess.option !== undefined
        ? { option: guess.option, ...(guess.reason ? { reason: guess.reason } : {}) }
        : guess.answer !== undefined ? { answer: guess.answer } : {}),
    no_idea: guess.no_idea,
  }, handlers, LOOP_STREAM) as Promise<LoopTurnResult>;

/** Spec §13 A139: the student's reply to a self-explanation prompt, or a skip.
 *  Stored for diagnosis only — never graded, never evidence. */
export const postLoopSelfExplain = (
  sessionId: string, userId: string, promptId: string, body: { reply?: string; skip: boolean },
) =>
  loopPost<LoopSelfExplainResult>('/self-explain', {
    session_id: sessionId,
    user_id: userId,
    prompt_id: promptId,
    ...(body.skip ? {} : { reply: body.reply ?? '' }),
    skip: body.skip,
  });

/** Records a genuine attempt for hint unlocking only (never stored, never graded). */
export const postLoopAttempt =(sessionId: string, userId: string, questionHash: string, attemptText: string) =>
  loopPost<LoopAttemptResult>('/step/attempt', {
    session_id: sessionId, user_id: userId, question_hash: questionHash, attempt_text: attemptText,
  });

/** "Check me" (A27): activates the current concept's next item and returns its pose.
 *  It WRITES (activation) — a resume restores through getLoopSessionStatus instead. */
export const nextLoopCheck = (sessionId: string, userId: string) => loopPost<LoopCheckNext>('/check/next', { session_id: sessionId, user_id: userId });
/** Tutor hierarchy: "Check me on <concept>" in a just-ask chat — one check on `nodeId` (no model). It WRITES. */
export const checkLoopChatConcept = (sessionId: string, userId: string, nodeId: string) => loopPost<LoopChatCheck>('/chat/check', { session_id: sessionId, user_id: userId, node_id: nodeId });
export const skipLoopChatCheck = (sessionId: string, userId: string, questionHash: string) => loopPost<LoopChatCheckSkipped>('/chat/check/skip', { session_id: sessionId, user_id: userId, question_hash: questionHash });

export const requestLoopHint = (sessionId: string, userId: string, questionHash: string) =>
  loopPost<LoopHintResponse>('/hint', { session_id: sessionId, user_id: userId, question_hash: questionHash });

/** The hint's text: the `[ACTION: hint]` turn at the item's (new) rung (JSON; may 429). */
export const requestLoopHintTurn = (sessionId: string, userId: string) =>
  loopPost<LoopTurnResult>('/action', { session_id: sessionId, user_id: userId, action_type: 'hint' });

/** PKG-14: the perceived-difficulty rating the loop asks for every N checks; the
 *  user is the session cookie's. Emits zpd.rating and resets the counter. */
export const submitLoopRating = (sessionId: string, rating: LoopRating) =>
  fetchJSON<{ ok: true }>('/api/learn/loop/rating', { method: 'POST', body: JSON.stringify({ session_id: sessionId, rating }) });

/** Ends the session with its close (idempotent; A60). 409 while a close or a grade is in flight. */
export const closeLoopSession = (sessionId: string, userId: string) =>
  loopPost<LoopCloseResponse>('/close', { session_id: sessionId, user_id: userId });

/** "Report this question" (spec §13 A113; #695): enums only — no free text is
 *  ever sent or stored. */
export type LoopReportReason = 'wrong_answer' | 'unclear' | 'not_from_my_course';
export type LoopReportBody =
  // the loop's check card: the session's posed check, by its hash
  | { surface: 'loop'; user_id: string; session_id: string; question_hash: string; reason: LoopReportReason }
  // Study's review queue: today's review session's served item, by its id
  | { surface: 'review'; user_id: string; session_id: string; item_id: string; course_id?: string; reason: LoopReportReason };
/** `first` false: already reported (nothing new recorded); `quarantined`:
 *  this report withheld the question from the whole course until staff decide
 *  (spec §13 A123 — a report never deletes a question). */
export interface LoopReportResult { reported: true; first: boolean; quarantined: boolean }
export const reportCheckItem = (body: LoopReportBody) =>
  // #866 K17: a review report names the student's day, as /review/next keeps it
  loopPost<LoopReportResult>('/report', body.surface === 'review' ? { ...body, tz_offset_min: localTzOffset() } : body);

export interface RetentionItem extends LoopCheckItem { node_id: string }
export type RetentionAnswerResult = WithCrisisSupport & (
  | { graded: false; refused: true }
  | { correct: boolean; confidence: number }
  // docs/safety/crisis-support.md: the card instead of a grade (nothing recorded)
  | { graded: false; crisis_support: NonNullable<WithCrisisSupport['crisis_support']> });
/** Explicitly opening commits a delayed pose; never call during page load. */
export const startRetentionCheck = (userId: string, courseId: string) =>
  loopPost<{ items: RetentionItem[] }>('/posttest/start', { user_id: userId, course_id: courseId });
/** `hidden_count` / `hidden_s` (spec §13 A126): how often and how long the page
 *  was hidden while the item was on screen — telemetry the server clamps and
 *  never grades. */
export const answerRetentionCheck = (body: {
  user_id: string; node_id: string; question_hash: string;
  answer?: string; selected_option?: string; reason?: string; idk: boolean;
  hidden_count?: number; hidden_s?: number;
}) => loopPost<RetentionAnswerResult>('/posttest/answer', body);
/** A126: the item is on screen — the server stamps its first display (the
 *  answer's latency is measured from it). Writes nothing else. */
export const markRetentionShown = (body: { user_id: string; node_id: string; question_hash: string }) =>
  loopPost<{ served: boolean }>('/posttest/shown', body);
/** A126: whether a retention check is due now (read-only, cached by the
 *  server). */
export interface RetentionDue { due: boolean; course_ids: string[] }
export const fetchRetentionDue = (userId: string) =>
  fetchJSON<RetentionDue>(`/api/learn/loop/posttest/due?${new URLSearchParams({ user_id: userId })}`);
