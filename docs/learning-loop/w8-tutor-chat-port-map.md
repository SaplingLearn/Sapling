# W8 — The chat-first Tutor: port map

**Status:** in #866: every screen, every artifact viewer and the backend behind them, behind `tutor_chat`
**Spec:** §13 A154 (the lesson artifacts and the mistake log)
**Design:** the Claude Design project "Sapling Learning Loop", page "Chat-first prototype": the
board `Chat.dc.html` (click-through) and `Artifacts.dc.html` (every artifact, laid out flat)

Maps the design onto production files and says where each artifact's data comes from. The flag's rollout entry is in [flag-rollout.md](flag-rollout.md#tutor_chat-tutor-redesign--client-visible).

## Principles carried from the design

- **One way in.** New session and the course page open on one message box. What the student
  types names the session (`topic`) and the check-in and the planner pick its concepts: prose
  never selects a goal's concepts (`models.LoopGoal`), so the box sets no goal. The
  suggestions under the box are the starts New session already offers (`intentsFor`:
  prepare for a milestone, continue, a concept, the whole course, a goal, just ask, review),
  so no new start path exists.
- **The tutor speaks in boxes**, in the UI face (`font-sans`), not on the page in the serif.
  `ChatPanel`'s `turnStyle="box"`; the student's own messages are unchanged.
- **Artifacts dock, they do not float.** The session panel's column becomes the artifacts
  pane: straight edge, pushes the chat over, full screen on demand. On the course page an
  artifact opens full screen (there is no chat beside it to keep).
- **Link, never copy.** An artifact is a view of something that already exists: the session's
  plan, the student's own flashcards and notes, their study guides, their quiz attempts and
  saved replies, the course's materials. Making flashcards adds to the student's set through
  the Flashcards generator; a study guide or a practice quiz opens in Study or Quiz. Nothing is
  stored twice. The four lesson artifacts are the one new thing stored (`tutor_artifacts`),
  because nothing else holds them.
- **Each kind shows only when there is something to show.** No artifact is invented to fill
  the pane; an empty pane says how to get one.
- **Drawn as the repo draws it.** Every viewer uses the study guide reader's block frame
  (`studyGuide/reader/blocks/blocks.module.css`: header bar, icon tile, kind, title, body,
  foot) and the Flashcards review's deck (segments, Forgot / Hard / Easy). No accent stripe on
  a left edge.
- **Say each thing once.** Home has no Courses, Recent sessions or Reviews cards (the sidebar
  has them); the course page has one start (the box, so the TopBar's Start a session goes),
  and a ready concept is a tile there, not a suggestion too.

## Screens

| Design | Production | Notes |
|---|---|---|
| Sidebar (Tutor, New session, search, Courses, Recents, Review) | `learn/tutor/TutorSidebar.tsx` (unchanged) | The design's sidebar is this one. |
| New session (centred greeting, box, suggestions) | `learn/chat/ChatHome.tsx` | Replaces `TutorHome` / `NewSessionV2` while on. |
| Course page (box first; Sessions, Artifacts; Ready to learn, Coming up, Materials) | `learn/chat/ChatCourse.tsx` | Replaces `CourseSlot`; reads `useCourseUpcoming`, `readyConcepts`. An artifact opens full screen in the page's place. |
| Session conversation | `chat/ChatPanel.tsx` `turnStyle="box"` | Turn content, check cards and verdicts unchanged. |
| Session panel → Artifacts pane | `learn/chat/artifacts/ArtifactPane.tsx` | In `SessionPanel`'s slot, 440px (`ARTIFACT_PANE_W`, which `useTutorLayout` makes room for); its close is the panel's Hide. Full screen hides the conversation (`tutor.module.css`), it stays mounted. Not on a phone, as the panel is not. |
| How LoopLearn mounts them | `learn/chat/ChatSlots.tsx` | `HomeSlot`, `CourseChatSlot`, `RailSlot` read the flag and render the old slot when off; `useChatShell` holds LoopLearn's own three changes (pane width, turn style, materials read in a session). |
| Concept tile (ring, level, percent) | `learn/chat/ConceptTile.tsx` | Tones from `masteryTone`, words from `tierWord`. |

## Artifacts

| Kind | Viewer | Data |
|---|---|---|
| Plan | `SessionViews.tsx` `PlanView` | the session's plan (`panelPlan`, cursor) and skills |
| Session summary | `SessionViews.tsx` `SummaryView` | where each planned concept started (`planStarting`) and is now, once wrapped up |
| Concept map | `SessionViews.tsx` `MapView` | `SessionMap` over the rail graph |
| Material | `SessionViews.tsx` `MaterialView` | the course's documents (`useTutorLists` materials); Learn starts a session on it |
| Flashcards | `StudyViews.tsx` `FlashcardsView` | `getFlashcards` (one deck per topic); `rateFlashcard` |
| Notes | `StudyViews.tsx` `NotesView` | `listNotes(courseId)`: title, summary, body |
| Study guide | `StudyViews.tsx` `GuideView` | `listGuides` (ready, this course): scope, section bars; opens in Study |
| Practice | `StudyViews.tsx` `PracticeView` | `listAttempts` on the course (in a session, the plan's concepts); opens Quiz |
| Saved | `StudyViews.tsx` `SavedView` | `saved_items`: this session's saved replies in a session, the course's on the course page |
| Mistake log | `StudyViews.tsx` `MistakesView` | `GET /api/learn/artifacts/{user}/mistakes`: wrong multiple-choice answers of finished quizzes (A154 b) |
| Worked example | `LessonViews.tsx` `ExampleView` | `tutor_artifacts`, made by `POST /api/learn/artifacts` (A154 a) |
| Step-through | `LessonViews.tsx` `TraceView` | the same |
| Diagram | `LessonViews.tsx` `DiagramView` | the same |
| Cheat sheet | `LessonViews.tsx` `SheetView` | the same; its traps draw on the mistake log |
| Make something | `MakeSomething.tsx` | flashcards (`generateFlashcards`) and the four lesson kinds; links to a new study guide, a practice quiz and Notes |

## The backend (A154)

- `routes/tutor_artifacts.py` at `/api/learn/artifacts`: list, make, delete, mistakes. 404 unless the
  loop and `tutor_chat` are on; `require_self` first. Making is crisis-screened (surface
  `tutor_artifact`) and rate-limited (`abuse_limits.TUTOR_ARTIFACT`).
- `services/tutor_artifacts/`: `generation` (guard, course, shelf, passages, run, guard, store),
  `store` (🔒 title, topic, content; `PER_COURSE_MAX` per course), `mistakes` (read-only).
- `agents/tutor_artifact.py`: one text agent on slot `tutor_artifact` (Claude Haiku, effort medium),
  one JSON object per kind, checked by `models/tutor_artifact.py` in its output validator and
  sent back once when it does not fit. Function-mode handler: `E2E_TUTOR_ARTIFACTS`.
- Migration `20261130225430_tutor_artifacts.sql` (bucket A, like `tutor_saved_items`). Wiped and
  bundled with the account; in the ciphertext oracle's manifest.
- The integrity guard (A125, surface `tutor_artifacts`) refuses a topic quoting an open check,
  withholds a made artifact stating one's key (not stored), and drops such a line from the mistake log.

## What it does not change

The loop's state machine, routes and evidence; the check card, hints and verdict; the wrap-up;
`session_v2` / `course_page_v2` / `new_session_v2` behaviour while `tutor_chat` is off.
