# Tutor hierarchy: plan sessions, chats and the two sidebars (build plan)

Owner's calls, 2026-12-05 evening (these extend `tutor-plans-ui.md`; where they
conflict, this file wins):

1. **Plan sessions are the only way into the full learning system**: check-in,
   today's plan, graded checks, the session's progress. A plan session looks
   like boards 3, 4 and 5, with board 13's sidebar.
2. **Free chats stay, lighter.** No sessions, no progress, no phase stepper, no
   plan, no check-in. They keep the useful parts: "Check me on <concept>" asks a
   quick check in the conversation, and the answer counts toward that concept's
   skill like any other check (board 11). This reverses the old rule "a chat is
   never graded". Rule 2 of `tutor-plans-ui.md` (nothing is "due") still holds.
3. A chat starts on the student's own message: no canned greeting.
4. **The Tutor sidebar (board 11)** shows on the Tutor home, the course page
   (board 14), the Plans and New plan pages, and in chats: "Tutor" title and
   hide button; New plan (primary) and New chat; search; then **Courses** (dot,
   code, name), **Plans** (in-progress plans across courses: title, "CS 112 ·
   session 3 of 4", small progress marks; "All" opens Plans), **Chats** (recent
   chats across courses: title, "CS 112 · today"; "All"). Nothing else: no
   Recents of loop sessions, no Review row, no due counts.
5. **Inside a plan session the sidebar becomes the plan's own (board 13)**:
   "‹ Tutor" back; "Plan · CS 112", the plan's title, the exam date; Sessions with
   "Details" (opens Today's plan, board 2): each session (done ✓ / today ◉ /
   later ○) with its date and concepts; today's session opened as a raised box
   with its concept checklist (done ✓, current ◉, todo ○, ◐ while checking);
   the exam last; "2 of 6 concepts ready" and segmented progress at the foot.
   With an artifact open beside the session it folds to an icon rail (board 4).
6. Board 6's "no sidebar" is superseded by board 11 (a chat keeps the Tutor
   sidebar). Board 12 (sidebar nested by course) was rejected.
7. Phone layouts don't matter: keep today's phone drawer and actions working,
   build nothing new for phones.

Boards: `tutor-plans/` 3, 4, 5 (session, artifact fold, graded check), 11
(chat + Tutor sidebar), 13 (plan session sidebar), 14 (course page + Tutor
sidebar). Source HTML `hf-*.dc.html` plus a `*.png` render each.

## What exists (findings, verified 2026-12-05)

- A plain chat already exists on the backend: the `just_ask` origin
  (`backend/services/just_ask.py`) starts in `teach` with an empty plan, no
  check-in. Check me is refused with a 409 (`services/loop/next_check.py:58`,
  `grading.py:198`); teach turns pose no checks (`cursor.py:28`) and grade no
  replies (`turn.py:1597`); GET `/status` returns `ungraded: true`
  (`services/loop/sessions.py:96-98`). The frontend reaches it only from the
  home's "Just ask a question" pill (`startLoopSession(..., ask)`,
  `lib/api.ts:1365`).
- Every other start begins the loop with a check-in: the home's typed box and
  the course page's Ask box (`onType` → `startGuided({topic, typed})`,
  `LoopLearn.tsx`), "Learn X", "Prepare for X", the course page's concept
  tiles, material starts.
