# Study list pages: build spec (Quizzes, Flashcards, Study guides)

Owner-approved. The new Study page (sidebar + green hero + concept list + tool boxes) is
already built on branch `feat/study-bento`
(see `frontend/src/components/study/StudyHub.tsx`, `StudySidebar.tsx`, `ReadinessHero.tsx`,
`ConceptList.tsx`, `StudyTools.tsx`, `tiles/`). This spec covers the three tool home pages,
which move INTO the same shell.

## Reference screens (pictures, read for layout, sizes and copy; build with the app's own tokens and components)

In this folder, and in Trov (SaplingLearn → artifacts → "Study redesign · ..."):

- `Study-page.png` (built already on this branch, for reference)
- `Quizzes-list.png`, `Flashcards-list.png`, `Guides-list.png` (this spec)
- `Guide-exam.png`, `Quiz-session.png`, `Quiz-results.png` (later, NOT in this PR)
- Sample data in the screens (CAS CS 111, Quiz 1, Problem Set 2, scores, dates) is illustration only.

## What changes, and what does not

- `/quiz` home (today `components/quizV2/launcher/QuizLauncher.tsx` via `QuizRoute.tsx`),
  `/flashcards` home (`components/screens/Flashcards.tsx` + `components/flashcards/home/`) and
  `/study/guide` home (`components/studyGuide/home/GuidesHome.tsx`) are REPLACED by the new list
  pages inside the Study shell.
- Everything that is the actual activity stays exactly as on main: the quiz session
  (`/quiz/session/[attemptId]`, QuizV2Session/Summary), the flashcard review/practice session,
  the study guide reader (`/study/guide/[guideId]`), set builder internals, import. Only their
  entry points (the home pages) change. Every existing way to START something must still work,
  including every query param the current homes accept (`?course=`, `?concept=`, `concepts=`,
  `start=1`, `?saved=1`, `?session=` redirect, `return=`, `from=` ...). Read the current homes
  and their tests to find them all, and keep them.
- **Quiz customisation must be fully supported**: the "Adjust" action opens the existing quiz
  setup UI, including the advanced options (`launcher/AdvancedPanel.tsx`, `useAdvancedForm.ts`,
  `ConceptPicker.tsx`, `ChoiceTiles.tsx`, `FilePickers.tsx`, `useTwin.ts` / Exam Twin, and
  whatever else QuizLauncher/StartCard exposes today). Reuse those components (in a `Dialog` or
  `ui/Sheet`), do not rebuild them. Nothing the launcher can configure today may be lost.
- Feature flags keep working exactly as now (`hide_quiz`, `hide_study`, nav aliases in
  `lib/navFeatures.ts`, `lib/toolHrefs.ts` STUDY_TOOL_PATHS), and the onboarding tours in
  `components/tour/tours.ts` must still find their targets (keep or move the `data-testid`s the
  tours use for these pages; update tours.ts + its tests if a target moves).

## The shell (shared by all four Study pages)

Left: the same `StudySidebar` as the Study page (title "Study", course picker, All concepts,
Exams, Quizzes and homework, add/edit dates, daily goal). On a list page "All concepts" is the
selected row. Picking another row (an exam) navigates to the Study page with that exam selected
(add a `?exam=` param to `/study` if one does not exist, and make the hub read it). The course
picker on a list page switches the list page's course (`?course=`).

Main column header (no page tabs, no switcher, no breadcrumb): a back chevron button to the LEFT
of the page title, going to the Study page for the same course (`studyHref(course)`), then the
title (h-serif ~30px), then a muted meta line ("CAS CS 111 · 3 taken").

Extract whatever is needed so the Study hub and the three list pages share one shell component
(e.g. `components/study/shell/StudyShell.tsx` taking `sidebar` props + children), without
changing how the Study page renders.

## The list-page template (Quizzes and Flashcards mirror each other exactly)

1. Header (above).
2. A row of two: the **green next-action block** (same look as the Study page hero: `sidenav-bg`
   fill, white text, radius lg; tool glyph square, kicker line, ~26px serif title, one sentence,
   concept chips, primary white button + secondary dark-wash button) and a **chart tile** (panel,
   label, small bar chart, one footnote line).
