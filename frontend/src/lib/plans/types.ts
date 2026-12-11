/**
 * Plans: the wire contract between the Tutor's plan screens and the backend's
 * plan layer (docs/design/tutor-plans-ui.md; the backend spec is the "Tutor
 * plans: backend spec" doc). A plan is a goal worked through in a few
 * sessions: what it is for (an exam, an assignment, the whole course or the
 * student's own pick), its concepts, and its sessions.
 *
 * Mastery is never stored here: a concept's level is read off the course
 * graph (`GraphNode.skill`, lib/levels.ts), so a plan and the map never
 * disagree. The one exception is a finished plan's `readiness_end`, a
 * snapshot of the beliefs when it finished.
 *
 * Nothing here is "due": a session has a planned day, never a deadline, and a
 * day that passes without a session is just the next one still to do.
 */

/** What the plan is for. `exam` and `assignment` name a dated item from the
 *  course's syllabus (the study guides' scopes); `course` is everything in
 *  order; `custom` is the student's own pick of concepts. */
export type PlanTargetKind = "exam" | "assignment" | "course" | "custom";

export interface PlanTarget {
  kind: PlanTargetKind;
  /** The exam's or assignment's id; null for `course` and `custom`. */
  ref_id: string | null;
  /** "Midterm 1", "Problem set 5", "Whole course", "My own pick". */
  title: string;
  /** The exam's or assignment's day (ISO date, no time); null when it has none. */
  date: string | null;
  /** The concepts the item covers, as the syllabus links them (empty for `custom`). */
  concept_ids: string[];
}

export type PlanStatus = "active" | "finished" | "stopped";

/** `done`: its session ran and wrapped up. `next`: the first one not done.
 *  `upcoming`: any later one. */
export type PlanSessionState = "done" | "next" | "upcoming";

/** `learn`: teaches the session's concepts. `practice_exam`: mixed questions
 *  over its `concept_ids`, a sample of the plan (its weakest, spread across
 *  the learn sessions, as much as one session holds: backend
 *  `plan_split.practice_sample`); the last session, when the plan asks for one. */
export type PlanSessionKind = "learn" | "practice_exam";

export interface PlanSession {
  /** 1-based. */
  index: number;
  kind: PlanSessionKind;
  state: PlanSessionState;
  /** The planned day (ISO date), or null when the plan has no days. */
  date: string | null;
  /** The concepts this session is planned to cover, in order. The backend
   *  replans the sessions not yet done after each one ("each session adjusts"). */
  concept_ids: string[];
  /** Starts with a check-in (session 1, when the plan asks for one). */
  check_in: boolean;
  /** The tutor session that ran (or is running) it; null until started. */
  session_id: string | null;
  /** When it wrapped up (ISO timestamp); null until done. */
  finished_at: string | null;
}

export interface Plan {
  id: string;
  course_id: string;
  target: PlanTarget;
  status: PlanStatus;
  /** Every concept in the plan, in learning order (prerequisites first). */
  concept_ids: string[];
  /** Added because a picked concept builds on them ("Needed first"). A subset of concept_ids. */
  prerequisite_ids: string[];
  /** The student's note for the tutor ("Anything else?"); "" when none. */
  note: string;
  sessions: PlanSession[];
  /** Belief per concept when the plan was created (null: not started). "Where you start". */
  readiness_start: Record<string, number | null>;
  /** Belief per concept when it finished or stopped; null while active. */
  readiness_end: Record<string, number | null> | null;
  created_at: string;
  /** When it finished or was stopped; null while active. */
  ended_at: string | null;
}

/** GET /api/learn/plans?user_id&course_id? : every plan of the student's,
 *  active first (newest first), then ended (newest first). */
export interface PlanList {
  plans: Plan[];
}

/** GET /api/learn/plans/options?user_id&course_id : what New plan offers
 *  under "Studying for", and the pre-filled choices. */
export interface PlanOptions {
  /** Exams and assignments still ahead (soonest first), then Whole course and My own pick. */
  targets: PlanTarget[];
  /** The pre-selected target: the next exam, else the next assignment, else Whole course. */
  default_index: number;
  /** Pre-filled session settings. */
  defaults: { session_count: number; check_in: boolean; practice_exam: boolean };
  /** Allowed choices, as New plan's toggles show them. */
  session_counts: number[];
  /** The draft's bounds (models/plans.py), read here so New plan never
   *  mirrors them: picked concepts for any target but `custom` (and the
   *  dropped prerequisites a draft names), `custom`'s own pick, and the note. */
  concepts_max: number;
  custom_concepts_max: number;
  note_max: number;
}

/** POST /api/learn/plans (create) and POST /api/learn/plans/preview (the
 *  "Your plan" card; nothing is saved). */
export interface PlanDraft {
  course_id: string;
  target: Pick<PlanTarget, "kind" | "ref_id">;
  /** The concepts the student picked; the backend adds what they build on. */
  concept_ids: string[];
  /** Prerequisites the student dropped: never added (nor what only they lead to); never a picked one. Default empty. */
  excluded_ids?: string[];
  session_count: number;
  /** Chosen days (ISO dates), one per session; empty: the backend spreads
   *  them from today to the target's date (or every other day with no date). */
  dates: string[];
  check_in: boolean;
  practice_exam: boolean;
  /** At most `PlanOptions.note_max` characters. */
  note: string;
}

/** POST /api/learn/plans/preview: the plan the draft would make. */
export interface PlanPreview {
  concept_ids: string[];
  prerequisite_ids: string[];
  sessions: PlanSession[];
  readiness_start: Record<string, number | null>;
}

/** PATCH /api/learn/plans/{id}: edit an active plan, or stop it. */
export interface PlanPatch {
  concept_ids?: string[];
  session_count?: number;
  dates?: string[];
  note?: string;
  status?: "stopped";
}

/** POST /api/learn/plans/{id}/sessions/{index}/start : opens (or resumes) the
 *  tutor session for that plan session; the Tutor then shows it. */
export interface PlanSessionStart {
  session_id: string;
}
