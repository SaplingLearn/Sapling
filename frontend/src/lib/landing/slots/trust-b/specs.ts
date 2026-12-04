/**
 * "Sapling at a glance" (stage slot `trust`, variant b): a spec sheet, the
 * way hardware pages set their tech specs. Three groups of three rows; each
 * row is a short term, its value (the figure) and at most one plain line.
 *
 * Every value is something the code makes true. Each row carries its
 * `sources`: a file (repo root) and a piece of text that must still be in
 * it, which the test reads, so a change there fails here. The comments give
 * the lines as of 2026-12-04.
 *
 * Kept off the sheet, and why:
 *   - anything the FAQ just below already says (hints not answers, grounded
 *     in your files, weak topics get the most room, AES-256, notes private);
 *   - "erased after 30 days": the purge is behind the `account_purge` flag,
 *     default off (backend/services/feature_flags.py:230-233);
 *   - what moves mastery: a submitted quiz does (services/quiz/config.py:
 *     102-114), and so can the tutor (agents/tools/graph.py:345, registered
 *     on every mode, agents/chat_tutor.py:183). The sheet names tiers only;
 *   - flashcard review timing: there is no scheduler (`due_at` is None);
 *   - counts, speeds, prices (the price is the ending's line).
 */

export interface Source {
  /** Repo-root path. */
  file: string;
  /** Text that must be in the file for the row to hold. */
  has: string;
}

export interface Spec {
  /** The row's name: a word or two. */
  term: string;
  /** The value, set large. */
  figure: string;
  /** At most one plain line under it. */
  note?: string;
  /** Draw the mastery scale under the figure. */
  scale?: boolean;
  sources: readonly Source[];
}

export interface SpecGroup {
  id: string;
  heading: string;
  specs: readonly Spec[];
}

export const SPECS_LABEL = 'Specs';
export const SPECS_STATEMENT = 'Sapling at a glance.';
export const SPECS_SENTENCE = 'What it reads, how it teaches, and who sees your work.';

