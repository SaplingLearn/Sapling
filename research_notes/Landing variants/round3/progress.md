# Round 3 progress when the local workflows were stopped (2026-12-03 ~19:30)

Finished agents' full reports are below. Every agent not listed here was stopped mid-run: its files may be half-edited. Check each variant's files, tsc and the page before building on them.


## wf_e5e6157c-e65


### build:handoff (finished)

## Stage hand-off: rebuilt and checked against captured frames

The act's own page now turns into the frame. One rounded paper card, the act's screen clipped, shrinks from the window onto the pinned frame with the map inside it. The map shrinks to fit as one image, and its named points slide onto the exact places where the real graph draws the same nodes. The card then fades off the real graph, which already sits underneath it.

The act and the stage are both pinned during the whole move. Nothing ever shows outside the card. The card always contains the frame, and the left column is always either card or rail. The picture changes only twice: constellation → the same map in the frame → after a hold, Map's single camera ease onto MA 242.

### Timeline
It is also in `useHandOff.ts`'s doc comment. `h` is progress through 1 screen of scroll where both are pinned (900 px at 1440×900):

| h | scroll px | What moves | Easing |
|---|---|---|---|
| ≤ 0 | | The act's finished map, title card already gone; the stage is not drawn and takes no pointer | |
| 0 → 0.10 | 0–90 | The act's progress ticks and caption foot fade | smoothstep |
| 0 → 0.14 | 0–126 | The scene's own motion stops (slow turn, lean, bob, drag) | smoothstep |
| 0.02 → 0.56 | 18–504 | **The move (lead):** clip goes from window to frame, corners 0 → 22 px, map fitted by the same eased value, card paper turns from page colour to frame paper | in-out cubic |
| 0.04 → 0.34 | 36–306 | Filler dots and their lines fade; names the real graph doesn't draw fade by 0.26 | smoothstep |
| 0.12 → 0.56 | 108–504 | Named dots slide onto their seats: rings go, sizes match. MA 242 / CS 112 / STAT 101 / Eigenvalues labels move onto the real labels and take their colour | in-out cubic |
| 0.56 → 0.62 | 504–558 | Landed, still | |
| 0.62 → 0.78 | 558–702 | The card fades off the real graph | smoothstep |
| 0.78 → 1, then 0.1 screen of Map | 702–990 | Hold, then the camera eases onto MA 242 (`MAP_ZOOM_AT` 0.05 → 0.12) | timed, 700 ms |

The stage's moss ground, rail, frame and scope line are drawn whole under the card from h > 0. The card's edges uncover them as they pass, so they move with the lead rather than on their own clocks.

### What the frames show
Frames are in `research_notes/Landing variants/round3/handoff/build/`. `final/` is the run that counts; I looked at every sheet and about 20 single frames.
- **1440×900, 1728×1117, 1288×800:** all three play the same sequence.
- **During the card fade:** no stage pixels over the act. My first pass (`pass1`) showed the hidden graph leaking through; that is fixed.
- **At the crossfade:** dots, colours and label positions sit on the real nodes (frames 22–23). What still shows is the course codes changing typeface and the real graph's lines being thicker.
- **Scrolling back up** (`final-reverse`, my `capture-reverse.mjs`, nav bar cropped): frames for h 0.12–0.96 match the downward frames at 45–70 dB PSNR, so effectively identical. Below 0.08 they differ because the scene's idle motion is still running there, by design. At 1.08–1.12 they differ because the timed camera zoom-out plays as you cross back.
- **390×844 phone and 1440 reduced motion** (`pass2-stacked`, `capture-stacked.mjs`): no hand-off, nothing written on the act, no horizontal scroll. The phone keeps the old stacked fade; reduced motion shows the still map and the stacked loop.

### Gates (from `frontend/`)
- **eslint on all changed files:** clean.
- **`npx tsc --noEmit -p .`:** no errors in my files. The last run reported only errors in Next's generated `.next/dev/types/validator.ts` for another agent's `dev-screens-c` route; earlier runs showed import errors in `slots/**`.
- **`npx vitest run src/components/landing-v5 src/lib/landing`:** 285 pass, 4 fail, none from this change:
  - `stageParts.test.tsx` "runs act, loop, index…": the `also` section is missing because of the `slots/more` default. It fails the same way with the original `Body.tsx` swapped back in.
  - `slots/more/b/ToolTabs.test.tsx` and `slots/start/b/startB.test.tsx`: other agents' in-progress work; they failed in an earlier run of the same command.
  - `week.test.tsx`: failed once in the full run but passes 15/15 when run alone.