- **Bug:** `newSession({closeCurrent:true})` wraps up the session it leaves
  (`tutor/sessions.ts` `sessionToLeave`; with nothing on screen it picks the
  course's newest open session). Asking on the course page while a plan session
  is open closes that plan session, and the close marks it done in the plan.
- A plan session is known on the backend by `loop_state.plan_id` /
  `sessions.plan_id`; the frontend only finds out through `useSessionPlan`.
  Neither session list returns a kind.
- `LoopLearn.tsx` was decomposed into `frontend/src/lib/learn/` (the module map
  is in `docs/learning-loop/architecture.md` "Frontend"): new logic goes in the
  hook or pure module that owns that concern, not back into the screen.

## Session kinds

Every session row carries `kind`, derived on the backend from existing data
(no migration): `plan` (plan_id set), `chat` (`loop_state.origin == "just_ask"`,
or a legacy row with no loop state), `session` (any other loop session: old
plan-less loop sessions; they still resume, in the session layout with the
Tutor sidebar and no plan parts). Returned on the open-sessions entries, the
tutor session list rows, `/status`, and the resume entry.

## Where each start goes

- New chat, the home's message box, the course page's Ask box, notes' "Send to
  tutor", study-guide/quiz "Ask": a **chat** (`just_ask`), the typed text as the
  first message. Starting a chat never wraps up anything.
- New plan, "Prepare for <exam>", "Learn <concept>", the course page's concept
  tiles, the map's Learn, the Dashboard's Learn next: **New plan**, with that
  exam/concept picked ("My own pick" target for a concept).
- The Study hub's Ask Clov (`components/study/setup/clov.ts`; no Clov modal,
  owner 2026-12-11): Start plan opens **New plan** with the hub's exam picked
  (`?milestone=`), or with nothing picked when no exam is selected
  (`?course=…&view=new-plan`, `deepLink.ts::useNewPlanLink`); Start chat opens
  the course page (`?view=course`), whose Ask box starts the chat.
- A plan's Start / Continue session N: the plan session (`start_plan_session`).
- `sessionToLeave` only ever returns a `session`-kind session; never a plan
  session or a chat.

## Chat quick checks (backend)

In a `just_ask` chat, `Check me` takes a concept (`node_id`; the frontend offers
"Check me on <concept>" for the concept the chat is about: the concept tagged on
the latest tutor turn, else the course concept named in the chat). The backend
poses one check item for that concept from the existing check-item pool,
grades the student's reply with the same grader and records the mastery change
through the same path a plan's check uses (`apply_graph_update`), then the chat
carries on in `teach`. No probe, no plan, no session progress, no "1 of 2"; a
chat check offers a Hint and Skip. Anything the loop writes that assumes a plan
(cursor, planned concept list, session close summaries) must be untouched for a
chat.

"Check me on <concept>" shows only when that concept has a check to pose the
student (owner, 2026-12-06: no dead button; questions are still drafted ahead
of time, never in the session). Those concepts are their own read, `GET
/api/learn/loop/checkable?user_id=&session_id=` → `{checkable_node_ids: [...]}`
(`services/loop/quick_check.py::checkable_concepts` over
`services/loop/planning.py::_servable_nodes`: the activation's own pool and
test, for the whole course in a few reads). It is not on GET /status (owner,
2026-12-07): it was most of a chat's status time and grows with the course's
bank, and the composer waits on status. The session is read as status reads
it (require_self; a plan session, another student's or an unknown id lists
none, never a 404), and a failed read is the loop's 503. The client asks for
it after a chat's status lands (a resume, a reconcile) and once a new chat
opens; "Check me" stays hidden until it answers and stays hidden if it fails
(no error, no retry), and the chat itself never waits on it. A posed check
says `checks_left: false` when it was the concept's last, so the client stops
offering it. `no_check` remains only for a race (the last item withdrawn
between the `/checkable` read and the press): the chat says so once and the
button goes. The same filter keeps a plan
without a goal from proposing a concept with no check to pose; while no
concept in the course has any item yet, that plan is unfiltered and "Check me"
says the questions are being prepared.

## Owner's calls, 2026-12-05 late: one place for each thing

From a redundancy audit of every Tutor page (the sidebar navigates, the top bar
names where you are, the page body holds the content and its one main action):

- Small text actions are icon + words that only darken on hover
  (`tutor/SectionAction.tsx`, the app's `btn--link`), never a hover pill.
- Course page: no "See today's plan" (it was Start again), no "Edit plan", no
  head "+ New plan" (New plan lives in the sidebar and the empty plan card), no
  "All plans" / "All chats" (the sidebar's "All" links). The plan card keeps the
  concept tiles, readiness and the timeline; no session headline, no "Next" tag,
  no second readiness count in Concepts, and the exam date and length once each.
- New plan and Plans: no back bars and no "Describe it in a chat instead" (the
  sidebar is beside them); Plans' head has no "+ New plan". New plan states the
  exam date and the counts once.
- Plan session: the plan sidebar's heading alone names the plan (no matching
  chip in Today's plan, no "Plan · CS 112" eyebrow, no "Exam on" line, no "N
  concepts ·" count: the exam row and the foot say those). The top bar has no
  "<plan> · session n of N" title (screen-reader only) and no Plan pill while
  the sidebar is open; folded to the rail, it says "Session n of N". Its one
  way back is the sidebar's "‹ CS101" (the rail's back icon), not a bar crumb;
  chats and plan-less sessions keep the crumb. One check says "Graded" once.
  (Replaces "the top bar alone says <plan> · session n of N", same day.)
- Plan sidebar (board 13): the Tutor sidebar's width, not resizable (owner,
  2026-12-06; it was a keyboard splitter, width kept), folding to the rail,
  animated, while an artifact is open. Every session row opens something: a finished one its conversation,
  read-only (the bar says "session n of N" for it, "Back to session m" returns);
  today's is the live one; a later one shows its concepts with "Start session n
  now" (an early start; the server allows it).
