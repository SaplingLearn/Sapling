# Round 3 brief: the Stage page, extended

Read this whole file first. It is the shared brief for every builder, fixer
and critic in round 3.

## What the owner said (2026-12-03, after round 2)

- KEEP the constellation (the 3D act with its four captions).
- The move from the constellation into the study loop's frame is "not smooth
  and does not move accordingly". In the current build the stage band and
  its frame scroll up while the act's map shrinks toward a frame that is
  itself moving; the map's nodes and links spill outside the frame onto the
  page; the left column is empty for a while; the picture changes four times
  (constellation, shrunken map, three-course graph, MA 242 close-up).
  Frames of the current hand-off: scratchpad/handoff-before/ (see "Paths").
- KEEP the Stage body's study loop, all four steps as they are: Map, Ask,
  Check, Grow, with the "Exam 2 in N days" chip.
- REDO "Everything else you study with." (StageIndex: one study-guide strip,
  then Flashcards and Notes as heading + sentence rows). "Not good, needs to
  be visualized another way."
- BRING BACK the app screens shown as pictures (the owner's words: "the wiki
  pages that we had, showing us in a picture"). The owner confirmed this
  means the earlier "Everything a course needs." rail of app screenshots,
  which they had disliked in its first form (a flat horizontal rail of
  900 px full-app screenshots with the sidebar in every shot, prev/next
  arrows, captions under each). Bring the idea back, redesigned.
- KEEP the FAQ (kit Answers) and the ending.
- Thread and the other bodies are not liked. Only Stage.
- "This is not a proper landing page." The owner wants MORE: more sections,
  more components borrowed from award-winning sites, well designed, "the
  perfect thing ever". Few words still, but a full page.

## Standing owner rules (do not break)

- Show the product with the app's REAL components (src/components/**) on
  fixture data (src/lib/landing/**). Never build a look-alike demo of a
  screen the app has. Where a whole page is shown as a picture, use the real
  screenshots in public/gallery/ (twelve 1440x900 PNGs: achievements,
  calendar, gradebook, guide, learn, library, notetaker, planner, quiz,
  social, study, tree) or render the real component.
- Never claim behaviour the app lacks. A scripted tutor is a replay and says
  so. Mastery moves only when a quiz is submitted. No fake testimonials,
  user counts, ratings, logos or press.
- The 3D tree appears only in the hero.
- Brand (frontend/design-system/brand.md): solid surfaces, no glassmorphism,
  no glow, no gradients as decoration, slow purposeful motion with the
  `--ease-out` / `--dur-*` tokens, sentence case everywhere.
- Few words: one short label, one statement, at most one sentence per
  section, then the product does the talking. But never bare.
- No bento grid, no logo wall. A carousel only if it is clearly better than
  the alternatives and not the old flat rail.
- Tokens only (frontend/CLAUDE.md): Tailwind classes on Sapling tokens; no
  hex, no static inline styles; `cn()` to merge.
- WCAG 2.1 AA: contrast from tokens, keyboard reachable, reduced motion
  handled (a still, complete version), focus never lost.
- Phones (390x844) must be first class, not an afterthought.

## Where things are

- Worktree: /Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree
  (frontend in `frontend/`). Branch feat/landing-tree-hero. Uncommitted;
  never commit, push, stash or reset.
- Dev server: http://127.0.0.1:3110, already running. NEVER start, stop or
  restart it. If it returns 500 for more than 3 minutes, report it in your
  final answer and work offline (typecheck, tests).
- The page: http://127.0.0.1:3110/?hero=a&body=stage
- Stage body: frontend/src/components/landing-v5/bodies/stage/ (Body.tsx's
  doc comment explains the design; useHandOff.ts is the hand-off;
  PinnedLoop.tsx the pinned stage).
- Kit: frontend/src/components/landing-v5/kit/ (index.ts lists it):
  LandingSection, ProductFrame, typography (D1/D2/D3, SENTENCE, LABEL, WRAP,
  SECTION_Y), Entrance, Constellation, GraphFrame, TutorFrame, QuizFrame,
  GuideStrip, Answers, Ending, TierMark, ToolIndex (INDEX_ITEMS).
- Slots (new in round 3): frontend/src/components/landing-v5/bodies/stage/slots/
  - registry.ts: the compared sections after the loop and their variants.
  - Slot.tsx: renders an inline picker above the section while comparing,
    then the picked variant. Address parameter per slot: `?more=b`.
  - A variant is `slots/<slot>/<A|B|C>.tsx` exporting `function Variant(props: SlotProps)`.
    Helpers that only your variant uses go in `slots/<slot>/<a|b|c>/` (a
    folder named for your variant, lower case). Do not edit another
    variant's files, registry.ts, lazy.tsx, Slot.tsx or Body.tsx unless your
    brief says so. Report the name your variant should have in the picker.
- Fixtures: frontend/src/lib/landing/ (sampleCourse.ts, thread.ts,
  guide.ts, quizModel.ts, replay.ts, bodies/stage/*). Add yours under
  frontend/src/lib/landing/slots/<slot>-<variant>/ if you need new fixtures.
- Research (read what your brief points to):
  - reports/Award landing pages below the hero.md (round 1 research)
  - research_notes/Award components catalog/section_components.md
  - research_notes/Award components catalog/screens_showcase.md
  - research_notes/Award components catalog/scroll_handoff.md
- Capture scripts (run from `frontend/`):
  - `node "../research_notes/Landing variants/capture-slot.mjs" <slot> <variant> <outDir>`
    shoots just that section (other slots off) at 1440x900, 1288x800,
    390x844, normal and reduced motion, plus report.json.
  - `node "../research_notes/Landing variants/capture-handoff.mjs" <outDir> [1440x900,1728x1117] [0.04]`
    shoots the hand-off frame by frame plus a contact sheet.
  - Put captures under research_notes/Landing variants/round3/<slot>-<variant>/<pass>/.
  - Contact sheet: `/opt/homebrew/bin/ffmpeg -y -loglevel error -start_number 0 -i <dir>/1440x900-%02d.png -vf "scale=480:-1,tile=3x5" -frames:v 1 <dir>/sheet.png`
- Skills to use (Skill tool): frontend-design and ui-ux-pro-max before
  designing; emil-design-eng / animate / choreograph for motion;
  web-design-guidelines and break-ui before finishing.

## Gotchas

- Tailwind v4 dev scanner keeps every class candidate it has ever seen. An
  arbitrary variant with an unquoted attribute value containing an
  underscore (e.g. `[data-x^=subject_root]`) breaks globals.css with a 500
  for the whole server, even after you fix the source. Always quote
  attribute values in arbitrary variants: `[data-x^="subject"]`.
- The first load after an edit can serve the old chunk: load twice.
- Headless WebGL is swiftshader: slow; give the constellation 4-5 s.
- Gates before you finish (from `frontend/`): `npx tsc --noEmit -p .`,
  `npx eslint <your files>`, `npx vitest run <your test files>` and the
  stage tests `npx vitest run src/components/landing-v5`. Fix what you broke.
  max-lines and complexity ratchets: keep each file under 300 lines and each
  function simple; split files rather than growing them.

## Quality bar

An Awwwards Site-of-the-Day judge would score design, usability, creativity
and content. We want 8.5+ on: composition and hierarchy, craft (spacing,
type, alignment, detail), motion (smooth, purposeful, interruptible,
reversible), honesty (owner rules), phone, accessibility, performance (no
jank, lazy heavy parts, compositor-only animation).