- My own tests (`handOff.test.ts`, `stage.test.ts`, kit) all pass.

### Files changed (under `frontend/src/`)
- `components/landing-v5/bodies/stage/useHandOff.ts`: rewritten. One writer reads `scrollY` only and writes per-element opacity, clip-path, z-index and pointer-events, only when a value changes. Seats are read on the way in from `data-node-id`. Focus entering the stage early jumps to where it is whole. The stacked page's fade is kept for `StackedLoop`.
- `bodies/stage/handOffTimeline.ts` (new): the pure timeline and geometry (clip, fit, inset).
- `bodies/stage/handOff.test.ts`: rewritten for the new behaviour. `bodies/stage/stage.test.ts`: the camera test now checks the hold, same intent.
- `bodies/stage/PinnedLoop.tsx`:
  - The section's top is now the zone's end; the track starts a screen above it on the moss ground.
  - Map's graph mounts when the frame is near and the page is idle, well before the move.
  - The frame has `overflow-clip isolate` and a `data-stage-frame` attribute.
  - The loop's scroll counts from the section.
- `bodies/stage/pinnedParts.tsx`: two new class constants for the pull-up and the track.
- `bodies/stage/Body.tsx`: hand-off wiring only (`handoff="frame"`, the act's port, the placeholder's pull-up) and the doc text that described the old hand-off.
- Two files outside your list, both needed: `steps.ts` (`MAP_ZOOM_AT`, for the hold) and `LoopRail.tsx` (two lines removing the old rail fade).
- `kit/Constellation.tsx`, `kit/constellationBeats.ts`, `kit/constellationParts.tsx`: the new behaviour is opt-in through `handoff="frame"` plus `port`. Plain `handoff` still means exactly what it did, so thread, week, play and Specimen behave as before.
- `lib/landing/engine/constellation/`: `scene.ts` gains the hand-off API (scissor drawing, frozen motion, seat sliding, label moves) and shrank from 488 to 349 lines. New files: `shaders.ts`, `points.ts`, `pointer.ts`, `handOff.ts`. The default path draws exactly as before, so the shipped `stack/ConstellationAct` is unaffected.
- `useLoopScroll.ts` and `StageGraph.tsx` were not changed.

### Left
- During the 0.62–0.78 crossfade the course codes change typeface and the lines thicken. It is subtle but visible.
- Words in the rail are cut at the card's edge while it slides off them. I kept this on purpose as a wipe reveal.
- The MA 242 camera move is still timed, not tied to scroll; tying it to scroll would mean changing the app's graph component.
- The page's nav bar comes back over the top of the zone when scrolling up. That is existing page behaviour.
- `scene.ts` is still over the brief's 300-line limit.
- Not tested in Safari, on a real device or at 120 Hz. The cost of redrawing the clip-path every frame in WebKit is unmeasured.
- The dev server returned 500, and briefly would not respond, for about 6 minutes mid-task because of other agents' bad slot imports. It recovered on its own; I did not restart it.
- Nothing was committed.



### critic:handoff:r1 (finished)

Score 6.8. Verdict: Big step up from the old build, but not ready to ship. Scrolling down at normal speed, the hand-off now works as intended. Both pins hold for the whole move: the frame rect stays at 565/100/1280/831 from h 0.01 to 1. Nothing is drawn outside the card, the left column is always either card or rail, the paper tone does not flip at h 0, and scrolling back up the normal way matches the downward frames at 43 to 63 dB for h 0.14 to 1.0. Phone (390x844, no horizontal scroll), reduced motion (still map plus stacked loop, nothing written) and the other bodies (thread, week) are unchanged and show no errors. The only console errors are the expected 403s for the licensed font. eslint is clean and handOff, stage and kit tests pass (43).

Four problems keep it below 8.5.

(1) Reversibility breaks when the reader comes back from below. The card's fade is driven by scroll, but the views underneath it change on timers: the layer crossfade (240 to 520 ms) and the camera zoom-out (700 ms). Scrolling back from Ask composites the semi-transparent card over the tutor panel and a half-zoomed graph (probe/fastback-40.png), then over doubled nodes (fastback-200.png).

