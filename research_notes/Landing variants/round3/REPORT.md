# Round 3 report: the Stage page, extended

This work is on branch `wip/landing-round3`. The page is `http://127.0.0.1:3110/?hero=a&body=stage`; it works on any dev server.

- The slot parameters below choose each section's design. `off` drops that section.
- The inline picker on each slot (dev only) uses the names given here.

**How each design was judged**
- One agent built each design.
- A fresh critic agent, which had not seen the build, then scored it:
  - captures at 1440x900, 1288x800 and 390x844, with normal and reduced motion, plus 1024 and 320 checked for breakage;
  - use by keyboard and mouse;
  - every claim checked against `backend/` with file:line;
  - tokens and performance.
- Each design got up to two critique rounds, then one final fix pass on the last critic's list.
- The hand-off was the owner's top priority, so it got five rounds.
- "Final score" is the last critic's score. The final pass after it was not re-scored, so it is a floor, not a ceiling.

The ship bar was 8.5. **No design reached it.** The critics were strict: an 8 meant "very good, not yet a Site of the Day". The hand-off came closest (8.2 in round 4, 8.1 from a fresh round-5 critic). Every section design ended between 6.6 and 8.0, and each then had a final pass that fixed that critic's ordered must-fix list.

## Summary

| Piece | URL parameter | Picker name | Scores by round | Final |
|---|---|---|---|---|
| Hand-off (constellation → loop) | always on in `body=stage` | — | 6.8 · 7.6 · 7.9 · 8.2 · 8.1 | 8.1 + final pass |
| More A | `?more=a` | Expanding index | 7.2 · 7.2 · 7.5 (rebuilt before r3) | 7.5 + final pass |
| More B | `?more=b` | Tool tabs | 7.0 · 7.7 | 7.7 + final pass |
| More C | `?more=c` | Rapid fire | 7.2 · 8.0 | 8.0 + final pass |
| Screens A | `?screens=a` | One window | 5.5 · 7.6 | 7.6 + final pass |
| Screens B | `?screens=b` | Desk | 6.8 · 7.2 | 7.2 + final pass |
| Screens C | `?screens=c` | Crop rail | 6.8 · 7.4 | 7.4 + final pass |
| Start A | `?start=a` | Semester | 7.2 · 7.7 | 7.7 + final pass |
| Start B | `?start=b` | First upload | 7.2 · 7.4 | 7.4 + final pass |
| Trust A | `?trust=a` | Guardrails | 7.2 · 7.2 | 7.2 + final pass |
| Trust B | `?trust=b` | Spec sheet | 6.3 · 6.6 | 6.6 + final pass |

My picks, if one per slot is wanted now:
- **more C:** the highest score, and the calmest.
- **screens A:** the strongest single product picture.
- **start A:** the most complete, and it carries the stage's own dates.
- **trust B:** the most honest after its final pass, though it scored lower.

Trust A is the better page moment if the owner wants a dark band. Avoid these pairings, which repeat each other:
- screens A with more B: two autoplaying tab switchers;
- screens C with more A: both lead with the library's DocCards.

All final screenshots are PNGs at 1440x900 and 390x844 only, under `research_notes/Landing variants/round3/<slot>-<v>/final/`. The folder totals about 3.8 MB (38 PNGs).

## The hand-off (`bodies/stage/useHandOff.ts`, `handOff*.ts`, `lib/landing/engine/constellation/*`)

**Score history:** 6.8 · 7.6 · 7.9 · 8.2 · 8.1. The round-5 critic was fresh and harsher; the final pass after it fixed its three must-fixes.

- **What it does:** at the end of the hero, the 3D constellation's picture travels into the Stage's frame and becomes the study loop's real `KnowledgeGraph`.
  - Both sections stay pinned while it moves. The frame's rect stays put at 1440, 1728 and 1288 for every h in 0..1.
  - The card's clip is the only surface that moves, so nothing is drawn outside the frame.
  - Each course is carried onto its real cluster, and points slide to their seats, clearing the hubs.
  - The names are set in the real graph's faces from the start, so nothing switches typeface mid-move.
  - The rail's blocks fade in as the card's edge passes them.
  - It lands within about 0.05 px of the real graph, so the crossfade into it cannot be seen.