3. A **list** section: label + sort, rows with a 40px ring badge on the left, two-line name and
   meta, a status chip, and a link on the right; ends with a dashed "add" row.

### Quizzes (`/quiz` home)
- Green block: the quiz plan's proposal (whatever QuizLauncher/StartCard proposes today) titled
  like "Practice <course>", the concepts it covers as chips (max 3 + "+N more"), primary
  "Start quiz" (starts exactly what the launcher's start does), secondary "Adjust" (opens the
  full existing setup incl. advanced options; Start from inside it).
- Chart tile "Your scores": the last few finished quizzes' scores as bars (from quiz history:
  `lib/quizV2/history`, attempts), footnote with the average and its direction.
- List "Past quizzes": history rows, score ring, concept and date, mastery-change chip
  (green up / red down), "Review answers" to the session summary. Dashed row
  "Build a quiz from chosen concepts" opens the setup on its concept picker.
- Keep the resume card for a half-finished quiz (QuizV2ResumeRail or the launcher's equivalent)
  somewhere visible, e.g. above the list.

### Flashcards (`/flashcards` home)
Laid out as Study guides is (below), from the same pieces, so a growing number of sets stays easy
to look through. (Until 2026-12 the sets were rows, with a chart tile beside the green block, a
"Make cards" prompt and a separate builder page.)
- Green block across the row, split in two: left = "<n> card(s) to review", about how long, the
  week's reviews in one line, primary "Review cards" (or "Practice cards" with nothing due),
  secondary "New flashcard set". Right = up to three concepts with cards due (with none due, the
  least ready ones), each with its mastery ring.
- "Your sets": "All of <course>", then every saved set, as cards in the guides' grid
  (`flashcards/home/SetCard.tsx`): when it changed, its concepts by level and the one to start
  with, cards / concepts / due / minutes, what it is for, its class. The card practices the set;
  its menu mixes, edits, renames and deletes. Then a dashed "New flashcard set" tile. Search (name,
  exam or concept), sort and Due on the heading's right.
- "Other courses": the sets of the student's other courses, same cards. Practicing one moves the
  page to its course.
- One dialog makes and edits every set (`flashcards/home/NewSetModal.tsx`), the twin of
  `NewGuideModal`: Class, Studying for (an exam or the whole course, which suggests the concepts),
  Describe it, Concepts, New cards per concept, Order, Only what's due, Set name; on the right what
  the set holds; "Save for later" and "Make flashcards" at the foot.
- Import stays a header button.

### Study guides (`/study/guide` home)
- Green block spans the row and splits in two inside: left = the next exam (from the course's
  dated assessments) that has no guide yet: "<Exam> has no guide", date sentence, primary
  "Make a guide" (opens the existing NewGuideModal pre-filled for that exam), secondary
  "Choose what it covers" (NewGuideModal unfilled). Right half = "It would start with": the 3
  weakest concepts in scope with their level/score (from data the page has or can get from
  existing lib calls), then "+N concepts". If every exam has a guide, the block offers a guide for
  the whole course instead.
- "Your guides": this course's guides as the EXISTING `GuideCard` component from main, in a grid,
  plus a dashed "New study guide" tile; search / sort / Saved from the existing `GuidesToolbar`.
- "Other courses": the student's guides in other courses, same cards.

## Rules (all agents)

- Read `frontend/CLAUDE.md` first. Tailwind token classes only; no hex; no literal style objects;
  no new global classes or CSS modules; reuse `src/components/ui/*` and existing pieces.
- No backend changes. No new API endpoints. New client calls only to existing `src/lib` functions.
- Real data only. Sentence case, no emoji. Accessible: real buttons/links, labelled sections,
  `aria-current` on the selected sidebar row, headings in order (h1 "Study" in the sidebar).
- Delete what the new pages replace once nothing uses it; update or replace its tests.
- Verify in `frontend/`: `npm run typecheck`, `npm run lint`, `npx vitest run` on every folder you
  touched plus `src/components/tour`, and `npm run complexity`, `npm run max-lines`,
  `npm run hardcode`. Fix what you break.
- Commit in small clear commits.
- Quiz v2: `docs/design/quiz-v2-build.md` is the only instruction document for anything under
  `frontend/src/components/quizV2/` (repo CLAUDE.md). Read it before changing the quiz home.
