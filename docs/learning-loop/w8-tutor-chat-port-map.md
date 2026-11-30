# W8 — The chat-first Tutor: port map

**Status:** first PR (this one): every screen and every artifact viewer, behind `tutor_chat`
**Branch:** `feat/tutor-chat-shell`, stacked on `feat/learning-loop-reland` (#866)
**Design:** the Claude Design project "Sapling Learning Loop", page "Chat-first prototype": the
board `Chat.dc.html` (click-through) and `Artifacts.dc.html` (every artifact, laid out flat)

Maps the design onto production files, says where each artifact's data comes from, and names
what the next PRs build. The flag's rollout entry is in [flag-rollout.md](flag-rollout.md#tutor_chat-tutor-redesign--client-visible).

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
  plan, the student's own flashcards and notes, their study guides, their quiz attempts, the
  course's materials. Making flashcards adds to the student's set through the Flashcards
  generator; a study guide or a practice quiz opens in Study or Quiz. Nothing is stored twice.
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

| Kind | Viewer | Data in this PR | Next |
|---|---|---|---|
| Plan | `SessionViews.tsx` `PlanView` | the session's plan (`panelPlan`, cursor) and skills | — |
| Session summary | `PlanView` (`summary`) | where each planned concept started (`planStarting`) and is now | — |
| Concept map | `SessionViews.tsx` `MapView` | `SessionMap` over the rail graph | — |
| Material | `SessionViews.tsx` `MaterialView` | the course's documents (`useTutorLists` materials) | sections per file need a read |
| Flashcards | `StudyViews.tsx` `FlashcardsView` | `getFlashcards` (the course's topics); `rateFlashcard` | — |
| Notes | `StudyViews.tsx` `NotesView` | `listNotes(courseId)`: title, summary, body | — |
| Study guide | `StudyViews.tsx` `GuideView` | `listGuides` for the course: title, scope, section bars; opens in Study | the reader in the pane |
| Practice set | `StudyViews.tsx` `PracticeView` | `listAttempts` on the course: score, skill before → after; opens Quiz | — |
| Mistake log | `StudyViews.tsx` `MistakesView` | none yet: the quiz has no results review (gap G5) | a missed-items read (quiz G5 + loop verdicts) |
| Worked example | `LessonViews.tsx` `ExampleView` | none yet | an agent slot (spec row first) |
| Step-through | `LessonViews.tsx` `TraceView` | none yet | an agent slot or code-run frames |
| Diagram | `LessonViews.tsx` `DiagramView` | none yet | the W4 visual pipeline (`w4-visual-pipeline-spike.md`) |
| Cheat sheet | `LessonViews.tsx` `SheetView` | none yet | an agent slot over the guide's takeaways |
| Make something (set-up) | `ArtifactPane.tsx` `MakeSomething` | `generateFlashcards` (topic from the plan, count); links to a new study guide, a practice quiz and Notes | other kinds as they get data |

In a session, practice lists only attempts on the plan's concepts. The five "none yet" viewers take the typed shapes in `learn/chat/artifacts/model.ts`, are
rendered in their tests from fixtures, and are listed nowhere until a source fills them. An
agent that fills one is a loop change: it follows [contributing.md](contributing.md) §1–§6
(spec row, flag, slot wiring, function-mode handler, leak check).

## What this PR does not change

The loop's state machine, routes and evidence; the check card, hints and verdict; the wrap-up;
`session_v2` / `course_page_v2` / `new_session_v2` behaviour while `tutor_chat` is off.