- **Both directions:** scrolling down reads as one picture.
  - **Scrolling back up from Map:** the camera starts home earlier, the real graph finishes its own zoom-out, and the card fades in on its own short clock instead of cutting in.
  - **The "22 concepts" key:** it no longer blinks.
  - **Fast jumps:** jumping back from Ask, reloading below the zone, and using browser back all show one picture.
- **Performance:**
  - No layout reads per frame going down.
  - The zone is fully still when idle: no style recalcs, no draws.
  - Long tasks appear only on the first entry, on software WebGL.
- **Phones and reduced motion:** 390x844 gets the stacked page; reduced motion is a still, complete version.
- **Still weak:**
  - The column is empty at h ≈ 0.1, before the card's edge reaches it.
  - Around h 0.15–0.25 the heading shows part-cut by the moving card edge, because blocks now appear on their left edge. Round 4's critic disliked this and round 5's preferred it; it is a judgement call.
  - At extreme scroll speed the card can still fade in over the graph's last frames of its zoom-out.
  - Pacing is lopsided: most of the move happens in about a quarter of a screen, followed by a long quiet stretch.
  - `useHandOff.ts` (298 lines) and `scene.ts` (299) sit at the 300-line cap.
- **Final shots:** `handoff/final/1440x900-1-start.png` (h 0.1), `1440x900-2-mid-move.png` (h 0.4), `1440x900-3-landed.png` (h 0.8), `390x844-stacked.png`.

## More: "Everything else" (replaces "Everything else you study with.")

### More A, Expanding index (`?more=a`): 7.5
- **Design:** five display-type tool rows (Library, Study guides, Flashcards, Calendar, Grades). Opening a row shows that tool's real component in a fixed-height pane, on the semester's fixtures. There is no autoplay.
- **What's real:** each pane mounts the app's own component on the Fall 2026 fixtures. The grade pane passes the true grade scale, to work around the app's `majorTicks` bug.
- **Still weak:**
  - It is an accordion sitting directly on top of the FAQ accordion, so the page shows two accordions back to back. The final pass added live read-outs to the closed rows to tell them apart.
  - Opening a row low on the screen shows nothing new until you scroll.
- **Final shots:** `more-a/final/1440x900-arrival-grades-open.png`, `1440x900-calendar-open.png`, `1440x900-library-open.png`, `390x844-phone-arrival-grades-open.png`.

### More B, Tool tabs (`?more=b`): 7.7
- **Design:** a centred label and statement, one row of tabs (Calendar, Grades, Study guide, Flashcards…) and one wide frame. Gentle autoplay stops on any interaction. One true sentence sits under the frame.
- **What's real:** every screen is a real component on fixture data. The guide bars are 30/30/30/10, from the ported planner (`plan.py:16`). The grades line matches `Course.tsx:1186`.
- **Still weak:**
  - Frame crops can end somewhere that looks accidental (empty paper under the grade page, a sliced heading at the foot of the calendar). The final pass tightened them.
  - Flashcards shows only its chip for about 200 ms on first open.
- **Final shots:** `more-b/final/1440x900-calendar-tab.png`, `1440x900-grades-tab.png`, `1440x900-study-guide-tab.png`, `390x844-phone-calendar-tab.png`.

### More C, Rapid fire (`?more=c`): 8.0, the best section score
- **Design:** four question/answer display lines. As each line comes into focus it brings a 1:1 crop of a real component: the study guide's space bar, a working flashcard you can flip, a note, the calendar.
- **What's real:** the guide bar is the backend planner's exact split (7/21/36/36). The flashcard really flips by click, Space or Enter. Reduced motion shows the answer.
- **Still weak:**
  - It is restrained rather than memorable: lots of air in the left column, one 510 px crop at a time, and the card flip is the only delight.
  - "Exam 2" was cut to "Exa…" at some widths; the final pass fixed this.
- **Final shots:** `more-c/final/1440x900-calendar.png`, `1440x900-guide.png`, `1440x900-notes.png`, `390x844-calendar-guide.png`.

## Screens: "App screens" (the old screenshot rail, redesigned)

