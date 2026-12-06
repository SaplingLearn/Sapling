# Tutor plans: building the design (criteria)

The owner's design for plans, sessions and chats is the private Claude Design
canvas "Sapling Plans, Sessions and Chats". The boards this work builds are
copied here, each as its source HTML and a 1440×900 render:

| Board | Screen | Files |
|---|---|---|
| 1 | Course page: plan and chats left; artifacts and concepts right | `tutor-plans/hf-1-course.dc.html`, `tutor-plans/1-course.png` |
| 2 | Today's plan: the route through today's concepts | `tutor-plans/hf-2-today.dc.html`, `tutor-plans/2-today.png` |
| 3 | A plan session: top bar (back to the course, Plan pill, "Midterm 1 · session 3 of 4", Artifacts, Wrap up); "Today's plan" sidebar in place of the Tutor sidebar, progress at its foot; Check me / Explain it another way over the composer | `tutor-plans/hf-3-session.dc.html`, `tutor-plans/3-session.png` |
| 4 | The same session with an artifact open beside it: the sidebar folds to its icons | `tutor-plans/hf-4-artifact.dc.html`, `tutor-plans/4-artifact.png` |
| 5 | The same session during a graded check: the check card, "Your answer" box (Hint · half credit, Submit) | `tutor-plans/hf-5-check.dc.html`, `tutor-plans/5-check.png` |
| 6 | A chat: top bar (back, Chat pill, title, ⋯), no sidebar, no learning-loop parts; artifacts inline ("Open beside"), a line pointing to today's plan; "Ask anything…" composer | `tutor-plans/hf-6-chat.dc.html`, `tutor-plans/6-chat.png` |
| 9 | New plan: studying for, the roadmap as picker, sessions, "Your plan" | `tutor-plans/hf-9-new-plan.dc.html`, `tutor-plans/9-new-plan.png` |
| 10 | Plans: every plan in every course | `tutor-plans/hf-10-plans.dc.html`, `tutor-plans/10-plans.png` |

The board HTML is a picture, not code: its `hf-*`, `rm-*`, `rb-*`, `db-*` and
`sg-*` classes were written for the canvas. Read the board for layout, copy,
hierarchy and states; build it from the app's own components and Tailwind.

## Product rules (the owner's calls)

