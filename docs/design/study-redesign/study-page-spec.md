# Study page ("Direction A"): build spec

Owner-approved design, 2026-12-11. It replaces the "2b" bento (the three Study
tools boxes under the hero), which is superseded; `Study-page.png` in this
folder is that older layout. Build with the app's own components and Tailwind
token classes (frontend/CLAUDE.md). Sample data in the boards (course names,
numbers) is illustration only: wire real data.

Rule for the port: the design sets the look, layout and proportions; today's
behaviour, states, gates, testids and deep links stay unless a decision below
says otherwise.

## Layout (`frontend/src/components/study/StudyHub.tsx`)

Inside the app shell and the Study sidebar (course picker, "All concepts",
Exams, Quizzes and homework, Add an exam or quiz, the Daily goal in its foot),
top to bottom:

1. **Green hero**: readiness for the selected exam ("3 of 7 ready"), the pace
   / exam-day forecast (`GET /api/study/{u}/readiness`
   `readiness_on_exam_day`), and ONE "Do this next" with a Start button. Start
   is a quiz on the focus concept (today's focus-quiz link); "learn it with
   Clov" and "flashcards" are text links beside it.
2. **Pick up where you left off**: up to three equal link cards (a quiz in
   progress, a guide in progress, the last Clov chat), each with the tool's
   icon, a title, a small progress bar and an arrow; the whole card is the
   link.
3. **Two columns**, whose bottoms line up:
   - LEFT: the concept list (units, rings, Needed first / Unlocks, the
     prerequisite mark, the "..." menu). Its bottom is a grey bar for the
     selected concept (ring, name, state line, "Open in graph"). The list
     scrolls inside its column.
   - RIGHT: "Or study your own way": four big radio cards (Quiz, Flashcards,
     Study guide, Ask Clov: icon, check, title, purpose line, status line;
     real `role="radiogroup"` / `role="radio"` semantics) and under them ONE
     bar: the picked tool's name, its settings as chips, a Change link, and
     one full-width Start whose label follows the pick.

The page fits 1440x900. Tool cards stay 2x2 down to 520px; the pick-up row
stays three across, stacking under 1180px; the whole page stacks around
1100px.

## The tools (`frontend/src/components/study/setup/`)

The hub renders the cards and the bar only through `StudyToolSetup`
(`setup/types.ts`): title, purpose, defaults, normalize, chips, startLabel, a
`useStart` hook, and either a `Dialog` (the Change modal, a `StudyModal`) or a
`changeHref`. The settings a student last chose are kept per student, course
and tool in browser storage (`setup/toolSettings.ts`); Start always runs with
them, or with the tool's defaults. One module per tool: `quiz.tsx`
(custom mix from the quiz config's question types), `cards.tsx`, `guide.tsx`,
`clov.ts`; `index.ts` is the registry (`STUDY_TOOLS`).

### Ask Clov (`setup/clov.ts`)

Clov is the Tutor, and the hub builds none of it again: there is no Clov
modal (owner, 2026-12-11). `Dialog` is null; Start and Change are links onto
the Tutor's own pages, which keep every rule they have: one active plan per
course (New plan's 409 "Open it"), the crisis-support card, the AI-plan pause,
the concept search, Select all and tap-to-pick days.

- Settings: `mode` `"plan" | "chat"`. Default: a plan when an exam is
  selected (a plan records the exam it is for), a chat for the whole course.
- Chips: "New plan" + the exam (or the course), or "New chat" + the course (a
  chat belongs to no exam).
- Start ("Start plan" / "Start chat"), through the hub's `onNavigate`:
  - plan: New plan for the course with the exam picked under "Studying for"
    (`/learn?course=…&milestone=…`, the calendar's Prepare link); with no
    exam, New plan with nothing picked (`/learn?course=…&view=new-plan`).
  - chat: the course's page in the Tutor (`/learn?course=…&view=course`),
    whose Ask box starts a `just_ask` chat and whose Chats list holds the
    earlier ones. A chat starts on the student's own first message, so the
    hub cannot start it for them.
- Change: New plan for the exam (`clovSetup.changeHref`).
- "Learn with Clov" on a concept (the row menu, the hero's text link):
  `clovPlanHref({ courseId, conceptId, conceptName })`, New plan with the
  concept as My own pick, the route every Learn link in the app takes.
- Status line: `useClovActivity` + `clovStatusLine` (`setup/clovActivity.ts`),
  from the reads the Tutor already makes. A plan's sessions count per exam
  ("2 Clov sessions on Midterm 1", "Plan made for Midterm 1", "No plan for
  Midterm 1 yet"); chats count per COURSE ("3 chats in CS101"), because a
  `just_ask` chat records no exam. The same read gives the last chat for
  "Pick up where you left off" (`lastChat`, `/learn?resume=`).
- Gate: Ask Clov and every hub link into the Tutor hide under `hide_tutor`
  (`clovShown(flags, ready)`; the flag is frontend-only, the backend does not
  enforce it).

## Decisions (owner)

- Daily goal stays the minutes goal (week chart, presets dialog, API),
  restyled for the sidebar foot.
- Session length stays out (removed 2026-12-06; tests pin its absence). A
  concepts-based daily goal stays out.
- Copy: nothing is "due" and dates are never countdowns ("5 to review", "Exam
  Thu Jul 9", not "5 due", "9 days").

## Testids

New ids take the `study-` prefix (docs/frontend-testids.md "Study hub"): the
tool card `study-tool-{id}`, the bar `study-tool-bar`, its Start
`study-tool-start`, its Change `study-tool-change`, a setup dialog
`study-setup-{id}` (`id`: `quiz`, `cards`, `guide`, `clov`; Ask Clov has no
dialog). Every id the hub had keeps its element or moves to the equivalent
one.