### Screens A, One window (`?screens=a`): 7.6
- **Design:** one app window with the app's real forest nav rail as the picker. Six pages run live on the stage's fixtures: Dashboard, Tutor, Study, Library, Calendar, Grades.
- **Behaviour:**
  - One autoplay pass, with a compositor hairline as the timer. It holds while off-screen.
  - A full tab pattern: arrows, Home/End, Pause.
  - The tutor page is labelled a recording in three places.
- **Still weak:**
  - Five of its six pages repeat what the loop or the "more" slot just showed. Pair it with more A or C, not more B.
  - The critic's panel focus-ring failure (WCAG 2.4.7) was fixed in the final pass, which was not re-scored.
- **Final shots:** `screens-a/final/1440x900-opening-calendar-agenda.png`, `1440x900-dashboard-stage-graph-today.png`, `1440x900-study-hub-exam2-readiness.png`, `390x844-phone-study-hub.png`.

### Screens B, Desk (`?screens=b`): 7.2
- **Design:** a fixed 1120x800 desk of six overlapping 1:1 page crops (Calendar in front, then Study, Flashcards, Library, Study guides, Grades). They deal in once, 100 ms apart, when the desk is half in view.
  - On a keyboard, each sheet is "picked up" with its ring and a sentence describing only what is visible.
  - Below 1280 px it becomes a sticky pile, one card per page.
- **What's real:**
  - Every sheet is a real component on the stage's fixtures (today Sat 17 Oct, Exam 2 "In 3 days").
  - The Grades sheet passes the true grade scale, so its ticks agree with "84.6% B".
  - There is no hover promise: a pointer does nothing.
- **Still weak:**
  - The calendar leads by rectangle, but only about 1.1x by visible area, so the desk still reads as several cards of similar weight.
  - At 320 the app's own ReadinessBand wraps onto extra lines.
  - The guide's edge sits across the Grades strip's star icon.
- **Final shots:** `screens-b/final/1440x900-desk-dealt.png`, `1440x900-desk-keyboard-library-picked-up.png`, `390x844-pile-calendar-over-library-and-study.png`.

### Screens C, Crop rail (`?screens=c`): 7.4
- **Design:** four mixed-width 1:1 detail tiles: Roadmap, Today with course progress, a library DocCard, and the Daily goal. Each tile has a bold lead-in caption. It scrolls natively, snaps on touch, and has paddles plus arrow, Home and End keys.
- **What works:** at 1440 the section fits on one screen. Mouse drag settles in the direction of the drag, and a vertical wheel over the row still scrolls the page.
- **Still weak:**
  - It still reads as a flat strip of cards on low-contrast plates (about 1.07:1), close to the old rail the owner disliked.
  - Only the Library tile is a true crop.
  - The final pass fixed the Today caption that contradicted the stage, and raised the plates.
- **Final shots:** `screens-c/final/1440x900-arrival.png`, `1440x900-scrolled-to-end.png`, `390x844-arrival-roadmap.png`.

## Start: "How it starts"

### Start A, Semester (`?start=a`): 7.7
- **Design:** a five-stop semester track: Week 1 syllabi in, Week 3 the map fills in, Week 5 weekly quizzes, Week 6 Exam 2's guide, Week 15 finals. Each stop swaps one real component: the calendar, KnowledgeGraph, the Study hub, the guides list, and flashcard decks.
- **What's real:**
  - The mastery history is computed with a port of the backend's `mastery_after` (+0.03/−0.02) and lands exactly on the stage's sample course.
  - The dates are the stage's own.
  - The map now keeps one layout and fades each week's concepts in. This needed an optional `hiddenIds` prop on `KnowledgeGraph`, which changes nothing when unused.
- **Still weak:**
  - The map fills only about 60% of the frame's height.
  - "Normal distributi…" is cut by the app's own 18-character label limit.
  - The guides frame keeps a pressable-looking search box and button.
- **Final shots:** `start-a/final/1440x900-calendar.png`, `1440x900-map.png`, `1440x900-finals.png`, `390x844-phone.png`.

### Start B, First upload (`?start=b`): 7.4
- **Design:** three steps in a row: you drop a syllabus, Sapling reads it, your map appears.
- **What's real:**
  - The steps are built from the upload modal's own exported parts (drop area, file row, footer) and KnowledgeGraph.
  - The progress lines are the backend's verbatim stream messages.
  - Six concepts arrive at mastery 0, each linked to MA 242.
  - It is a shortened replay and says so. The run is about 5.7 s, so the one control reads "Skip to the end" while playing and "Replay" after.