export const SPEC_GROUPS: readonly SpecGroup[] = [
  {
    id: 'reads',
    heading: 'What it reads',
    specs: [
      {
        // backend/routes/documents.py:108-111 (100 MB; .pdf .docx .pptx,
        // checked at :233-241); the upload windows match
        // (frontend/src/components/DocumentUploadModal.tsx:24-26). No batch
        // cap: the Library uploader queues any number of files.
        term: 'Files',
        figure: 'PDF, DOCX, PPTX',
        note: 'Up to 100 MB each.',
        sources: [
          { file: 'backend/routes/documents.py', has: 'MAX_FILE_SIZE = 100 * 1024 * 1024' },
          { file: 'backend/routes/documents.py', has: 'ALLOWED_EXTENSIONS = {".pdf", ".docx", ".pptx"}' },
        ],
      },
      {
        // backend/agents/document.py:186-217 run_document_agents: classify
        // (kinds at agents/classifier.py:24-32), then summary and concepts,
        // then the concepts merge into the course graph (:214).
        term: 'Each file',
        figure: 'Summarized and mapped',
        note: 'Sorted by kind, its concepts added to your graph.',
        sources: [
          { file: 'backend/agents/document.py', has: 'summary_task = _step_summary(text, deps)' },
          { file: 'backend/agents/document.py', has: 'merged = await _step_apply_graph(' },
          { file: 'backend/agents/classifier.py', has: 'DocumentCategory = Literal[' },
        ],
      },
      {
        // Syllabus extraction runs for a file read as a syllabus
        // (agents/document.py:206-208); items without a date are dropped
        // before the save (services/documents/persistence.py:329-331), the
        // rest saved with source "syllabus" (:342).
        term: 'Syllabus',
        figure: 'Deadlines on your calendar',
        note: 'Only items with a date are added.',
        sources: [
          { file: 'backend/agents/document.py', has: 'if classification.is_syllabus:' },
          { file: 'backend/services/documents/persistence.py', has: 'if a.due_date is None:' },
          { file: 'backend/services/documents/persistence.py', has: 'save_assignments_to_db(user_id, legacy, source="syllabus")' },
        ],
      },
    ],
  },
  {
    id: 'teaches',
    heading: 'How it teaches',
    specs: [
      {
        // backend/agents/chat_tutor.py:121-151 (one prompt per mode); the app
        // writes the third "Teach-back" (frontend/src/components/screens/
        // learn/TutorModeRow.tsx:15). Switching mid-session:
        // backend/services/tutor/sessions.py:369-394 mode_switch.
        term: 'Tutor',
        figure: 'Socratic, Expository, Teach-back',
        note: 'Switch modes mid-session.',
        sources: [
          { file: 'backend/agents/chat_tutor.py', has: '"teachback": _TEACHBACK_PROMPT' },
          { file: 'frontend/src/components/screens/learn/TutorModeRow.tsx', has: 'name: "Teach-back"' },
          { file: 'backend/services/tutor/sessions.py', has: 'async def mode_switch(' },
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
        // backend/config.py:394-411 get_mastery_tier: struggling from 0.10,
        // learning from 0.45, mastered from 0.75, unexplored below. The scale
        // under the figure carries the numbers (MASTERY_CUTS, pinned to the
        // frontend's tierFor by the test).
        term: 'Mastery',
        figure: 'Struggling, learning, mastered',
        scale: true,
        sources: [
          { file: 'backend/config.py', has: 'MASTERY_MASTERED_MIN = 0.75' },
          { file: 'backend/config.py', has: 'MASTERY_LEARNING_MIN = 0.45' },
          { file: 'backend/config.py', has: 'MASTERY_STRUGGLING_MIN = 0.1' },
        ],
      },
    ],
  },
  {
    id: 'sees',
    heading: 'Who sees what',
    specs: [
      {
        // The switch is user_settings.share_class_context, on unless set false
        // (services/chunk_visibility.py:109-120). Off: new uploads are indexed
        // private (visibility_for, :150-152) and your graph and quiz data are
        // left out of the class aggregates (services/course_context_service.py:
        // 63-90 _filter_shared_context_users, applied at every refresh,
        // :272; turning the switch off refreshes them, routes/profile.py:
        // 370-382).
        term: 'Class intel',
        figure: 'On by default',
        note: 'Off keeps new uploads and your scores out of class-wide stats.',
        sources: [
          { file: 'backend/services/chunk_visibility.py', has: 'return rows[0].get("share_class_context") is not False' },
          { file: 'backend/services/chunk_visibility.py', has: 'return SHARED if shares_class_context(user_id) else PRIVATE' },
          { file: 'backend/services/course_context_service.py', has: 'def _filter_shared_context_users(' },
        ],
      },
      {
        // backend/services/social/overview.py:36-58 room_overview: a member
        // only (_require_member), and every member's graph is in it.
        term: 'Study rooms',
        figure: 'Members see your graph',
        note: 'Only in rooms you join.',
        sources: [
          { file: 'backend/services/social/overview.py', has: '_require_member(room_id, viewer_id)' },
          { file: 'backend/services/social/overview.py', has: '"graph": get_graph(uid),' },
        ],
      },
      {
        // backend/services/social/directory.py:60-122: students at your school
        // see your name, streak and courses (:74, :119-122), no mastery; a
        // private profile is left out (:20-40, Settings' "Profile
        // visibility").
        term: 'Your school',
        figure: 'Name, streak, courses',
        note: 'A private profile keeps you out of the directory.',
        sources: [
          { file: 'backend/services/social/directory.py', has: 'name, streak, course names' },
          { file: 'backend/services/social/directory.py', has: 'if s.get("profile_visibility") == "private"' },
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
  'Mastery from 0 to 100%: unexplored below 10, struggling from 10, learning from 45, mastered from 75.';
