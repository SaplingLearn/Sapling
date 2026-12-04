/**
 * "Sapling at a glance" (stage slot `trust`, variant b): a spec sheet, the
 * way hardware pages set their tech specs. Three groups of four rows; each
 * row is a short term, its value (the figure) and one plain line under it.
 *
 * Every value is something the code makes true today. Where each one is
 * enforced is written beside it (file:line, repo root), so a change there is
 * a change here. What is deliberately NOT here, and why:
 *   - "erased after 30 days": the purge (backend/services/account_purge.py)
 *     runs only behind the `account_purge` flag, which defaults off
 *     (backend/services/feature_flags.py:230-233) and no migration seeds it.
 *   - what moves mastery: a submitted quiz does (services/quiz/config.py:
 *     102-114), and so can the tutor (agents/tools/graph.py:345, registered
 *     on every mode at agents/chat_tutor.py:183). The sheet states the tiers
 *     only, never a cause.
 *   - flashcard review timing: there is no scheduler (`due_at` is None).
 *   - user counts, speeds, prices (the price is the ending's line).
 */

export interface Spec {
  /** The row's name: a word or two. */
  term: string;
  /** The value, set large: a few words or a number. */
  figure: string;
  /** One plain line under it. */
  note: string;
  /** Draw the mastery scale under the figure. */
  scale?: boolean;
}

export interface SpecGroup {
  id: string;
  heading: string;
  specs: readonly Spec[];
}

export const SPECS_LABEL = 'Specs';
export const SPECS_STATEMENT = 'Sapling at a glance.';
export const SPECS_SENTENCE = 'Every line is something the app does today.';

export const SPEC_GROUPS: readonly SpecGroup[] = [
  {
    id: 'reads',
    heading: 'What it reads',
    specs: [
      {
        // frontend/src/components/DocumentUploadModal.tsx:24-26 (MAX_FILES 5,
        // MAX_SIZE 100 MB, /\.(pdf|docx|pptx)$/). The backend binds the same
        // types and size per file: backend/routes/documents.py:108-111,
        // checked at :233-241. Five is the upload window's batch; the server
        // takes one file per request.
        term: 'Files',
        figure: 'PDF, Word, PowerPoint',
        note: 'Up to 100 MB each, five at a time.',
      },
      {
        // backend/agents/document.py:186-217 run_document_agents: classify
        // (kinds at agents/classifier.py:24-32), then summary + concepts in
        // parallel, then the concepts merge into the course graph
        // (_step_apply_graph, :214).
        term: 'Each file',
        figure: 'Sorted, summarised, mapped',
        note: 'Sapling reads what kind it is, summarises it and adds its concepts to your graph.',
      },
      {
        // Syllabus extraction runs when the file reads as a syllabus
        // (agents/document.py:206-208); a due date is set only when the
        // syllabus gives a concrete date (agents/syllabus_extraction.py:
        // 28-31, 73-76) and undated items are dropped before the save
        // (services/documents/persistence.py:329-331, saved at :342 with
        // source "syllabus").
        term: 'Syllabus',
        figure: 'Deadlines on your calendar',
        note: 'Only the dated ones. A “week 3” is left off, never guessed.',
      },
      {
        // backend/routes/calendar_connect.py:97 (connect), routes/calendar.py:
        // 356-395 /sync pushes every dated deadline not yet sent;
        // routes/calendar.py:309-348 /import lists Google events, shown for
        // 60 days (frontend/src/components/calendar/GoogleEventsModal.tsx:8,
        // screens/Calendar.tsx:154,167). Optional: nothing needs it.
        term: 'Google Calendar',
        figure: 'Optional sync',
        note: 'Sends your deadlines over and shows your next 60 days of events.',
      },
    ],
  },
  {
    id: 'teaches',
    heading: 'How it teaches',
    specs: [
      {
        // backend/agents/chat_tutor.py:121-151 (one prompt per mode), default
        // Socratic at :226; the app writes the third "Teach-back"
        // (frontend/src/components/screens/learn/TutorModeRow.tsx:15). The
        // shared preamble tells it to search the course's materials before it
        // explains a course topic (chat_tutor.py:86-90).
        term: 'Tutor',
        figure: 'Socratic, Expository, Teach-back',
        note: 'Three modes. It looks in your course files before it explains.',
      },
      {
        // backend/services/quiz/config.py:65 QUIZ_NUM_QUESTION_OPTIONS
        // (3, 5, 10) and :78 QUIZ_QUESTION_TYPES; the app's names for them,
        // "symbolic" shown as "Algebra":
        // frontend/src/components/quiz/home/QuizSettings.tsx:114.
        term: 'Quizzes',
        figure: '3, 5 or 10 questions',
        note: 'Multiple choice, short answer, numeric, algebra, or a mix.',
      },
      {
        // backend/config.py:394-411 get_mastery_tier: struggling from 0.10,
        // learning from 0.45, mastered from 0.75, unexplored below. Mirrored
        // by frontend/src/lib/graph/nodeStyle.ts:125-130 tierFor (pinned in
        // MASTERY_CUTS below and its test).
        term: 'Mastery',
        figure: 'Four tiers per concept',
        note: 'Struggling from 10%, learning from 45%, mastered from 75%.',
        scale: true,
      },
      {
        // backend/models/study_guide.py:40 ScopeKind (exam, assignment,
        // course). Room per section by tier: services/study_guides/plan.py:16
        // TIER_ROOM (struggling 5, learning 3, unexplored 3, mastered 1),
        // applied at :29 when the guide uses your history, the default
        // (models/study_guide.py:501) once you have scores
        // (services/study_guides/inputs.py:67).
        term: 'Study guides',
        figure: 'Five times the room',
        note: 'For a struggling concept, against a mastered one. For an exam, an assignment or the course.',
      },
    ],
  },
  {
    id: 'yours',
    heading: 'Your work and data',
    specs: [
      {
        // backend/agents/chat_tutor.py:60-73 _ACADEMIC_INTEGRITY ("never to do
        // the student's graded work ... ANALOGOUS worked examples"), in the
        // preamble every mode shares (:100). A rule the model is given, so
        // "built to", not "can't".
        term: 'Graded work',
        figure: 'Hints, not answers',
        note: 'The tutor is built to work the method on another example.',
      },
      {
        // backend/services/chunk_visibility.py:155-224 decide_visibility:
        // only `course_material` can join the class pool (:207-208); notes
        // and completed work are always private. Class intel off makes every
        // new upload private (visibility_for, :150-152; the switch is
        // user_settings.share_class_context, on unless set false, :109-120).
        term: 'Classmates',
        figure: 'Course material only',
        note: 'Your notes and finished work stay private. Class\u00a0intel off shares nothing new.',
      },
      {
        // backend/services/encryption.py:189-238 ENCRYPTED_COLUMNS: tutor
        // messages (:205), documents' summary and text (:213), notes (:214),
        // quiz questions and answers (:226-230), flashcards (:232). AES-GCM
        // (:73-74) with a 32-byte key (:92), i.e. AES-256.
        term: 'Encryption',
        figure: 'AES-256-GCM',
        note: 'Tutor chats, notes, your files’ text, quiz answers and flashcards.',
      },
      {
        // backend/services/profile/deletion.py:45-60: the account is hidden
        // at once (users.deleted_at) and the Google tokens and Gradescope
        // login are deleted (delete_credentials). Sign-in is refused from
        // then on (CLAUDE.md, services/auth). No erasure claim: see the top.
        term: 'Deleting',
        figure: 'Closed at once',
        note: 'Your Google and Gradescope logins are removed with it.',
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