- **Still weak:**
  - The 640–1279 px layout is sparse.
  - The middle card has an empty band at 1440.
  - "Category:" wraps below its select at 320.
- **Final shots:** `start-b/final/1440x900-finished.png`, `1440x900-reading.png`, `390x844-phone-map.png`.

## Trust

### Trust A, Guardrails (`?trust=a`): 7.2
- **Design:** a solid dark leaf band. The statement is "Of your files, only course material is shared." Beside it, the app's real ChatPanel, under its real header (`SharedContextToggle`, `TutorModeRow`, `AIDisclaimerChip`), replays a sample session labelled "Replay of a sample session" at every width.
- **The replay:** the tutor refuses a graded PS 6 problem, then draws a worked example from the Lecture 9 slides and ends each turn on a question.
- **Three claims, each true in code:**
  - **Graded work:** a filled-in "Student name", "Student ID" or "Total score: 18/20" line is never shared (`services/share_screen.py:320-328`, `chunk_visibility.py:215-221`).
  - **Common mistakes:** a mistake joins them only once three students have made it (`course_context_service.py:39-48`, `:385-421`).
  - **Class intel:** it is on by default, and switching it off withdraws your files and your part in the class patterns (`chunk_visibility.py:147`, `:469-500`; `routes/profile.py:363-382`).
- **Behaviour:** the replay is about 5.7 s, pauses off-screen, and reduced motion shows the whole exchange. It suppresses ChatPanel's settle blink inside the frame.
- **Still weak:**
  - The light site nav is nearly invisible over the dark band on scroll-up; that is a page-level fix.
  - At 1440 the copy column runs taller than the frame.
  - The share screen itself misses common headers such as "Name:" (owner decision 7), so the claim had to name the exact markers.
- **Final shots:** `trust-a/final/1440x900-band.png`, `390x844-phone.png`.

### Trust B, Spec sheet (`?trust=b`): 6.6, before its final pass
- **Design:** a quiet paper spec sheet, "The fine print, up front.", with seven rows in two groups:
  - **Files and quizzes:** formats and the 100 MB limit; syllabus → calendar; quiz lengths and formats; four mastery tiers on a wide scale.
  - **Who sees what:** Class intel, your profile, study rooms.
- **What's real:**
  - The two privacy rows show the app's real `SharedContextToggle` and `CustomSelect` at their true defaults, inert.
  - Every row cites its backend file and line, and a test fails if the cited code changes.
- **Honesty:**
  - The final pass fixed the critic's main finding, an omission: profiles are **public by default**.
  - The mastery row says "Quizzes move it; so can the tutor."
- **Still weak:**
  - It is still text-led, about 1.7 screens tall, just above an FAQ that is also text.
  - "Off withdraws your uploads" is slightly broad: a chunk a classmate also uploaded stays shared through them.
- **Final shots:** `trust-b/final/1440x900-sheet.png`, `390x844-phone.png`, `390x844-phone-2.png`.

## Shared changes outside the landing folders

All of these are behaviour-preserving, with tests:
- `components/DocumentUploadModal.tsx`: the footer was extracted as the exported `UploadModalFooter`, with the same test ids and the same `canStart` rule. The count no longer breaks, and the buttons wrap on narrow screens.
- `components/screens/Dashboard.tsx`: exports `renderHeroBlock`. `CourseProgressRow` moved unchanged to `components/dashboard/CourseProgressRow.tsx` (the max-lines baseline shrank from 997 to 950).
- `components/graph/KnowledgeGraph.tsx` and `KnowledgeGraph2D.tsx`: an optional `hiddenIds` prop, tested in `KnowledgeGraph2D.hidden.test.tsx`.
- `lib/landing/content.ts:168`: the FAQ's documents answer. It said uploads are "used only to build your graph", which is false while Class intel defaults to on. It now says what is shared and what is not.

## What the owner must decide