- No notice box over the conversation. What the session has to say about
  itself (the pause, a topic offer, practice it is out of, the goal's standing,
  no or preparing questions, a materials outage) is a tutor turn, said once
  where it happened, with small actions while they apply: "Check for new
  questions" and "Quiz this concept" stay; "Course material" and the long
  explanation of what a blocked check means are gone.
- Check me / Explain it another way / Continue are quiet icon+text actions
  under the latest tutor turn, shown only when they apply; nothing over the
  composer (`loop-turn-actions`).
- One "Show sidebar" (the hide button's glyph), drawn once by the Tutor while
  its sidebar is hidden: pinned in the main column's top-left corner over the
  home, a course page, New plan and Plans, the same spot on each; at the
  leading edge of a session's bar. No page draws its own.
- Chat: no Artifacts button in the bar (its artifacts are cards in the chat); a
  quick check names its concept on the card and in "Counts toward" only.
- Kept on purpose: rename/delete on the sidebar's chat rows as well as the ⋯
  menu (the owner's call of 2026-12-01).
- Course page Concepts is about the course, never the plan: the five studied
  most recently, one link "All N in Study" in its head (no "Open the map", no
  "On <plan>" column). Materials is a text action like the others.
- Course page (later the same day): the head (name, then the course pill at the
  row's right end, always a course menu, even with one course) is the left
  column's, so Recent concepts (renamed from Concepts) and a new Course files
  list (five files; its "All" is the Library, gone while `hide_library` hides
  it) run from the top on the right; no Library button in the head; the plan
  card's title, length and next-session chip share one row; Artifacts show at
  most two rows of at most four.
- Plan sidebar (2026-12-06): no "Details" in its head or on the rail (it repeated the raised session's concepts; Today's plan stays in the pane's list and its card in the chat, superseding rule 5's "Details"); it opens 320px wide until dragged, and the Tutor sidebar and it trade places with the column's width easing and their lists cross-fading (none under reduced motion).
- New plan (2026-12-06): as wide as the course page (its gutter, a main column and a 320px aside, 380px on a wide page; one column under 64rem); the form is four numbered steps top to bottom (1 Studying for, 2 Concepts, 3 Sessions, 4 Anything else?), the concepts a grid of tiles per roadmap group across the column, Select all and the search in the Concepts head; "Your plan" is sticky beside them with the summary (title, counts, Where you start's squares without a legend, the dated sessions) and the create buttons at its foot; no subtitle, no "Tap a tile", "From your syllabus", "When you'll sit down with Clov" or "Updates as you choose". Later the same day: every selected tile drops on a tap, a prerequisite the plan added too, and stays dropped (the draft's `excluded_ids`; the scope adds neither it nor what only it leads to); Select all reads Clear all once everything is in; the session days are fixed small cells from the left with no box, the hint on the how many / how long row.
- Plan sidebar, switching sessions (2026-12-06): no "Sessions" heading (the list keeps "Sessions" as its screen-reader name); a click raises the row at once and the sidebar never falls back to the Tutor sidebar while the session loads (it did, beside an empty chat), a later preview is forgotten once the screen moves on, and a start that answers after another click or Back is dropped; the rows' concepts fold and open (`collapse`) and the conversation fades out and the next fades and rises in (`tutor/usePlanSwitch.ts`, `SessionFade.tsx`; none under reduced motion). The edge bar that once marked the open row is gone (owner, 2026-12-06: the expanded row is the open one).