1. A course has **plans** and **chats**. A plan is a goal (an exam, an
   assignment, the whole course or the student's own pick) worked through in a
   few sessions. A chat is a free conversation, never graded.
2. **Nothing is "due".** No review queue, no due counts, no deadlines list, no
   retention checks, no "Review what's due" start. A spaced review may appear
   only inside a plan as "Practice again". An exam's date is shown as a fact
   ("Exam on Thu Dec 10"), never as a countdown in red.
3. Simple screens. When in doubt, leave it out.
4. **No gradient backgrounds.** Never `card--hero`. Plain `card` (or
   `bg-bg-panel` + `border-border`); the current item gets a forest border or a
   flat tint (`bg-sap-50`).
5. Plan sessions are primary; free chat is allowed but separate.
6. Follow the boards to a T. Anything not on a board is not built.
7. No feature flags and no fallback to the old screen (PR #866 is a clean
   swap): a screen the boards replace is replaced, and its dead code deleted.

## Styling (frontend/CLAUDE.md, ADR 0031)

- Tailwind classes on Sapling's tokens only. Sizes are Sapling's, not
  Tailwind's: `text-sm` is 12px, `text-md` 13px (body), `text-base` 14px.
- No hex, no literal `style={{}}`. `style` only for runtime values (a ring's
  dash from a score, a course colour, a grid's column count). New colours are
  tokens in `tokens.css` + `theme.css`, and only if truly needed.
- No new CSS modules or global classes. The app's existing global classes the
  boards use are fine where the app already uses them: `card`, `btn`
  (`btn--primary`, `btn--ghost`, `btn--sm`, `btn--lg`, `btn--link`),
  `label-micro`, `h-serif`, `field`, `chip`.
- Merge classes with `cn()` (`@/lib/cn`).
- Gutter: the Tutor's (`TUTOR_GUTTER`, `COURSE_GUTTER` in `tutor/gutter.ts`).

### Type and fonts

- Fonts come from the app only (`app/fonts.ts`); never import or name a font.
  UI text is `font-sans` (SUSE). Titles are `h-serif` (Aleo, or Gummi on the
  licensed host via `--font-gummi`): never a bare font name.
- Page titles: a hub page (the course page) `h-serif` 42px
  (`text-[42px] leading-[1.15] tracking-[-0.02em]`, as Study's HubHeader); a
  page reached with a back control (New plan, Plans) `h-serif` 30px
  (`text-5xl` is 32px: use `text-[30px]` only if the app already does,
  otherwise match LoopLearn's sub-page titles).
- Section heads are `label-micro` with a `btn btn--ghost btn--sm` action on the
  right. Field labels (New plan) are `label-micro` + a `text-md text-text-muted`
  hint, as the New study guide form's `Field`.

### Components to reuse (check `src/components/ui/index.ts` first)

| Need | Use |
|---|---|
| Buttons, links | `ui/Button` or the `btn` classes the Tutor already uses |
| Pill choices (how many, how long, course filter) | `ui/Toggle` (the study-guide form's control) |
| On/off settings (check-in, practice exam) | `ui/Switch` |
| Concept chips, tags | `ui/Chip`, `ui/Badge` |
| Search for a concept | `ui/SearchField` |
| Empty and failed states | `ui/EmptyState`, `LoadFailed` (`tutor/TutorPages.tsx`) |
| Loading | `Skeleton` |
| A concept with its ring and level | `learn/chat/ConceptTile.tsx` (the ring, the tier ink) |
| Concept columns, tiles, "Next" / "Needed first" tags | the Study page's `study/Roadmap.tsx` + `RoadmapTile.tsx` + `studyModel.ts` (`conceptsForCourse`, `roadmapGroups`, `examScope`, `TC`, `SC`, `STATUS_ORDER`, `squaresOrder`). Reuse them; if a piece is locked inside the Study hub, extract it to a shared component without changing how Study renders. |
| Readiness squares + legend | `study/ReadinessBand.tsx`'s `ConceptKey` (export it, or a shared `ReadinessKey` with the same markup) |
| Levels and words | `lib/levels.ts` (`levelFor`, `LEVEL_WORDS`, `LEVEL_TIER`), never your own cut-offs |
| Course dot colour | the sidebar's course colour, as `ChatCourse` gets it |
| Menus, popovers, dialogs | `ui/Menu`, `ui/Popover`, `Dialog`, `ui/Sheet`; never hand-built |

Don't change `src/components/ui/` itself. If a screen truly needs a change
there, stop and report it (a ui change needs `npm run design-system` and its
stories).

## Motion (keep the Tutor as smooth as it is)

- framer-motion through `useMotionPresets()` (`@/lib/motion`) only:
  `fade`, `fadeUp`, `list.container` / `list.item` (stagger), `collapse`,
  `collapseX`, `pulse`, `transition.base`. No one-off durations or curves
  (the hardcode ratchet fails them); CSS transitions use the tokens
  (`duration-(--dur-fast)`, `ease-(--ease-out)` or the existing utility
  spelling the codebase uses: grep for it).
- Page changes already fade through `ChangeFade` in `LoopLearn` (its `view`
  key): new Tutor pages are new `view` values, so they get it for free.
- What must move:
  - a page's sections enter with `list` stagger on first show (not on every re-render);
  - New plan: picking a target or a concept updates "Your plan" in place:
    rows that stay glide (`layout`), rows that come and go fade/collapse
    (`AnimatePresence`), numbers count (`screens/AnimatedNumber` or Study's
    `useCountTo`); a tile's selected state transitions (`--dur-fast`);
  - Plans: the course filter re-lays the cards with `layout` and fades out
    the ones it hides;
  - Today's plan: the current stop's card is the large one; moving to the next
    concept animates the change (`layout` + `fade`).
- Every animation ends on the component's resting layout (the motion rules in
  `lib/motion.ts`) and respects reduced motion (the presets already do; a
  custom `layout` animation checks `useReducedMotion`).
- Tests run with animations skipped (`IS_TEST_MODE`): don't assert mid-animation.

## Data

- The plan contract is `frontend/src/lib/plans/types.ts` (do not change it
  without saying so in your report). The backend's plan layer does not exist
  yet: it is being specced. Call it through one module, `lib/plans/api.ts`
  (the plans foundation builds it: `listPlans`, `getPlanOptions`,
  `previewPlan`, `createPlan`, `patchPlan`, `startPlanSession`, using the same
  request helper `lib/api` uses), and hooks in `lib/plans/usePlans.ts`.
  Until the backend lands those requests fail: every screen must show its
  empty or failed state cleanly, never crash or spin forever.
- Everything else is real today: the course's concepts and levels (the graph
  the Tutor already loads), its sessions (chats), artifacts
  (`useCourseArtifacts`), materials, the exams and assignments (the Study
  hub's / study guides' sources), and today's session plan (`GET /plan`,
  already in `LoopLearn` + `PlanV2` + the plan artifact `PlanView` in
  `chat/artifacts/SessionViews.tsx`).
- Fixtures for tests live beside the tests (`__fixtures__`), built on the
  contract types.

## Accessibility and test hooks

- Real buttons and links, `aria-pressed` on toggled tiles, `role="radiogroup"`
  + `aria-checked` on the Studying-for cards, `aria-current="step"` on today's
  session, labelled groups, focusable headings where the Tutor already moves
  focus on page change.
- `data-testid` per `docs/frontend-testids.md` ("Adding a surface"): prefix
  `plan-` for plan pieces, `plans-` for the Plans page, `new-plan-` for New
  plan, keep the existing `chat-course-*` ids that still apply.

## Code health gates (run before reporting)

From `frontend/`:

```
npx vitest run <your test files>
npm run typecheck
npm run lint
npm run complexity
npm run max-lines
```

Other agents are editing other files in the same checkout at the same time:
judge only errors in files you touched, and say which others you saw.
`LoopLearn.tsx` is composition and layout only: put new logic in the
`frontend/src/lib/learn/` hook or pure module that owns that concern, and keep
its own diff to a few lines.

## Rules for every agent

- Work only in your own files (listed in your brief). If you must touch a file
  another brief owns, stop and report instead.
- No commits, no `git checkout`/`stash`/`reset`/`restore`, no branch changes.
- No backend changes.
- Don't start dev servers, E2E slots or Storybook.
- Keep copy short and plain, in the boards' words.
- Report: files changed, what matches the board, anything you could not
  match and why, gate results (paste failures), and open questions.