**Honesty against the owner's own rules**
1. **The loop's quiz amounts.** `lib/landing/quizModel.ts` moves mastery by 0.15 and 0.05 per item, but the backend moves it by 0.03 and 0.02 (`services/quiz/config.py:102-114`). So 3/3 on the loop shows +0.45 where the app gives +0.09, and its comment "the app weighs real evidence" is wrong. You said to keep the loop, so it is unchanged. Choose: port the backend amounts (Grow's tier change may disappear), or keep it and label it illustrative.
2. **"Mastery moves only when a quiz is submitted"** is stricter than the app. The tutor's `update_mastery_tool` (`agents/tools/graph.py:345`, registered at `chat_tutor.py:183`) also moves mastery, and its prompt says to do so every turn. The copy on the page says "moves when the quiz is submitted" (true, not exclusive), and trust B says so plainly. Decide whether that is the story you want.

**Privacy defaults** (found while checking trust claims; not changed)
3. Profile visibility defaults to **public** (`db/migrations/0005_profile_settings.sql:19`). A public profile shows name, year, majors, bio, location and stats to any signed-in user (`services/profile/public.py:39-45`).
4. The leaderboard opens on "Everyone" (`LeaderboardTab.tsx:103`).
5. `POST /api/social/school-match` returns schoolmates' per-concept mastery (`services/social/matching.py:46-98`). No UI calls it, but it is live.
6. Class intel defaults to on, and its only switch lives in the tutor chat, so landing visitors have never seen the term.
7. The graded-work share screen (`services/share_screen.py:320-328`) misses common headers. "Name: …", "Score: 18/20", "Final grade: 92%" and "Grade: A-" all pass. Only "Student name/ID/number:", "Submitted by:" and "Total/Final/Your/Overall score…: n/m" are caught. Unmarked solutions rely on the classifier alone. Trust A's claim names the real markers.

**App bugs seen through the landing** (worked around on the landing, not fixed in the app)
8. `Gradebook/Course.tsx:84-95` `majorTicks` puts a letter at its highest tier's minimum, so the B tick lands at 87.
9. `Course.tsx:1180-1181` treats predicted scores as earned in predicted mode ("B+ out of reach" while it is reachable).
10. `ChatPanel.tsx:126-146` remounts the streaming bubble when it settles, so every finished tutor reply blinks.
11. `lib/graph/radialLayout.ts:59` `MAX_SPOKES = 6`: a course's seventh unlinked concept is drawn with no line.

**Stale copy elsewhere**
12. `lib/landing/companionContent.ts:57` still says "schedules reviews before you forget" (there is no scheduler), and `:64` says uploads are "used only to build your graph".
13. `public/gallery/*.png` are all pre-redesign except `shot-tree.png`. No design uses them. Regenerate them with `make gallery-shots` on the laptop.
14. Title Case inside real components ("Edit Weights", "Reset All", "Not Started"…). Sample concept names are sentence case, while the extractor asks for Title Case (`agents/concept_extraction.py` ~:55).

**Labels**
15. The loop's tutor (`kit/TutorFrame.tsx:78`, also `StageTutor`, `ThreadTutor`, and screens A's tutor page) says "Recorded session", but `lib/landing/threadSessions` is scripted, not a recording of a real run. Your rule is that a scripted tutor is a replay and says so. "Replay of a sample session", which trust A uses, would be exact. It was not changed because it is in the loop you said to keep.

**Page level**
16. The page header has no solid background and overlaps sections on scroll-up. "Sign In" is Title Case. Over trust A's dark band the light nav is nearly invisible (`useNavDark` / `navTheme.ts`, shared files I did not change).

## Gates at the end

Run from `frontend/` on the final tree:
- `tsc --noEmit -p .`: clean.
- eslint on `landing-v5` and `lib/landing`: clean.
- vitest over `landing-v5`, `lib/landing`, `components/graph` and `DocumentUploadModal`: 56 files, 623 tests passing.
- complexity: 0 functions over the limit.
- max-lines: exit 0.

## Environment notes for whoever continues
- A doc comment in a test file that spelled out an arbitrary-variant class with a placeholder selector inside the brackets made Tailwind emit invalid CSS. That 500ed the whole page until the dev server was restarted. Tailwind scans tests and comments too.
- Captures need `executablePath: '/opt/pw-browsers/chromium'` and swiftshader. Headless WebGL is slow.
