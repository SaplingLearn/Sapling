/**
 * The spec sheet (stage slot `trust`, variant b): the fine print, set the
 * way hardware pages set their tech specs. Two groups; each row is a short
 * term, its value (the figure) and at most one plain line, and three rows
 * show the thing itself: the mastery scale, and the app's own Class intel
 * switch and profile-visibility select at their default values.
 *
 * Every value is something the code makes true. Each row carries `sources`:
 * a file (repo root) and text that must still be in it, which the test
 * reads, so a change there fails here. Lines in the comments are as of
 * 2026-12-04.
 *
 * Kept off the sheet, and why:
 *   - what the loop above and the FAQ below already show (the graph, the
 *     tutor's modes, hints not answers, grounding in your files, weak topics
 *     getting the most room, AES-256, notes private);
 *   - "erased after 30 days": the purge is behind `account_purge`, default
 *     off (backend/services/feature_flags.py:230-233);
 *   - flashcard review timing: there is no scheduler (`due_at` is None);
 *   - counts, speeds, prices (the price is the ending's line).
 */

export interface Source {
  /** Repo-root path. */
  file: string;
  /** Text that must be in the file for the row to hold. */
  has: string;
}

/** The thing a row shows beside its words. */
export type SpecShows = 'mastery-scale' | 'class-intel' | 'profile-visibility';

export interface Spec {
  /** The row's name: a word or two. */
  term: string;
  /** The value, set large. */
  figure: string;
  /** At most one plain line under it. */
  note?: string;
  shows?: SpecShows;
  sources: readonly Source[];
}

export interface SpecGroup {
  id: string;
  heading: string;
  specs: readonly Spec[];
}

export const SPECS_LABEL = 'Specs';
export const SPECS_STATEMENT = 'The fine print, up front.';
export const SPECS_SENTENCE = 'What it reads, what it tracks, and who sees your work.';