(2) Seats are read in the wrong state.
- On a page that loads below the stage (reload, anchor link, scroll restoration), seats are read while the camera is still zoomed on MA 242. The card lands on MA 242's close-up layout and stays there, so the crossfade is a double map (probe2/reload-card-058.png and reload-cross-070.png).
- When the graph mounts while the reader is already in the zone, the map sits on the fallback fit (probe2/ref-card-058.png). It then snaps to the seats on the next scroll.

(3) The crossfade into the real graph is visible, not invisible. Inside the frame the landed card and the real graph differ by 29.5 dB PSNR.
- The names switch from font-sans to the graph's font-display, which shows as a doubled 'MA 242' and 'STAT 101' at frame 30.
- About 16 links from the course hubs disappear.
- The 1 px lines turn into 2 px edges.
- Eigenvalues' ring goes away while the points slide onto their seats, then comes back as the real graph's highlight.
- Discs become blobs.

(4) In the middle of the move the two layouts cross paths. 'MA 242' and 'Eigenvalues' overlap into an unreadable tangle, and STAT 101's disc is covered by another node (frames 16 to 18 at 1440 and 1728, frame 17 at 1288).

Two tuning problems as well. The in-out cubic curve leaves about 117 px of scroll where almost nothing moves, then peaks at about 3.3 px of card edge per px scrolled. And the moving card edge cuts the rail text and the scope line mid-letter.

Note on the capture: the shared capture-handoff.mjs waits a fixed 5 s before measuring. On this run the page body mounted only after about 8 s, so the script captured nothing but the hero. I captured with a copy that waits for '#loop [data-stage-frame]'; it is in my scratchpad folder at critic/capture-handoff-wait.mjs.

