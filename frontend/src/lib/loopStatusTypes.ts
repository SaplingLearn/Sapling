/**
 * GET /api/learn/loop/status's wire type (backend/services/loop/sessions.py
 * `status`). lib/api.ts's getLoopSessionStatus reads it and re-exports it, so
 * callers import it from "@/lib/api" as before. Kept in its own file so the
 * resume contract can grow without pushing lib/api.ts past its size ceiling
 * (max-lines-baseline.json).
 */
import type {
  LoopCheckItem, LoopLearningScope, LoopPendingGrade, LoopPlanMoved, LoopPrequestion, LoopSelfExplain,
} from '@/lib/api';

/** GET /status for one session (read-only): where it stands and, while an item
 *  takes answers, its pose. The resume restore and the post-submission reconcile. */
export interface LoopSessionStatus extends LoopLearningScope, LoopPlanMoved {
  active: boolean;
  session_id: string;
  /** PKG-08's phase: probe | plan | teach | close. */
  loop_phase: string;
  /** "Just ask": a chat session (no plan's Check me; its quick checks are
   *  `checkLoopChatConcept`); present only then. */
  ungraded?: true;
  /** Tutor hierarchy: what the session is (backend services/session_modes.py). */
  kind?: SessionKind;
  /** The plan this session belongs to (`kind: "plan"`), else null. */
  plan_id?: string | null;
  /** The concept the chat is about, for "Check me on <concept>". Always null
   *  today: no tutor turn tags a concept, so match concept names in the text. */
  focus_node_id?: string | null;
  /** A chat's course concepts that have a check to pose the student now:
   *  "Check me on <concept>" shows only for these (present only for a chat). */
  checkable_node_ids?: string[];
  /** PKG-07's teach refinement: teach | check | feedback. */
  phase: string;
  active_question_hash?: string | null;
  check?: LoopCheckItem | null;
  pending_grade?: LoopPendingGrade | null;
  /** Spec §13 A138: the open segment-opening guess (absent when none). */
  prequestion?: LoopPrequestion | null;
  /** Spec §13 A139: the open self-explanation prompt (absent when none). */
  self_explain?: LoopSelfExplain | null;
  /** W3.2: the concepts graded (and measured) this session — ids only, absent
   *  when none — so the map's practiced outlines survive a reload. */
  practiced_node_ids?: string[];
  // approved_plan (LoopPlanMoved): the approved plan, in order, with its cursor
  // (absent before approval) — always, on /status
}

/** Tutor hierarchy: "plan" (a plan's session), "chat" (a just-ask chat, or a
 *  legacy tutor chat) or "session" (any other loop session). */
export type SessionKind = 'plan' | 'chat' | 'session';

/** POST /api/learn/loop/chat/check ("Check me on <concept>" in a just-ask chat).
 *  `posed`: the check to answer (answer via streamLoopCheckAnswer, Hint via
 *  requestLoopHint + requestLoopHintTurn, Skip via skipLoopChatCheck), and
 *  `checks_left` false when it was the concept's last; `open`: a check is
 *  already open in the chat (`check`, its `node_id`); `pending_grade`: an
 *  answer is still being graded; `no_check`: the concept's last check went
 *  after /status offered it (a race). Errors: 404 not a course concept, 409
 *  not a just-ask chat (or a feedback turn still owed). */
export interface LoopChatCheck {
  outcome: 'posed' | 'open' | 'pending_grade' | 'no_check';
  phase: 'check' | 'teach';
  check?: LoopCheckItem | null;
  node_id?: string | null;
  concept_name?: string;
  pending_grade?: LoopPendingGrade | null;
  checks_left?: boolean;
}
/** POST /api/learn/loop/chat/check/skip: the open quick check closed ungraded
 *  (no mastery change); the chat is back in teach. 404 no such open check. */
export interface LoopChatCheckSkipped { outcome: 'skipped'; phase: 'teach' }

// ── Artifacts made in the conversation (docs/design/tutor-artifacts-in-chat.md) ──

/** The components the Tutor makes in a chat (backend
 *  services/tutor_artifacts/components.py). A `guide` is made by Study's own
 *  maker: a normal study guide, listed in Study too. */
export type ChatArtifactKind = 'sheet' | 'example' | 'trace' | 'diagram' | 'flashcards' | 'practice' | 'guide';
/** A `tutor_artifacts` row as GET /api/learn/artifacts lists it. `content` is
 *  the kind's config: a lesson body (example/trace/diagram/sheet, the shapes
 *  the pane's lesson views read), `{topic, count}` for flashcards (the deck is
 *  the student's `topic` cards), `{concept_ids, concept_name}` for practice or
 *  `{guide_id}` for a study guide (the `study_guides` row). */
export interface ChatArtifactRow {
  id: string;
  course_id: string;
  session_id: string | null;
  kind: ChatArtifactKind;
  title: string;
  topic: string;
  content: Record<string, unknown>;
  created_at: string | null;
}
/** Why an asked-for artifact was not made (the reply says so in words too). */
export type ChatArtifactFailure =
  | 'limited' | 'full' | 'refused' | 'withheld' | 'unavailable' | 'no_materials'
  | 'no_concept' | 'not_enrolled' | 'budget' | 'error';
export type LoopTurnArtifact =
  | { status: 'made'; kind: ChatArtifactKind; label: string; id: string; title: string; topic: string;
      /** The course concept it was made on, when one matched. */
      concept: { node_id: string; name: string } | null;
      row: ChatArtifactRow;
      /** Spec §13 A156: made while a check was open, so it counted as help on it. */
      check_help?: { rung: number; checks: number } | null }
  | { status: 'failed'; kind: ChatArtifactKind; label: string; reason: ChatArtifactFailure; detail: string }
  /** The student asked for something without saying which: the reply asks;
   *  `choices` are the ones to offer (a chip sends "Make me a <label> on
   *  <topic>"); `topic` is the course concept's name or a short clean title,
   *  "" for none. */
  | { status: 'ask'; choices: { kind: ChatArtifactKind; label: string }[]; topic: string };
/** The `progress` event's data while an artifact is being made. */
export interface LoopArtifactMaking { kind: ChatArtifactKind; label: string }
/** The stream handler entries of these events (lib/api.ts spreads them in). */
export { CHAT_ARTIFACT_EVENT_HANDLERS } from '@/lib/chatArtifactEvents';
/** A turn's answer (`done.data` / the JSON body): the artifact the student's
 *  message asked for, present only then. */
export interface WithChatArtifact { artifact?: LoopTurnArtifact }
/** The stream handlers of a chat turn's artifact: `onArtifactMaking` on the
 *  `progress` event with step `artifact` (sent while it is made, before any
 *  token), `onArtifact` on the `artifact` event (made, failed or "which one?"),
 *  which `done.artifact` repeats. */
export interface ChatArtifactHandlers {
  onArtifact?: (artifact: LoopTurnArtifact) => void;
  onArtifactMaking?: (making: LoopArtifactMaking) => void;
}