export const SPEC_GROUPS: readonly SpecGroup[] = [
  {
    id: 'reads',
    heading: 'Files and quizzes',
    specs: [
      {
        // backend/routes/documents.py:108-111 (100 MB; .pdf .docx .pptx,
        // checked at :233-241); the upload windows match
        // (frontend/src/components/DocumentUploadModal.tsx:24-26).
        term: 'Files',
        figure: 'PDF, DOCX, PPTX',
        note: 'Up to 100 MB each.',
        sources: [
          { file: 'backend/routes/documents.py', has: 'MAX_FILE_SIZE = 100 * 1024 * 1024' },
          { file: 'backend/routes/documents.py', has: 'ALLOWED_EXTENSIONS = {".pdf", ".docx", ".pptx"}' },
        ],
      },
      {
        // Extraction runs for a file read as a syllabus
        // (backend/agents/document.py:206-208); items without a date are
        // dropped before the save (services/documents/persistence.py:329-331),
        // the rest saved as the calendar's syllabus items (:342).
        term: 'Syllabus',
        figure: 'Deadlines on your calendar',
        note: 'Only items with a date are added.',
        sources: [
          { file: 'backend/agents/document.py', has: 'if classification.is_syllabus:' },
          { file: 'backend/services/documents/persistence.py', has: 'if a.due_date is None:' },
          { file: 'backend/services/documents/persistence.py', has: 'save_assignments_to_db(user_id, legacy, source="syllabus")' },
        ],
      },
      {
        // backend/services/quiz/config.py:65 (3, 5, 10) and :78 the types;
        // "symbolic" is shown as "Algebra"
        // (frontend/src/components/quiz/home/QuizSettings.tsx:114).
        term: 'Quizzes',
        figure: '3, 5 or 10 questions',
        note: 'Multiple choice, short answer, numeric or algebra.',
        sources: [
          { file: 'backend/services/quiz/config.py', has: 'QUIZ_NUM_QUESTION_OPTIONS = (3, 5, 10)' },
          { file: 'backend/services/quiz/config.py', has: '"multiple_choice", "short_answer", "numeric", "symbolic"' },
          { file: 'frontend/src/components/quiz/home/QuizSettings.tsx', has: 'symbolic: "Algebra"' },
        ],
      },
      {
        // Tiers: backend/config.py:394-411 (struggling 0.10, learning 0.45,
        // mastered 0.75). What moves it: a submitted quiz
        // (services/quiz/config.py:102-114, mastery_after) and the tutor's
        // update_mastery_tool (agents/tools/graph.py:345), registered on
        // every mode (agents/chat_tutor.py:183).
        term: 'Mastery',
        figure: 'Four tiers per concept',
        note: 'Quizzes move it; so can the tutor.',
        shows: 'mastery-scale',
        sources: [
          { file: 'backend/config.py', has: 'MASTERY_MASTERED_MIN = 0.75' },
          { file: 'backend/config.py', has: 'MASTERY_LEARNING_MIN = 0.45' },
          { file: 'backend/config.py', has: 'MASTERY_STRUGGLING_MIN = 0.1' },
          { file: 'backend/services/quiz/config.py', has: 'def mastery_after(' },
          { file: 'backend/agents/chat_tutor.py', has: '        update_mastery_tool,' },
        ],
      },
    ],
  },
  {
    id: 'sees',
    heading: 'Who sees what',
    specs: [
      {
        // On unless set false (services/chunk_visibility.py:109-120). On: a
        // file that reads as course material joins the class's shared pool
        // (decide_visibility :155-224; only `course_material`, :207-208).
        // Off: new uploads go private (:150-152), the uploads already shared
        // are withdrawn (routes/profile.py:377-382 ->
        // resync_user_chunk_visibility, chunk_visibility.py:469), and your
        // graph and quiz data leave the class aggregates
        // (services/course_context_service.py:63-90, refreshed at
        // routes/profile.py:370-376).
        term: 'Class intel',
        figure: 'Course slides help your class',
        note: 'On by default. Off withdraws your uploads and mastery.',
        shows: 'class-intel',
        sources: [
          { file: 'backend/services/chunk_visibility.py', has: 'return rows[0].get("share_class_context") is not False' },
          { file: 'backend/services/chunk_visibility.py', has: 'if shareability != COURSE_MATERIAL:' },
          { file: 'backend/routes/profile.py', has: 'background_tasks.add_task(resync_user_chunk_visibility, user_id)' },
          { file: 'backend/services/course_context_service.py', has: 'def _filter_shared_context_users(' },
        ],
      },
      {
        // DEFAULT 'public' (backend/db/migrations/0005_profile_settings.sql:19;
        // 'school' added by 0031). A public profile shows name, year, majors,
        // minors, bio, location, achievements and stats to any signed-in
        // user (services/profile/public.py:39-45, 88-99). The setting:
        // frontend/src/components/screens/Settings.tsx:496.
        term: 'Your profile',
        figure: 'Public by default',
        note: 'Set it to school or private in Settings.',
        shows: 'profile-visibility',
        sources: [
          { file: 'backend/db/migrations/0005_profile_settings.sql', has: "profile_visibility TEXT DEFAULT 'public'" },
          { file: 'backend/db/migrations/0031_profile_visibility_school.sql', has: "CHECK (profile_visibility IN ('public', 'school', 'private'))" },
          { file: 'backend/services/profile/public.py', has: 'visibility = settings.get("profile_visibility") or "public"' },
          { file: 'frontend/src/components/screens/Settings.tsx', has: '["Profile visibility", "profile_visibility", ["public", "school", "private"]]' },
        ],
      },
      {
        // backend/services/social/overview.py:36 (_require_member) and
        // :49-58 (every member's graph).
        term: 'Study rooms',
        figure: 'Members see your graph',
        note: 'Only in rooms you join.',
        sources: [
          { file: 'backend/services/social/overview.py', has: '_require_member(room_id, viewer_id)' },
          { file: 'backend/services/social/overview.py', has: '"graph": get_graph(uid),' },
        ],
      },
    ],
  },
];

/** Where each mastery tier begins, in percent (backend/config.py:394-396). */
export const MASTERY_CUTS = [
  { tier: 'unexplored', from: 0 },
  { tier: 'struggling', from: 10 },
  { tier: 'learning', from: 45 },
  { tier: 'mastered', from: 75 },
] as const;

export type CutTier = (typeof MASTERY_CUTS)[number]['tier'];

/** The scale's words, for a reader who cannot see it. */
export const MASTERY_SCALE_LABEL =
  'Mastery from 0 to 100%: unexplored below 10%, struggling from 10%, learning from 45%, mastered from 75%.';

/** The two settings as the app draws them, at their defaults. */
export const CLASS_INTEL_DEFAULT = true;
export const PROFILE_VISIBILITY_DEFAULT = 'public';
export const PROFILE_VISIBILITY_OPTIONS = ['public', 'school', 'private'] as const;