Must fix:
- 1. Scrolling back up from a later step plays the card fade over views that are still changing on timers. probe/fastback-40.png shows the tutor panel plus a half-zoomed MA 242 graph under the card at 50% opacity; fastback-200.png shows doubled CS 112, MA 242 and STAT 101. The card fade (useHandOff.ts:179, b.act) is driven by scroll, while the layer swap (pinnedParts.tsx:14-17, LAYER_ON/OFF, 240-520 ms) and the camera (StageGraph.tsx:149-160 with graphClasses CAMERA_CLOSER, 700 ms) run on timers. Fix: when h comes back below 1 from h>=1, switch the frame straight to Map/semester with CUT (no layer or camera transition, PinnedLoop.tsx:155-171). Also keep b.act at 1 until the lane reports its camera at rest on the semester, for example a data-settled attribute set on transitionend.
- 2. Seats are read in the middle of a camera move and then kept. useHandOff.ts:147 accepts the lane once data-course === '', but that attribute flips when the zoom-out starts, not when it ends. useHandOff.ts:205 then clears `seated` only when h <= 0. On a page loaded below the stage, the card lands on MA 242's close-up layout (probe2/reload-card-058.png) and the crossfade is a double map (probe2/reload-cross-070.png). Fix: read seats only once the semester camera has settled; clear `seated` whenever the lane's course or settled state changes; keep the card opaque until the seats are valid.
- 3. Seats that arrive late snap into place. tick() runs only on scroll (useHandOff.ts:201-211). If Map's graph mounts while the reader is inside the zone, the map stays on the fallback 80% box (probe2/ref-card-058.png) and jumps onto the seats on the next scroll (ref-cross-070.png). Fix: mount and settle the graph when the act enters the window, not on useIdle(seen) (PinnedLoop.tsx:123,155). Call queue() when the lane settles (MutationObserver or an onSettled callback from StageGraph). If seats still arrive mid-zone, blend from the fallback fit to the seats over about 200 ms, or keep the fallback until the next zone entry, rather than snapping.
- 4. Make the crossfade actually invisible (frames 28-32 at 1440, 29.5 dB PSNR between the landed card and the real graph inside the frame). (a) Fonts: in readSeats (useHandOff.ts:96-100), copy the real text's computed font-family, font-weight and letter-spacing (the graph uses var(--font-display) 600). Apply them in placeNames (scene.ts:186-192) while the names slide, not at the fade. That removes the doubled 'MA 242' and 'STAT 101' at frame 30. (b) Links: points.ts:96 draws every SAMPLE_GRAPH edge, including about 16 links from the course hubs that the real graph draws at near-zero opacity. Read the opacity and width of each [data-testid=graph-edge] by its endpoints and fade the scene links that have no visible counterpart with the fillers, by h 0.34. (c) Ring: shaders.ts:76 removes every ring as points take their seats, but the real graph rings Eigenvalues. Keep that ring, sized to graph-node-highlight. (d) Line weight: thicken the seated links toward the real 2 px edges, or start fading them before the card does.
- 5. Mid-move collisions: at frames 16-18 (1440, 1728) and frame 17 (1288), 'MA 242' and 'Eigenvalues' overlap into an unreadable tangle and STAT 101's disc is covered by Probability's. The act's layout and the real graph's layout differ, so the paths cross, and SEAT starts later than MOVE (handOffTimeline.ts:33-34, 0.12 vs 0.02). Fix: fade the concept names out over h 0.16-0.24 and back in on their seats over 0.46-0.56, leaving the course codes, which do not collide. Better still, take the named points' x,y positions from the semester graph's settled layout (points.ts:73-80) so the move is close to a pure shrink with no crossing paths.
- 6. Easing on the move (handOffTimeline.ts:44, inOutCubic over 0.02-0.56): about 117 px of scroll does almost nothing (clip-left 0 to 19 px, frames 8-11), then the card edge peaks at about 3.3 px per px scrolled (frames 15-17: 175 to 252 to 341 px). One wheel notch moves the edge about 300 px there. Use a softer in-out curve (smoothstep, or cubic-bezier(.45,0,.55,1)) for e and flat.
- 7. The moving card edge cuts text mid-letter: the rail at frames 15-19 ('Watch c', 'Exam 2 is next Tues'), and the scope line, half covered at frame 17 and out of line with the card's left edge (565 px vs 341-467 px) at frames 17-20. Fade each rail block in with an 8 px rise as the clip's left edge passes its right edge. Show the scope line only once e >= 0.85, as the research recipe says. Write these per element from the same e.
- 8. A mouse click on the rail mid-move makes the card vanish in one frame. useHandOff.ts:215-218 jumps to the zone's end on any focusin: clicking Ask at h 0.45 moved scrollY from 2340 to 2840 within 60 ms, then smooth-scrolled on. Make the instant jump only for keyboard focus (:focus-visible, or no pointerdown in the last ~500 ms). Let a pointer pick smooth-scroll through the rest of the zone.
- 9. Performance hygiene. useLoopScroll.ts:49-52 calls getBoundingClientRect every frame after the hand-off has written its labels and clip, which forces a style recalc each frame; work it out from scrollY and a measured offset instead, or fold it into the one writer. scene.ts:245 keeps an idle rAF running through the whole zone and draws twice per frame while ambient is between 0 and 1. setSeats (scene.ts:313-319) writes then reads each label's colour in a loop; read the colours once without the writes. Headless swiftshader cannot measure jank, so record one trace on a 120 Hz laptop in Chrome and in Safari, because the clip-path repaint on a full-window layer is the cost to check.

smooth: 7  
contained: 9  
continuity: 6  
reversible: 5  
perf: 7  
a11y: 8  



### fix:handoff:r1: stopped mid-run (no report)


## wf_a7d6f8f9-483


### build:screens-a (finished)

## Screens, variant a: "One window"

**The design in 5 lines**
1. One 1240 x 680 window (at 1440x900) drawn as the app's current framed shell. On the left is the app's open sidebar: the wordmark, the Learn / Organize / Community / Tools labels, 15 px icons with 13 px rows, and Maya Ellis's account block. The page sits in a rounded paper panel 8 px inside the frame, like ShellFrame. The window is 60 px wider than the copy on each side.
2. The sidebar is the picker: 8 of the app's own nav rows (Dashboard, Tutor, Study, Library, Calendar, Social, Grades, Notetaker) as a vertical tab list with arrow keys, Home and End. Achievements is left out because the sample account has nothing earned; Course Planner because it says "coming soon".
3. One page at a time. Six are real gallery screenshots cropped to the page area (the shot's own sidebar is cut off), drawn at 0.855 so the app's 13 px text shows at 11 px; the dashboard shot is at 0.77. The Calendar is the real `CalendarV2` on fixture data for the same student, Maya: Spring 2026, MATH210 Exam 2.
4. A new page fades in over the old one (opacity only, 240 ms, `--ease-out`), and only once its image has loaded or the calendar has mounted, so the window never shows a blank or half-loaded page. While the window is half in view and the tab is showing, the tour moves on every 6.5 s with a progress hairline on the active row (one compositor animation). It plays once through, then rests on Dashboard. Clicking, using the keys or focusing the picker stops it for good. A Pause / Play button sits on the caption line. Under reduced motion there is no autoplay, no hairline, no button, and the swap is instant.
5. Copy above: label "The whole app", statement "One app for the whole semester.", sentence "The tutor sits in one sidebar with your library, calendar, notes and grades." Under the window is one caption line per page (bold lead, then the rest); all captions share one grid cell, so nothing below shifts. On a phone there is a full-bleed chip row of the 8 pages, each chip with its nav icon, above a full-bleed pane. Each page there is a crop of its top-left at 0.7–0.95 scale, never the whole page shrunk down. The calendar uses its own real phone layout.

**Picker name:** One window

**Files** (all new, all mine; no shared app component was edited):
- `frontend/src/components/landing-v5/bodies/stage/slots/screens/A.tsx`
- `frontend/src/components/landing-v5/bodies/stage/slots/screens/a/`: TourWindow.tsx, Rail.tsx, Chips.tsx, Pane.tsx, Shot.tsx, CalendarPage.tsx, Caption.tsx, Hairline.tsx, useTour.ts, useTabKeys.ts, useDocumentVisible.ts, types.ts, tour.test.tsx
- `frontend/src/lib/landing/slots/screens-a/pages.ts` (the page list is read from `NAV_SECTIONS`; crops, captions and alt text) and `calendar.ts` (Maya's dates, course colours as `var(--c-*)` tokens)
- Imported but not edited: `kit` (LandingSection, ProductFrame, useStage), `StageChapter`'s FULL_BLEED, `CalendarV2`, Icon, Avatar, SaplingWordmark, useIsMobile, usePrefersReducedMotion.

**Honesty notes**
- The rail is not the real `SideNav` component. SideNav needs UserContext, the pathname and flags, and its rows are `Link`s into the signed-in app. The rail renders the app's own nav list from navFeatures with SideNav's geometry.
- The rail fill is `brand-forest`, a step darker than the app's `--sidenav-bg`, because white on `--sidenav-bg` is only 4.23:1. Measured: 7.4:1 at rest, 5.0:1 on the selected row, 5.5:1 for the section labels.
- The tour shows the rail open. In the app it rests collapsed to icons and opens on hover.
- **Six of the eight pages use screenshots that are clearly out of date.** shot-learn, study, library, social, gradebook and notetaker date from 2026-09-14 (#586). They show the old serif headings, the dropped all-caps tracked labels ("ALL NOTES", "KNOWLEDGE MAP", "COURSES") and the old bright green buttons and bubbles instead of olive. Flashcards shows the pre-rebuild review with emoji buttons. shot-learn has an overlapping "CS101 Introduction to Computer Science" label in its map and the old Socratic / Expository / Teach-back row.
- The other pages are current: shot-tree (the dashboard, 2026-11-30) and the live Calendar.
- The calendar screenshot (old month view, almost empty) is out of date, which is why that page is live instead.
- Re-running `make gallery-shots` would fix the staleness. If the new shots use the framed shell, only the crop x/y numbers in pages.ts change (the `PAGE` origin is 232,0 today; the dashboard's is 64,8).

**Verified, and where** (browser checks with headless Chromium; tests in jsdom)
- Behaviour, with my own script `scratchpad/screensA/behave.mjs` on the live server:
  - autoplay moves from Dashboard to Tutor after about 7 s;
  - the fade samples 0 → 0.97 at 120 ms → 1;
  - picking a page stops autoplay (still on Library 7 s later) and the button turns to Play; Play resumes;
  - ArrowDown moves the selection and focus follows;
  - reduced motion: no button, 0 running animations, no advance;
  - phone: the block height stays 725 px across all 8 captions, `scrollWidth` is 390, and the chip row scrolls itself to show the active chip.
- Captures (I looked at all of them): `research_notes/Landing variants/round3/screens-a/`
  - `build/`: the shared capture-slot script. Its 1288x800 normal-motion run twice reported "slot not found". A probe shows all slots present, so I read it as a dev-server reload mid-walk; 1288 is covered in `pass1` and `pass3`.
  - `pass1`, `pass1b`, `pass2`, `pass3`: every page at 1440, 1288, 1024 and 390, plus contact sheets.

**Gates on my files**
- eslint: clean.
- `npx vitest run …/screens/a`: 7 of 7 pass. The tests pin the pages to nav order, labels and icons; check every crop covers the largest pane; check the play-once / take-over logic; and check the tabs, panel, caption and keys.
- Complexity: 0 over the limit. Every file is under 131 lines.
- tsc: no errors in my files. The 2 it reports are in `.next/dev/types` (a `dev-screens-c` page that is not mine).
- `npx vitest run src/components/landing-v5`: 197 of 198 pass. The failure is `stageParts.test.tsx`, which expects an "also" section that the more slot no longer renders by default (not mine).
- Earlier, a wrong kit import path in my A.tsx 500'd the dev server for a few minutes. I fixed it; other 500s during the session came from other agents' missing modules (screens/b, more/a). The 403s in the console come from `/api/flags` and `/api/auth/me`, page-wide.

**Still weak**
- The six stale screenshots are the biggest problem: the olive shell next to old-green pages shows the difference.
- Library and Grades are sparse in the sample account (3 files, 2 grade cards), so those pages are mostly empty paper.
- Phone crops of desktop pages are only adequate:
  - Tutor shows the title, the mode chips and the tutor's replies cut off at the edge; Maya's own questions are not visible.
  - Social and Notetaker also bleed off the right edge.
  - The live calendar's phone header wraps its view toggle above the title (that is the real component's layout).
- About 450 KB per screenshot PNG (only the current page and the next one load).


### build:more-c (finished)

## more / C: built

**Design in 5 lines**
1. One label ("Also in Sapling"), then four display lines (kit D3). Each line is a question and its answer, and each states a fact the app backs: "Exam dates? Read off your syllabus." / "Study guides? More room where you're weakest." / "Flashcards? Written from your course files." / "Notes? Linked to the concepts they mention."
2. Desktop (lg and up) uses native scroll with no pin. The lines sit in blocks about 38svh tall, edge to edge. Whichever block holds the window's middle is the active line. It is moss-900; the others recede to moss-500 (4.6:1 on the page, a colour change, not an opacity dim).
3. A sticky right column shows one 1:1 crop of a real component at a time. The calendar crop is a fixed window on the March-style month grid, cut at its right and bottom edges. The study guide crop shows the reader's chips and "How this guide spends its space". The flashcard crop shows the review's progress strip and flip card. The note crop shows the notetaker's "Linked concepts" card. Each crop is a ProductFrame (illustrative, inert, named and described) and loads as its own chunk.
4. Motion is CSS transitions only (opacity and translate), so it can be interrupted. The leaving crop moves the way the page is moving and fades over --dur. The arriving crop comes from the other side 80ms later and settles over --dur-slower, all on --ease-out. The only motion of its own: the flashcard turns over once, 1.8s after it is first shown. Under reduced motion there is no travel and no flip.
5. Phone: every line is in full colour, and each is followed by its crop in the flow. The flashcard turns when half of it is in view.

**Picker name:** Rapid fire

**Files (mine)**
- /Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/src/components/landing-v5/bodies/stage/slots/more/C.tsx
- /Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/src/components/landing-v5/bodies/stage/slots/more/c/ — `lines.ts` (copy, plus where in the code each fact is checked), `useActiveLine.ts`, `Crop.tsx`, `calendarCrop.tsx`, `guideCrop.tsx`, `cardCrop.tsx`, `noteCrop.tsx`
- /Users/cjxsez/Desktop/Sapling/.claude/worktrees/landing-tree/frontend/src/lib/landing/slots/more-c/ — `calendar.ts`, `study.ts`, `moreC.test.ts`

**Shared files I changed (each change is small and behaves exactly as before)**
- `frontend/src/components/flashcards/review/Review.tsx`: added `export` to `Progress` and `FlipCard`, nothing else. The `store`/`keys` props in that file's diff belong to another agent.
- New file `frontend/src/components/notetaker/LinkedConceptsCard.tsx`: the "Linked concepts" card, moved verbatim out of `app/(shell)/notetaker/page.tsx` along with `Mastery`, the `Concept` type (now `LinkedConcept`) and `MASTERY_COLOR`. The page now imports them. A page file can't export extra names, which is why it had to move. The notetaker tests pass.
- `frontend/max-lines-baseline.json`: lowered only the notetaker page entry, 1388 → 1339, as the ratchet asked.

**Honesty notes (checked in code)**
- **Calendar.** `agents/syllabus_extraction.py` extracts dated work from a syllabus, and the app's item card says "From your syllabus". Every fixture item has `source: 'syllabus'`. Exam 2 is Tuesday 20 Oct 2026, the same as the kit guide's due date (`lib/landing/guide.ts`), and "today" is Monday the 12th, 8 days out, matching the Map step. A test pins this.
- **Study guide.** `services/study_guides/plan.py` gives weak tiers more room when the guide uses the student's history, which is the default (`use_history=True`). The crop uses `stageGuide(store)`, so Eigenvalues follows Grow.
- **Flashcards.** `services/flashcards/generation.py` grounds cards on the student's own library documents for the course. If the student has none, it still generates from the topic.
- **The app has no flashcard review scheduler.** `rate_card` only records the count, rating and time, and `due_at` is always None. So the kit's `INDEX_ITEMS` line "Scheduled to come back before you forget them" (used by the "now" variant) is false. Main should fix or drop it.
- **Notes.** `routes/notes.py` extract-concepts links the concepts a note mentions, and they can also be linked by hand. Linking is never automatic: it needs that button or a manual link. The app's own placeholder "Sapling will surface them as you write" overclaims; I don't repeat it.
- **Study rooms are left out on purpose.** Rooms do not put graphs side by side. What exists is study match ("complements yours") plus mastery comparison bars, and their components are private to `Social.tsx` and depend on the API.
- Fixture dates differ across the codebase: the week body uses March 2027, the kit and stage guide use October 2026. I followed the guide.

**Gates**
- **tsc:** clean for my files and the shared files. Only 2 errors remain, both in `.next/dev/types/validator.ts`, from another agent's `dev-screens-c` page.
- **eslint:** clean on my files, `notetaker/page.tsx`, `LinkedConceptsCard.tsx` and `Review.tsx`.
- **vitest:** my test 4/4 pass; notetaker and flashcards review 80/80 pass.
- **`src/components/landing-v5`:** 3 failures, none in my files:
  - `stageParts.test.tsx` expects section `also`, but the slot's default variant is `a`, which loads lazily.
  - Two in `week/week.test.tsx` cannot find "Exam 2 in 3 days" in the week body's guide.
- **Ratchets:** complexity 0 over; max-lines OK.

**Captures** (I looked at each one)
- `research_notes/Landing variants/round3/more-c/`: `build`, `build2`–`build5`, `break` (1024x768, 1728x1117, 320x640, 1280x600), `final` (1440, 1288, 390, normal and reduced motion, with sheets).
- Frame-by-frame swap and jump tests: `/private/tmp/claude-501/-Users-cjxsez-Desktop-Sapling/99f0fbca-514b-4e33-89af-bf24a2273bd7/scratchpad/frames/`.

**Fixed along the way**
- The active line was wrong after a jump (End then Home); it is now worked out from block positions.
- At 1288 the answer lines broke unevenly.
- At 1024 the guide's takeaways were cut mid-line.
- At 320 the page scrolled sideways (grid track now `minmax(0,1fr)`).

**Dev server**
- Briefly returned 500 because new `src/lib/landing/slots/*` folders were not resolved. Touching my files cleared it; another agent's errors also cleared on their own.
- Turbopack missed edits that were written by script three times; touching the files fixed it each time. I never restarted the server.

**Still weak**
- The note crop is the thinnest: only the linked-concepts card. Showing the note text would mean moving `NoteEditor` out of `page.tsx`, a larger change to a shared file.
- The flashcard face says "Click or press Space to reveal" on an inert picture. It does turn over by itself.
- The calendar crop has no month title, and the problem-set pills are truncated (that is the real app at that width).
- The active line and its crop drift up to about ±170px apart vertically. That is inherent to a sticky crop beside scrolling lines and is already the smallest possible with centred blocks.
- All four desktop crops mount together when the section comes near.
- On a 320px phone the note card is clipped at the right edge on purpose, because it never renders narrower than the notetaker's 280px rail.


### build:more-a: stopped mid-run (no report)


### build:more-b: stopped mid-run (no report)


### build:screens-b: stopped mid-run (no report)


### build:screens-c: stopped mid-run (no report)


### build:start-a: stopped mid-run (no report)


### build:start-b: stopped mid-run (no report)


### build:trust-a: stopped mid-run (no report)


### build:trust-b: stopped mid-run (no report)
