> **SUPERSEDED (2026-12-07). Do not work from this file.**
> The one instruction document for quiz v2 is `design-handoff/BUILD.md`.
> This file is kept for history only; parts of it are known to be wrong
> (notably the component inventory, which lists built components as missing).

# Quiz v2 — read log of the design handoff

What `docs/design/quiz-v2-reference/sapling-quiz-handoff.html` states, section by section, as
concrete facts: numbers, timings, colours, copy, rules. Every bullet carries its handoff section
number. It was written on 2026-12-06, before any production code of the takeover, as
`docs/design/quiz-v2-takeover.md` §1b asks. It is the checklist each slice is verified against;
re-read the sections a slice touches before its report.

How it was read: the prose of sections 1–12 and Appendices A–C was read end to end from the
bundle (the embedded design files and base64 assets stripped out, nothing else). "Questions" at
the end of a section are things the text leaves unclear or that contradict another source; they
are for Jack, not guesses. The order of authority is the takeover brief's §3: the handoff wins
on screens, layout, copy, motion and type UI; `quiz-v2.md` and `quiz-v2-handoff.md` win on
product, backend and learning; the brief's §4 deviations and §7 screen sizes beat the handoff.

---

## Read first (the unnumbered opening)

- Branch `feat/quiz-v2` (PR #985) on PR #866. Quiz v2 is its own system: `backend/services/quiz_v2/`,
  `frontend/src/components/quizV2/`, its router, its tables, the `quiz_v2` flag. The old quiz
  (`components/quiz/`, `services/quiz/`, the "W7" port) is the untouched flag-off path. (Read first)
- The handoff wins on screens, layout, copy, motion and question-type UI. The spec
  `docs/design/quiz-v2.md` (2026-12-03) and `quiz-v2-handoff.md` win on XP, mastery, evidence, data
  model, models, dictation, flags and commits. Where handoff §6 or §10 disagrees with the spec,
  the spec wins. (Read first)
- XP display: keep the three XP animations (float after each Check, counting top-bar total,
  counting summary total) but show the spec's mastery XP (spec §9.4), which can go down. (Read first)
- Wager captions: keep the three options and the captions "Set before you check" and "Hints
  used: wager set to Unsure."; show no stakes text ("+10 if right, −5 if wrong", "+25 / −15",
  "No bonus, no loss"). Other old-XP copy (Quick Reviews' "No wager, no XP lost", the retry
  intro's "No wager this time") is to be listed and kept until the owner answers. (Read first)
- Rules for the implementer: do not assume, look it up; the design source beats this document;
  if still unclear, stop and ask. Play the prototype first. The design beats earlier repo
  decisions (the W7 work). Copy is final and verbatim. BIO 201, Meiosis, Mitosis, Maya Ellis,
  "Lecture 7, slide 9", Prof. Alvarez, Midterm 2 and every question are fixtures, never
  hard-coded into production. Answers never reach the browser before the student submits; the
  prototype grades in the browser only because it has no server. (Read first)

## 1. What the file is

### 1.1 What is inside this file

- Every embedded file is a `<script type="application/x-sapling-file">` element near the end,
  with its path in `data-path`. Text files are plain text with `</script` stored as `<\/script`;
  binaries are base64. Appendix B is the manifest. (1.1)

### 1.2 Unpack it and play the prototype

- The unpack is a Node 18+ one-liner writing to `sapling-quiz-design/`; the prototype is then
  served with `python3 -m http.server 4173` from `sapling-quiz-design/project`. (The repo already
  holds the unpacked files in `docs/design/quiz-v2-reference/`; the brief says not to unpack.) (1.2)
- `Quiz Simulation.dc.html` is the whole journey: Study Hub → Quiz Builder → Quiz Setup →
  Session start → Building your quiz → 28 questions of all 26 types → Retry round → Session
  summary. `?screen=start` opens Session start; `?screen=resume` resumes at question 5 with 4:12
  elapsed. (1.2)
- The dark panel on the right is a reviewer simulator: it forces outcomes (Correct / Partly /
  Wrong / Can't check), jumps to any question or screen and fast-forwards the stopwatch. (1.2)
- Each page file shows all its frames stacked, each 1440×900 and interactive; `#<frame-id>`
  scrolls to one (for example `Quiz Setup.dc.html#s-types`). (1.2)
- The reference capture script uses a 1440×900 viewport at `deviceScaleFactor: 2`, full-page
  shots of the seven page files, then the Simulation at `1440 + 268` × 924 (room for the reviewer
  panel), waiting 2600ms per jumped screen and 900ms per question Q1–Q28. A hand-played session
  recorded on video is the reference for every transition in §5. (1.2)
- Never build: the Simulator panel (outcome buttons, Jump to question, Jump to screen, stopwatch
  fast-forward, Restart); the black coach-mark pills with a pulsing dot and the "Not part of this
  simulation…" toast; the 200px green sidebar of `SideNav.dc.html`; the explanatory text blocks
  above each page's frames ("Quiz Setup · Three ways into a quiz", "Launcher: choose it
  yourself", "Practice the way you'll be tested"); `support.js`, `sapling-graph.js`,
  `sapling-path.js` (design runtime and stand-ins for repo code). (1.2)

### 1.3 Source of truth, in order

- Order: (1) `Quiz Simulation.dc.html`, the single source of truth for the session; (2) the page
  files and `qtype-previews.js`; (3) this document, for what the prototype cannot show (server,
  persistence, AI generation and grading, responsive layout in the real shell, edge cases, the
  Hub progress animation of §8.6); (4) the repo's design system, used wherever it gives the same
  result, the design winning where it differs. (1.3)
- Superseded and deliberately left out: `Quiz Shell.dc.html`, `Quiz Components 7.1–7.18*`,
  `quiz-kit.js`, `quiz-data-4.js`, `quiz-data-5.js`, `Quiz Component Library`, `Quiz Session`,
  `Quiz Prototype 2`, `Quiz Start Compare`, `Quiz Retry Round`, `Sapling Quiz - All Screens*`,
  the v1 `Study Hub` / `Study Guide` / `Settings`, Quiz Launcher 1–6, the old `HANDOFF.md`, the
  original `sapling_quiz_spec.md`. (1.3)
- Exam Twin mode (timed exam wrapper with marks) is gone from the design: the session has a
  stopwatch with a recommended time; practice from a past exam is the Builder's 8.x flow and runs
  as a normal session. The Definitive / Mixed / Conceptual selector is replaced by the
  question-type picker and its presets. (1.3)
- Two edits were made to the bundled copies: links to removed files were repointed (Hub's Start
  quiz and the Builder's quiz links open `Quiz Simulation.dc.html?screen=start`; the old SideNav
  Study link opens `Study Hub v3.dc.html`), and the Knowledge Tree page now skips prerequisites
  it cannot find instead of crashing. Nothing else was changed. (1.3)

### 1.4 Earlier repo decisions this design reverses

- Top bar now shows the live XP total with a gold star (counting down as well as up), the
  floating XP change after every graded answer (no separate float for hints) and the stopwatch.
  The prototype's "N in a row!" streak burst is off (`burstOn: false`): do not build it, and
  there is no day-streak in the session top bar. The server is the authority for XP. (1.4)
- The wager is in: Unsure / Fairly sure / Certain, required before Check, keys 1–3, forced to
  Unsure after a hint. It is the A127/A132 confidence signal (Unsure→low, Fairly sure→medium,
  Certain→high) with no XP effect of its own (spec §9.4). (1.4)
- Layout: a 1000px column on the page background, answer components in raised cards, the
  feedback banner below; measured from the prototype. (1.4)
- All 26 types are first-class: generated, verified, served, graded and evidenced end to end.
  Two attempts: a wrong or partly-right first attempt shows "Try again" with no XP change; the
  second attempt is final and reveals the answer. (1.4)
- Chips above a question are exactly the Simulation's: concept dot + name, source chip that
  opens the study guide, "Returning" and "Retry" tags. Mastery uses the app's four tiers and blob
  nodes; no plant-stage names anywhere. Separate Exam Twin start and summary screens are
  removed. (1.4)

## 2. Product and flows

- Every question is generated from the student's own uploaded documents, checked for accuracy
  before it is shown, tied to graph concepts, and graded with real partial credit; results feed
  mastery evidence, misconceptions, FSRS reviews and the study plan. (2)

### 2.1 Ways in and out

- Hub "Up next" card · Start quiz → Session start scoped to that concept, skipping Builder and
  Setup; close returns to the Hub. Hub header · Quiz Builder → Builder with `?from=hub`, back
  link "‹ Study Hub". Hub roadmap tile "⋯" · Quiz this concept → Setup with that concept. Hub
  Resume card · Resume quiz → the paused session at its current question, stopwatch restored. Hub
  · "5 Quick Reviews" → Quick Reviews page. (2.1)
- Study Guide · Quiz this concept / Quiz this section → Setup with the concept (and section
  focus). Knowledge Tree concept panel · Quiz this concept → Setup. Quick Reviews results · "Quiz
  Osmosis" (the weak concept) → Setup with it. (2.1)
- Builder: pick concepts (by unit, map, search, plain-language build) → tray → Set up quiz →
  Setup. Builder 7.10 (new course, no graph) · Start diagnostic → a 12-question diagnostic across
  every unit ("About 15 minutes") that seeds the graph. Builder 8.x: Upload → blueprint → set up
  practice → a saved practice set; starting it opens Session start. (2.1)
- Setup · Start quiz → Session start → Building your quiz → first question. (2.1)
- Session close (X) → "Leave session?" → Leave → back where it was opened from
  (`?from=hub|guide|tree|setup|reviews`, default Quiz Setup); the session is saved and appears as
  the Resume card. Summary · Back to study hub → Hub playing the §8.6 progress update. Summary ·
  Run it again → a new session, same scope and settings, new questions. (2.1)

### 2.2 The session, step by step

- Session start (focus mode): course and topic, a line with question count and time, the
  question types with counts, focus concepts with mastery %, the stopwatch toggle (only when the
  session did not come through Setup), Start session. (2.2)
- Building your quiz: four-step progress with a percentage bar, the source line ("From Lectures
  6 and 7"), study tips rotating every 3 s; advances on server progress; the first question
  appears as soon as it is ready. (2.2)
- Questions: top bar (close, progress bar "Question N of M", stopwatch, XP, shortcuts), concept
  and source chips, prompt, answer component, action bar (Hint with 3 pips, Study guide, wager,
  Skip, Check). Check → spinner → verdict banner with explanation and Continue (or Try again).
  Prerequisite questions come first with the note "Let's check the foundation first: Mitosis",
  then "Warm-up done. Now Meiosis." (2.2)
- Retry round only if something was missed: up to 5 missed questions chosen by how much fixing
  them helps; the rest go to Quick Review. No wager. "Skip to results" is allowed. (2.2)
- Summary: XP counting up, answer squares, stats, mastery bars per concept (before → after,
  leveled up), time-per-question chart against the recommended time, what you learned, confetti,
  Back to study hub / Run it again. (2.2)

### 2.3 Screen inventory and where each goes in the app

- Routes are suggestions; keep existing ones and keep `?from=` on every quiz route. Hub `/study`
  (frames `11-hub-resume`, `11-hub-no-resume`); Builder `/quiz` (`7-default` … `7-focus-menu`);
  practice `/quiz/practice` (`pe-upload` … `pe-library`, frames 8.1–8.6); Setup
  `/quiz/setup?concepts=…&from=…` (`s-concept`, `s-added`, `s-basket`, `s-launcher`, `s-types`,
  `s-noexam`); the type picker is a dialog inside Setup (`s-types`, `s-noexam` +
  `qtype-previews.js`). (2.3)
- Quick Reviews: `/quiz/reviews` for the list (`16-review-card`, `16-review-done`); the review
  questions run in the session shell (list: app shell; questions: focus mode). (2.3)
- Session start, Building, Questions, Retry round, Summary, Leave dialog: Simulation screens
  `start`, `loading`, `quiz`, `retryIntro`, `summary` at `/quiz/session/[attemptId]`, focus mode
  with the SideNav hidden (the existing `data-quiz-session` pattern). (2.3)
- Study Guide additions (frame "10 – Study Guide – Meiosis with quiz additions"), Knowledge Tree
  concept panel (`components/screens/Tree.tsx`), Settings · Quiz section (frame "11 – Settings –
  Quiz section", `components/screens/Settings.tsx`): all app shell + SideNav. (2.3)
- Question: the brief's C2 keeps the spec's `session_id` and `/api/quiz/v2`; `/quiz/session/[id]`
  is the UI route only. `main` deleted the standalone Tree page (03a03be42, "its tools live on the
  dashboard's graph"), so where does the Knowledge Tree's "Quiz this concept" land once the base
  catches up? (2.3)

## 3. Layout, the real sidebar, and scaling

### 3.1 How to read the 1440×900 frames

- Every frame is drawn at 1440×900 CSS px, 1×: the reference viewport, not a fixed canvas. (3.1)
- The prototype scales the Simulation to sit beside its panel:
  `scale = min((innerWidth − 268) / 1440, (innerHeight − 24) / 900)`. Production never scales
  with `transform` or `zoom`; layouts are fluid, text stays at its designed px size, browser zoom
  must work. (3.1) (Hence the brief's 1708×924: 1440 + 268 by 900 + 24 gives scale 1.)
- The 200px green sidebar in page frames is a stand-in from `SideNav.dc.html`; use the repo's
  real `SideNav` / `ShellFrame` / `TopNav` (floating rail, collapse, top-nav setting,
  NavFeatureGate). Everything to its right is the design. (3.1)

### 3.2 Two chrome modes

- App shell: Hub, Builder (incl. practice from files), Setup and its picker dialog, Quick Reviews
  list and results, Study Guide, Knowledge Tree, Settings. The frame minus the 200px stand-in maps
  onto the shell's main column and reflows to the width the shell gives it. (3.2)
- Focus mode: Session start, Building, every question, feedback, study guide drawer, shortcuts
  popover, leave dialog, retry intro, retry round, summary, and the questions of a Quick Review.
  Full viewport, no SideNav, no TopNav, no app top bar; reuse `data-quiz-session`. The only ways
  out are the session's close (X) and the summary's buttons. Browser Back from a question opens
  the Leave dialog. (3.2)

### 3.3 Focus-mode geometry

- Header 76px: grid `[X 40px] [progress bar + "Question N of M" 1fr] [stopwatch 200px] [★ XP]
  [? 30px]`, gap 28, padding 0 40. Footer 100px: grid `1fr auto 1fr`, padding 0 40, holding
  `[Hint ●●● · Study guide] [Unsure | Fairly sure | Certain] [Skip · Check]`. Both fixed height;
  only the middle scrolls. (3.3) (The brief's §4 resizes these to 60 and 76.)
- Question column `width: min(1000px, 100vw − 80px)`, centred; chips row, prompt, answer
  component and verdict banner all use the column width. The prototype's literal `width:1000px`
  means "the column". (3.3)
- Study guide drawer 420px, slides over the right, 12% ink scrim behind it. (3.3)
- Components on a fixed 1000-wide space keep it and scale to the column through an SVG `viewBox`
  or bounding-box pointer conversion (as `cvPt` and `posDown` do): Connect lines 1000×260,
  Position track 1000×230 with markers at `40 + value × 920`, Sketch canvas 1000×300, data
  charts, diagram labels. Hit targets stay at least 44×44 CSS px. (3.3)
- Summary footer is 112px with the buttons centred; summary content follows the column rule. (3.3)

### 3.4 Responsive rules

- ≥ 1440: as designed; extra width is margin, the column stays 1000px. App-shell pages cap
  content at the design's width. (3.4)
- 1080–1439: the column shrinks (`100vw − 80px`); the header keeps all items and the stopwatch
  slot may shrink to its content. App-shell grids keep their columns and shrink (`minmax(0,1fr)`
  and `min-width:0` wherever text can truncate); side panels (Builder concept detail, Setup
  summary aside) keep their designed width while the main area shrinks. (3.4)
- 768–1079: header padding 24; the progress label may move under the bar; **the footer becomes
  two rows** (Hint/Guide/Skip/Check on one row, the wager centred above it). Two-column answer
  components (Connect, Sort buckets, Compare) keep their columns and reduce gaps. App-shell side
  panels become overlays/drawers and grids drop columns. (3.4)
- < 768: the app falls back to top nav. Quiz pages stay usable: single column, footer actions
  full width, drags also work by tap-to-pick, tap-to-place (the prototype has click-to-pick for
  Sort, Connect, Label, Build). (3.4)
- Height: below 760px tall the middle region scrolls and header and footer stay fixed; never
  clip the Check button. Summary, Session start and Building scroll as a whole when they do not
  fit. (3.4)
- Question: the brief's §7 beats this section and supports 11 desktop sizes from 1280 wide, so
  the 768–1079 and < 768 rows sit outside the supported list. The brief still names the two-row
  footer as a missed requirement. Is it to be built and tested below 1080 even though no
  supported viewport reaches it? (3.4)

### 3.5 Scaling checks before you call it done

- Visual diff of each focus screen at 1440×900 against the reference screenshots: layout boxes
  within 2px, colours exact. (3.5)
- Also check 1280×800, 1536×864, 1920×1080, 1366×768 and 1024×768: nothing overlaps, nothing
  truncates without an ellipsis and a full-text tooltip, no horizontal page scroll. (3.5)
- Browser zoom 80%–200% works; no `transform: scale` in production code. (3.5)
- Long content every component must survive by wrapping or scrolling inside its container: a
  400-character prompt, a 120-character option, a 60-character concept name, 8 Sort items, 6
  Connect pairs, a 10-sentence passage, a 3-part case, 12 time bars. (3.5)
- Fonts come from the app's `next/font` setup (SUSE, Aleo; IBM Plex Mono for numerals where the
  app uses it) with no layout shift on arrival. (3.5)

### 3.6 URL and history

- Every session has its own URL (`/quiz/session/[attemptId]`); a refresh resumes at the same
  question and phase because the server holds the state. (3.6)
- Browser Back while answering opens the Leave dialog and confirming leaves; Back on the summary
  goes to the Hub. (3.6)
- Two tabs on one session: the second shows a notice and is read-only until reloaded; the server
  rejects stale writes with 409 and the client shows "This quiz is open in another tab". (3.6)

## 4. Visual system

- Use the repo token when its value equals the design value; otherwise the design value, adding
  a token if it repeats. (4)

### 4.1 Colours

- The table lists 76 hexes with use counts. Most used: `#fdfcf9` 168 (`--bg-panel`,
  `--bg-input`), `#3f3b31` 148 (`--ink-600`, `--c-ink`), `#6f6857` 145 (no token), `#445d22` 136
  (`--brand-forest`), `#1a1814` 118 (`--ink-800`), `#e3ddd0` 89 (no token), `#ebe6dc` 85
  (`--ink-100`), `#f4f1ea` 75 (`--ink-50`), `#b25855` 55 (`--state-struggle`), `#3e6f8a` 53 (no
  token). (4.1)
- Hexes with no repo token (use the hex or add a quiz token) include `#6f6857`, `#e3ddd0`,
  `#3e6f8a`, `#5c5647`, `#2f4016`, `#b4562c`, `#688443`, `#8a3f3c`, `#2f5870`, `#eef4f7`,
  `#8a5a1c`, `#e6e1d6`, `#d8d1c2`, `#ebf1ea`, `#9cbb73`, `#5a7a2e`, `#b9cfdb`, `#c86a1e`,
  `#f8f1ee`, `#c9dbe4`, `#8a3f1e`, `#cfc7b6`, `#dfe8cf`, `#fbf3e6`. (4.1)
- Translucent ink for borders and scrims: `rgba(42,39,31, 0.08 / 0.10 / 0.12 / 0.14 / 0.18 /
  0.22 / 0.28)`; shadows are `rgba(25,37,11,…)`. (4.1)
- The one allowed deviation is contrast, for small text on a soft background only: `#6f6857` on
  `#f5d8d3` (4.12) → `--text-muted` `#696252`; `#3e6f8a` on `#dfe9ef` (4.43) → `--info`
  `#3a6984`; `#b4562c` on `#f7e6d8` (4.01) → `--warn` `#a34c26`; `#597536` on `#f7e6d8` (4.29) →
  `--accent` `#4e6a2d`. Fills, borders, icons and large text keep the design hex. Gold `#c89b5e`
  is never text on a light background (2.46:1): XP star, gold squares, decoration only. (4.1)
- Semantic roles (fill · text on it · button / 3D shadow): Correct "Nice work!" / retry "Fixed
  it" `#e1ecd7` · `#2f4016` · `#445D22` / `#2f4016`, answer squares `#3a7d4e`. Partly right
  "Almost there" `#f7e6d8` · `#8a3f1e` · `#b4562c` / `#8a3f1e`. Wrong "Not quite" `#f5d8d3` ·
  `#8a3f3c` · `#b25855` / `#8a3f3c`. Selected (before Check) `#f2f6ee` · `#1a1814`, border
  `#597536`, shadow `0 4px 0 #a1bc83`, lift −2px. Hint / info `#dfe9ef`, `#eef4f7` · `#2f5870` ·
  `#3e6f8a` / `#2f5870`. Retry round and XP `#fbf3e6` · `#8a5a1c` · `#c89b5e` / `#8a5a1c`.
  Mastery bars: track `#ebe6dc`, base `#445D22`, gain `#a1bc83`. (4.1)
- Concept colours Mitosis `#a1bc83` and Meiosis `#c89b5e` are fixtures; in production a
  concept's colour is its mastery-tier/course colour from the graph, never hard-coded. (4.1)

### 4.2 Typography

- SUSE (variable 100–900) for all UI text: base 14px / 1.5, antialiased, ink `#1a1814`; sizes 10
  (uppercase micro labels, letter-spacing 0.14em), 12, 13, 14, 15, 16, 17; weights 500/600/700/800. (4.2)
- Aleo for display: prompts and screen titles at 600, letter-spacing −0.015em, line-height
  1.1–1.25; sizes 64 (summary XP), 44, 40 (screen titles), 38, 34, 32, 30 (most prompts), 28, 26,
  24, 22, 20. (4.2)
- IBM Plex Mono 400/500/600 for numerals and chips in the repo; the quiz uses
  `font-variant-numeric: tabular-nums` for the stopwatch, XP and counters. Fonts load through
  `app/fonts.ts`. (4.2)
- Every chip and pill has `white-space: nowrap`; prose uses `text-wrap: pretty`, titles
  `text-wrap: balance`. (4.2)

### 4.3 Shape and the raised 3D style

- Radii: 999 (pills, progress bars, toggles), 14 (primary buttons, answer cards), 16 (verdict
  banner, canvases, panels), 12 (icon buttons, inputs), 10, 8, 6, 4. (4.3)
- Raised elements (options, drag cards, diagram labels, sequence items, buttons, segmented
  controls, Lock in, toolbar, slider thumbs): 1.5px border `rgba(42,39,31,0.14)`, background
  `#fdfcf9`, solid bottom shadow with no blur `0 4px 0 #e3ddd0` (neutral) or `0 4px 0 #2f4016`
  (under primary green). Pressed: `translateY(3px)`, shadow to `0 1px 0` or none. Hover:
  `filter: brightness(1.05)` on filled buttons, `#f4f1ea` or `#ebe6dc` on quiet ones. (4.3)
- Text inputs and text areas stay flat: border, no bottom shadow. Hairlines
  `rgba(42,39,31,0.10)`, stronger `0.14` / `0.18`. (4.3)
- Elevated surfaces (dialogs, popovers, drawer): `0 20px 48px rgba(25,37,11,0.18)`,
  `-12px 0 32px rgba(25,37,11,0.06)`. Dragged items: `0 14px 28px rgba(25,37,11,0.18), 0 4px 0
  #a1bc83`. (4.3)
- Question: the brief's §4 says the concept chip "should be 15px/700 per §4.3" and the source
  chip pad-left 14, but §4.3's prose states neither value. They must come from the design source;
  to be confirmed against `Quiz Simulation.dc.html`. (4.3) Settled: both are at Quiz
  Simulation:218–219; see the last section.

### 4.4 Icons and illustrations

- Icons at `assets/icons/{tone}/{name}.svg`, every tone the same 24×24 path recoloured. 29
  names: achievements, bulb, calendar, check, chevron-down, chevron-left, chevron-right,
  chevron-up, clock, clover, cross, error, file, home, leaf, library, lock, mic, minus,
  nofitication (sic, keep the name), plus, search, send, setting, social, stop, study, target,
  trees. (4.4)
- 12 tones: white `#ffffff`, muted `#6f6857`, dim `#3f3b31`, ink `#1a1814`, forest `#445D22`,
  accent `#597536`, plum `#7A4A78`, warn `#b4562c`, info `#3e6f8a`, err `#a83a3a`, positive
  `#3a7d4e`, gold `#c89b5e`. One `QuizIcon` inlines the path with `fill="currentColor"`. No CSS
  `mask` icons: they rendered as solid squares in captures. (4.4)
- Many session glyphs are inline SVG paths in the markup (type icons in `TYPES`, stat icons,
  stopwatch, star): copy the paths exactly. (4.4)
- Illustrations (`assets/illustrations/*.svg`) are used in the Builder and Setup: by-unit, map,
  course-bio/math/phil, diagnostic, grp-*, len-quick/standard/deep, mode-practice/exam,
  quick-review, smart-groups. Logos: use the repo's. Concept nodes: the repo's `ConceptNode` /
  `blobShape` (`sapling-graph.js` is a port of `lib/graph/blobShape.ts`). (4.4)

## 5. Motion, transitions and timing

- Motion is part of the design. Under `prefers-reduced-motion: reduce`: movement becomes a 120ms
  opacity fade, confetti is skipped, count-ups jump to their final value, only state colour
  changes remain. Reuse `components/study/hubMotion.ts` and `useCountTo.ts`. (5)

### 5.1 Screen to screen

- Any screen change (`go()`): the current screen fades to opacity 0; after 230ms the new one
  mounts and fades in with `transition: opacity .22s ease`. Arriving on the Builder shows its
  skeleton for 1100ms. Arriving on the summary waits 350ms before count-ups and bars start
  (`sumReady`). (5.1)
- Question to next question (`slideTo()`): out to `translateX(-48px)` and opacity 0 over 190ms
  `ease-in`; the next is placed at `translateX(48px)`, opacity 0, no transition, and over the
  next two animation frames animates to `none` / 1 with `transform .32s cubic-bezier(.2,1,.4,1),
  opacity .32s ease-out`. Used for Continue, Skip and the retry round. (5.1)
- Session start: each question-type row enters with `qs-up .5s cubic-bezier(.2,1.2,.4,1) both`,
  staggered by its own `delay`; Start session is a raised primary button. (5.1)
- Building your quiz: four steps, the next one active every 1400ms (active = weight 600, done =
  detail text shown, pending = opacity 0.5); bar `transition: width .7s cubic-bezier(.4,0,.2,1)`;
  500ms after the fourth step, the first question. Tips rotate every 3000ms (fade out 250ms, swap,
  fade in). Skeleton shimmer `qs-skel 1.6s linear infinite`. In production the steps follow
  server progress events with the same minimum on-screen time per step. (5.1)
- Retry intro: missed-question items enter with `qs-up`, staggered `0.15s + i × 0.1s`. (5.1)
- Summary: XP counts from 0 to the net XP, every 30ms by `max(1, round(|remaining| / 14))`.
  Answer squares `qs-sq` at `0.4s + i × 0.08s` (retry squares continue the sequence). Mastery
  gain `transition: width 1.2s cubic-bezier(.3,1,.4,1) .5s`. Time bars `height .9s
  cubic-bezier(.3,1,.4,1)` at `0.5s + k × 0.03s`. 70 confetti pieces fall once (`qs-fall`,
  2.2–3.8s each, start delay 0–0.9s, colours `#688443 #a1bc83 #c89b5e #3e6f8a #b25855 #e1ecd7`,
  6–12 × 10–18px). "What you learned" paragraphs `qs-up .5s` at 0.6s and 0.8s. (5.1)

### 5.2 Inside a question

- Answer component appears with `qs-up .4s cubic-bezier(.2,1.2,.4,1) both`. (5.2)
- Check: a 14px spinner (`qs-spin .7s linear infinite`) with the label kept; the wager dims to
  opacity .55. The prototype resolves deterministic types in about 750ms; production waits for the
  server, shows "Checking…" after 1.5s and times out at 20s into "Couldn't check this answer". (5.2)
- Verdict: wrong shakes the answer component, `qs-shake .45s ease` (−10, +9, −6, +4px); correct
  pops, `qs-pop .4s ease` (0.97 → 1.015 → 1); partly has no motion. The banner enters below with
  `qs-up .4s cubic-bezier(.2,1.2,.4,1) both`; its icon disc pops with `qs-sq`. (5.2)
- XP change: floats up from the header counter with `qs-float 1.1s ease-out` (rises 48px, in by
  15%, out by 100%); green `#3a7d4e` for gains, neutral grey `#6f6857` for losses and for 0 (no
  red). The counter ticks toward the new total every 30ms by `max(1, round(|diff| / 6))`, down as
  well as up. (5.2)
- Hint used: the card flips in under the prompt and a pip fills; the wager snaps to Unsure and
  the other two disable with "Hints used: wager set to Unsure." The prototype's "−2 XP" float
  from the Hint button is not built. (5.2)
- Skip: locked shows a lock icon; clicking before 3 hints shows "Use all 3 hints to unlock
  Skip."; after the third hint it unlocks (opacity 1). Skipping slides to the next question and
  shows "Skipped. It comes back at the end." (5.2)
- Notifications: one at a time, centred under the header at top 88px, `qs-note .22s
  cubic-bezier(.2,.7,.2,1)` (from −8px). Plain notes close after 3200ms; sticky ones (time
  reached) wait for "Got it". Tones: info (bulb), warn (error), positive (check), time (clock). (5.2)
- Drawer: scrim `qs-fade .2s`; drawer `qs-drawer .32s cubic-bezier(.2,1,.4,1)`. Leave dialog:
  scrim `qs-fade`, card `qs-dialog .28s cubic-bezier(.2,1.2,.4,1)` (from 14px down, 0.96 scale).
  Shortcuts popover `qs-dialog .2s`. (5.2)
- Progress bar: width `.6s cubic-bezier(.3,1.3,.5,1)` (slight overshoot); colour to gold
  `#c89b5e` in the retry round over `.3s`; min width 16px; inner shadow `inset 0 -4px 0
  rgba(0,0,0,.14)`. (5.2)
- Pressing anything raised: `translateY(3px)`, shadow to `0 1px 0` or none, transitions
  80–120ms. Toggle knob `left 160ms ease` (Setup) / `200ms cubic-bezier(0.3,0.7,0.3,1.2)`.
  Segmented controls and switches animate background, colour and shadow over 200ms. Dropdowns
  open with `qs-drop 180ms cubic-bezier(0.2,0.8,0.2,1)`. (5.2)
- Not built: the reviewer coach marks and `qs-pulse` for them. (5.2)

### 5.3 Answer components

- Sequence / ranking: pointer drag, rows 68px apart (`STEP`); the dragged row follows the
  pointer 1:1 vertically (clamped to the list ±20px), lifted; the others move with
  `transform .28s cubic-bezier(.2,1.3,.4,1)`; on release the row settles from where it was dropped
  (transitions off for one frame, then on); velocity gives a slight tilt. Keyboard: focus a row,
  Space to lift, ↑/↓ to move, Space to drop. (5.3)
- Sort, Build, Label: HTML5 drag and drop plus click-to-pick then click-to-place; the picked
  card takes the selected tone and lifts; buckets highlight on drag-over; chips land with `qs-sq
  .25–.35s`. Connect: click left then right (or drag), each link a coloured curve. (5.3)
- Position: pointer drag on a 1000-unit track; markers move with `left .25s
  cubic-bezier(.2,1.2,.4,1)` except while dragged. Manipulate: the slider thumb moves through
  stages and the diagram updates per stage. (5.3)
- Predict & reveal: choose, then Lock in; after 2000ms of reveal animation the answer is checked
  automatically. Lock in needs a wager first: "Set how sure you are first." (5.3)
- Sketch: pen 4px `#445D22` round caps; eraser 26px (destination-out); stroke count drives
  "answered"; after checking the model curve is overlaid. (5.3)
- Explain / Scenario mic: idle → recording (seconds counter every 1s) → transcribing (1400ms
  spinner) → text appended. Dialogue: Send appends the bubble; a follow-up shows a typing
  indicator (three dots, `qs-dot 1s infinite` at 0, .15, .3s) for 1100ms, then the reply. (5.3)
- Hint cards flip down from the top edge: `qs-flip .45s ease both` (perspective 600px, rotateX
  −80° → 0, fade in), `transform-origin: top`; stacked under the prompt numbered 1–3 "with the
  total cost shown on the right of the hints header". (5.3)
- Type picker previews: each a 296×170 looping animation, 3.8s per loop, a cursor answering a
  real example; port as a component, keep timings and content. (5.3)
- Question: "the total cost shown on the right of the hints header" is old-XP copy; the brief's
  §5f says hide the cost and keep the pips. Confirm the header shows nothing in its place. (5.3)

### 5.4 Timers and clocks

- The stopwatch ticks every 1s only while on a question, not paused, no dialog open, and the
  screen fully visible; time is also attributed to the current question (`qTimes`). (5.4)
- Recommended time = sum of per-type seconds. On reaching it, one sticky notification: "You've
  reached the recommended time" / "Keep going if you need to. Your time on each question is still
  tracked." / "Got it". Not shown if the stopwatch is hidden. (5.4)
- The stopwatch can be paused, hidden (a small "Show" button remains) and turned off at Session
  start or in Setup. (5.4)

### 5.5 Recommended seconds per question type

- mc 45 · tf 30 · fill 45 · short 75 · order (Sequence) 60 · sort 75 · connect 75 · diagram
  (Label) 75 · predict 60 · build 60 · highlight 60 · flaw 75 · compare 105 · position 60 · calc
  105 · manip 60 · sketch 75 · rank 60 · explain 150 · dialogue 150 · why (Answer + reason) 75 ·
  data 90 · scenario 120 · case 180 · passage 210 · design 120 · steps (Worked problem) 150. (5.5)
- That is 27 rows: the 26 types plus `rank` ("Rank & judge"). The session's recommended time is
  the sum over its questions (28 in the fixture); Session start shows "N min recommended", or
  "Untimed" with the stopwatch off. (5.5)

### 5.6 Keyframe catalogue

Verbatim, 24 keyframes. Quiz Simulation (16):

- `qs-spin{to{transform:rotate(360deg)}}` — used `.7s`, `.8s`, `0.9s linear infinite`. (5.6)
- `qs-up{from{transform:translateY(28px);opacity:0}to{transform:none;opacity:1}}` — `.22s ease
  both`, `.2s both`, `.35s both`, `.35s ease both`, `.3s both`, `.3s ease both`. (5.6)
- `qs-shake{0%,100%{transform:none}20%{transform:translateX(-10px)}40%{transform:translateX(9px)}60%{transform:translateX(-6px)}80%{transform:translateX(4px)}}`. (5.6)
- `qs-pop{0%{transform:scale(.97)}50%{transform:scale(1.015)}100%{transform:none}}`. (5.6)
- `qs-float{0%{transform:translateY(0);opacity:0}15%{opacity:1}100%{transform:translateY(-48px);opacity:0}}`
  — `1.1s ease-out both`, `1.2s ease-out both`. (5.6)
- `qs-burst{0%{transform:translate(-50%,12px) scale(.6);opacity:0}18%{transform:translate(-50%,0) scale(1.1);opacity:1}30%{transform:translate(-50%,0) scale(1)}80%{opacity:1}100%{transform:translate(-50%,-16px);opacity:0}}`
  — `1.8s ease both`. The streak burst: not built (1.4). (5.6)
- `qs-fall{0%{transform:translateY(-60px) rotate(0)}100%{transform:translateY(980px) rotate(720deg)}}`
  — `{{ c.dur }} cubic-bezier(.3,.6,.6,1) {{ c.delay }} both`. (5.6)
- `qs-sq{0%{transform:scale(0);opacity:0}70%{transform:scale(1.18);opacity:1}100%{transform:scale(1);opacity:1}}`
  — `.25s both`, `.35s .15s both`, `.35s both`, `.35s ease both`, `.3s both`, `.4s .1s both`. (5.6)
- `qs-fade{from{opacity:0}to{opacity:1}}` — `.2s`, `.3s`, `.5s both`. (5.6)
- `qs-dialog{from{transform:translateY(14px) scale(.96);opacity:0}to{transform:none;opacity:1}}`
  — `.28s cubic-bezier(.2,1.2,.4,1) both`, `.2s both`. (5.6)
- `qs-pulse{0%,100%{box-shadow:0 0 0 0 rgba(104,132,67,.55)}50%{box-shadow:0 0 0 12px rgba(104,132,67,0)}}`
  — `1.6s infinite`. Coach marks only: not built (5.2). (5.6)
- `qs-flip{from{transform:perspective(600px) rotateX(-80deg);opacity:0}to{transform:none;opacity:1}}`
  — `.45s ease both`. (5.6)
- `qs-dot{0%,100%{opacity:.3;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}` — `1s
  infinite`, `1s .15s infinite`, `1s .3s infinite`. (5.6)
- `qs-drawer{from{transform:translateX(100%)}to{transform:none}}` — `.32s
  cubic-bezier(.2,1,.4,1) both`. (5.6)
- `qs-skel{0%{background-position:-400px 0}100%{background-position:400px 0}}` — `1.6s linear
  infinite`. (5.6)
- `qs-note{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translate(-50%,0)}}`
  — `.22s cubic-bezier(.2,.7,.2,1) both`. (5.6)

Quiz Setup (5):

- `qt-fade{from{opacity:0}to{opacity:1}}` — `.2s both`. (5.6)
- `qt-pop{from{opacity:0;transform:translateY(16px) scale(.97)}to{opacity:1;transform:none}}` —
  `.22s` and `.3s cubic-bezier(.2,1.2,.4,1) both`. (5.6)
- `qt-up{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}` — `.25s`,
  `.35s`, `.3s both`. (5.6)
- `qt-shim{0%{background-position:-400px 0}100%{background-position:400px 0}}` — `1.2s linear
  infinite`. (5.6)
- `qt-spin{to{transform:rotate(360deg)}}` — `.8s linear infinite`. (5.6)

Quiz Launcher 7 (3):

- `qs-drop{from{opacity:0;transform:translateY(-6px) scale(0.98)}to{opacity:1;transform:none}}`
  — `180ms cubic-bezier(0.2,0.8,0.2,1)`. (5.6)
- `pe-spin{to{transform:rotate(360deg)}}` — `.8s linear infinite`. (5.6)
- `pe-scan{from{top:6%}to{top:92%}}` — `1.8s ease-in-out infinite alternate`. (5.6)

- Question: §5.2 gives `qs-up .4s cubic-bezier(.2,1.2,.4,1) both` for the answer component and
  the banner and §5.1 gives `.5s cubic-bezier(.2,1.2,.4,1)` for Session start rows, but neither
  appears in this catalogue's "used as" list for `qs-up`. The source decides; §5.7 below is the
  per-line record. (5.6)

### 5.7 Every animation and transition, with source line

192 entries generated from the embedded sources; line numbers are the files as embedded. The
table itself is the record. What it pins, by file:

- Quiz Simulation (142 entries, lines 42–827). Screen fade `opacity .22s ease` (:42). Coach
  marks `qs-pulse 1.6s infinite` (:49, :81, :91; not built). Builder skeleton `qs-skel 1.6s
  linear infinite` (:61–68). Session start rows `qs-up .5s cubic-bezier(.2,1.2,.4,1) both`
  (:113); its toggle `background 160ms ease` + knob `left 160ms ease` (:136); Start session
  `transform 80ms,box-shadow 80ms` (:139). (5.7)
- Loading: `qs-up .4s ease both` (:150); bar `width .7s cubic-bezier(.4,0,.2,1)` (:156); step
  `opacity .4s` (:161); done tick `qs-sq .35s ease both` (:163); spinner `qs-spin .8s linear
  infinite` (:164); tip `opacity .25s ease` (:174). (5.7)
- Header: progress `width .6s cubic-bezier(.3,1.3,.5,1),background .3s` (:189); XP float
  `qs-float 1.1s ease-out both` (:210). Column slide `{{ slideTr }}` (:217, :229). "Skipped
  earlier" `qs-fade .3s both` (:220); wager chip `qs-sq .35s ease both` (:224); prompt block
  `qs-up .35s ease both` (:231); "How to answer this question" button `background .15s,
  border-color .15s` (:238) and its popover `qs-up .22s ease both` (:240); answer component
  `{{ ansAnim }}` (:250). (5.7)
- Options (:266, :296, :321–325): `background .2s,border-color .2s,box-shadow .12s,transform
  .12s`, `border .15s`, marks `qs-sq .35s both`. Mic `background .2s` (:305, :383), "Recording"
  dot `qs-dot 1s infinite` (:309, :387), "Transcribing…" `qs-spin .7s linear infinite` (:310,
  :388). Reveals "Model answer:" / "Answer:" `qs-fade .3s both` (:315, :372, :377). (5.7)
- Type internals: sequence rows `{{ r.tr }}` (:337) with marks `qs-sq .35s` and "Should be"
  (:340–341); label `all .15s` / `all .2s` (:355, :365); explain rubric rows `qs-up .35s both`
  (:394, :396); sort `all .15s`, buckets `background .2s,border-color .2s`, chips `qs-sq .3s`
  (:402–409); connect `all .15s` (:421, :424); predict `all .15s` (:431), "Lock in prediction"
  `qs-sq .3s both` (:433), reveal `qs-up .45s ease both` (:437); build `all .2s` / `all .15s`,
  chips `qs-sq .25s both` (:447–452); highlight `background .2s` (:457); flaw `background .2s`
  (:462), "Your fix" `qs-up .3s both` (:464); compare cells `qs-sq .35s both` (:472); position
  markers `{{ m.tr }}` (:483); steps `background .2s` (:493); calc "Show your working"
  `transform .2s` (:506) and panel `qs-up .3s both` (:508); sketch overlay `qs-fade .5s both`
  (:543); dialogue bubbles `qs-up .3s both` (:560) and dots `qs-dot 1s` at 0 / .15s / .3s
  (:561). (5.7)
- Hints and feedback: hint card `qs-flip .45s ease both` (:578); panels `qs-up .3s ease both`
  (:596, :605); verdict banner `qs-up .4s cubic-bezier(.2,1.2,.4,1) both` (:615) with icon discs
  `qs-sq .4s .1s both` (:616–618). (5.7)
- Footer: Hint button `transform 80ms,box-shadow 80ms` and pips `background .25s` (:634); hint
  float `qs-float 1.2s ease-out both` (:635; not built); source and guide buttons `transform
  80ms,box-shadow 80ms` (:638, :639); wager block `opacity .3s` (:641); wager segment
  `background-color 200ms ease,color 200ms ease,box-shadow 200ms ease,transform 160ms ease`
  (:644); Skip `transform 80ms,box-shadow 80ms` (:652) and its note `qs-up .2s both` (:657);
  Check `background .2s,transform 80ms,box-shadow 80ms` (:659) with spinner `qs-spin 0.9s linear
  infinite` (:660); Why `transform 80ms,box-shadow 80ms` (:663); Continue / Try again `qs-sq .35s
  .15s both` (:664). (5.7)
- Overlays: drawer scrim `qs-fade .2s both` (:670), drawer `qs-drawer .32s
  cubic-bezier(.2,1,.4,1) both` (:671); shortcuts `qs-dialog .2s both` (:685); streak burst
  `qs-burst 1.8s ease both` (:694; not built); leave scrim `qs-fade .2s both` (:814) and card
  `qs-dialog .28s cubic-bezier(.2,1.2,.4,1) both` (:815); notification `qs-note .22s
  cubic-bezier(.2,.7,.2,1) both` (:827). (5.7)
- Retry intro and summary: `qs-up .45s ease both` (:704, :731), `qs-up .4s ease both` (:712,
  :750); squares `qs-sq .4s ease both` (:742, :744); "Leveled up" `qs-sq .4s 1.4s both` (:764);
  gain `width 1.2s cubic-bezier(.3,1,.4,1) .5s` (:768); time bars `height .9s
  cubic-bezier(.3,1,.4,1) {{ b.delay }}` (:786); learned paragraphs `qs-up .5s .6s ease both` /
  `.8s` (:797, :798); confetti `qs-fall {{ c.dur }} cubic-bezier(.3,.6,.6,1) {{ c.delay }} both`
  (:807). (5.7)
- Quiz Setup (18 entries, lines 113–233): `transform 120ms ease,box-shadow 120ms ease` (:113);
  toggles `background 200ms ease` + `left 160ms ease` (:162, :165); Start Quiz `transform 80ms
  ease,box-shadow 80ms ease` (:175); picker scrim `qt-fade .2s both` (:180) and dialog `qt-pop
  .3s cubic-bezier(.2,1.2,.4,1) both` (:182); `all .15s` (:190, :215, :218); AI status `qt-up
  .25s both` with `qt-spin .8s linear infinite` (:197, :198); shimmer `qt-shim 1.2s linear
  infinite` (:199, :200); `qt-up .3s` / `.35s both` (:204, :206); `qt-pop .22s
  cubic-bezier(.2,1.2,.4,1) both` (:233). (5.7)
- Quiz Launcher 7 (23 entries, lines 97–565): raised press `transform 80ms ease,box-shadow 80ms
  ease` (:97, :169, :216 Previous, :217 Next, :225, :356 Set up quiz) and `120ms` (:230); menus
  `qs-drop 180ms cubic-bezier(0.2,0.8,0.2,1)` (:104 Course, :144, :175 Focus on); segments
  `background-color 200ms ease,color 200ms ease,box-shadow 200ms ease,border-color 200ms
  ease,transform 160ms ease` (:106, :146, :154, :177, :190); toggle `background-color 200ms ease`
  + `left 200ms cubic-bezier(0.3,0.7,0.3,1.2)` (:327); `pe-scan 1.8s ease-in-out infinite
  alternate` (:472); `pe-spin .8s linear infinite` (:482); `background .15s,border-color .15s`
  (:511); stopwatch toggle `background 200ms ease` + `left 160ms ease` (:545); `{{ x.anim }}`
  (:565). (5.7)
- Study Hub v3 (7 entries): segments as above (:64, :69, :118); `transform 120ms ease` (:97);
  `background-color 160ms ease` (:176); tile menu `qs-drop 180ms cubic-bezier(0.2,0.8,0.2,1)`
  (:206); `filter 140ms` (:280). Settings v2 (2 entries): segments "Hints before skip" (:80) and
  "Skip anytime" (:81). (5.7)
- Values written `{{ … }}` are computed in the page's script: `slideTr`, `ansAnim`, `r.tr`,
  `m.tr`, `qt.delay`, `b.delay`, `c.dur`, `c.delay`, `x.anim`. (5.7)
- Question: Quick Reviews, Study Guide v2 and Knowledge Tree have no rows in the table. Either
  they have no animation or transition, or the generator missed them; to be checked in the source
  before slices 6 and 8. (5.7)
- Question: Check's spinner is `qs-spin .7s linear infinite` in §5.2 and `qs-spin 0.9s linear
  infinite` at Quiz Simulation:660 here. The source line wins (0.9s); §5.2's .7s is the mic's
  "Transcribing…" spinner (:310). (5.7) Confirmed in the source; see the last section.

## 6. Session rules

- The rules are what the Simulation's `check()`, `apply()`, `useHint()`, `skip()`, `pickRetry()`,
  `cont()` and summary code implement. In production the server decides every outcome and number
  and the client renders it; optimistic changes only where noted. (6)

### 6.1 Question state machine

- answer → Check → checking → feedback(tryAgain) → Try again / Hint → answer (attempt 2); or →
  feedback(final) → Continue → next question | retry intro | summary; or → error ("Couldn't check
  this answer. Your answer is saved." · Try again → checking). Attempt 1 wrong or partly right
  changes no XP. Skip (after 3 hints) → next question; the skipped one moves to the end, tagged
  "Returning". (6.1)
- Check is enabled only when the answer is complete for its type and a wager is set (not needed
  in the retry round). Enter = Check; in feedback Enter = Continue / Try again. While checking,
  every input is locked and the wager dims. (6.1)
- Final feedback shows the right answer in place: right items green with a check, wrong ones
  coral with a cross, correct positions as ghost outlines. The banner shows the verdict label,
  the XP change and the explanation. "Why?" / "Hide why" toggles a longer explanation box under
  the component. "Study guide" becomes "Review in study guide" and opens the drawer at the cited
  section. (6.1)

### 6.2 Attempts and verdict labels

- Attempt 1 correct: "Nice work!" · XP change · explanation · Continue (green). Attempt 1 partly
  right: "Almost there" · "Attempt 1 of 2" · "Not quite yet. Take another look, use a hint if you
  need one, and try once more." · Try again (orange). Attempt 1 wrong: "Not quite" · "Attempt 1
  of 2" · same text · Try again (coral). (6.2)
- Attempt 2 correct: "Got it" · XP change · explanation · Continue. Attempt 2 partly / wrong:
  "Here's the right answer" · XP change · explanation, answer revealed in the component ·
  Continue. Retry round correct: "Fixed it" · XP change · explanation · Continue. (6.2)
- Using a hint while the Try-again banner shows starts attempt 2 immediately. Every main-session
  question gets two attempts, Predict & reveal included (Try again unlocks the prediction); the
  retry round and Quick Reviews get one. (6.2)

### 6.3 XP (mastery-based)

- XP is spec §9.4: `round(1000 × Σ shown mastery)` over the student's graph; rises and falls,
  never below 0; recorded by `mastery_xp_service.sync` after each answer's evidence commits. The
  Simulation's numbers (+20, wager bonus or loss, −2/−4/−6 per hint, +10 in retry) are not used. (6.3)
- Float after each graded answer: "+N XP" green; a loss "−N XP" in neutral grey `#6f6857`, never
  red (spec §9.2); "+0 XP" grey. The banner's second line shows the same change as in the spec:
  "+118 XP · Photosynthesis 52% → 64%". (6.3)
- Top bar total counts to the new value every 30ms by `max(1, round(|diff| / 6))`, down as well
  as up. Hints, wager, attempt number and retry round have no float of their own. (6.3)
- Summary: the big total is the session's net mastery XP, counting up or down. A zero or
  negative total still counts and shows and the screen does not change; ask the owner before
  adding wording for it. (6.3)
- An answer excluded from evidence (reported, voided, failed lint) moves neither mastery nor XP,
  and the feedback says why (spec §8.2). Everything XP is hidden when `mastery_xp` is off. (6.3)

### 6.4 Wager

- Segmented control Unsure / Fairly sure / Certain; nothing selected at first; caption "Set
  before you check". No stakes text. Keys 1, 2, 3 choose it, only before any hint. Any hint sets
  it to Unsure and disables the others: "Hints used: wager set to Unsure." (6.4)
- Hidden in the retry round and Quick Reviews. (The brief's §10b overrides this for Quick
  Reviews: the wager IS shown there.) (6.4)
- Stored with the answer as confidence (A127/A132): Unsure → low, Fairly sure → medium, Certain →
  high. A wrong answer with Certain on a distractor tagged with a misconception records that
  misconception (the existing `quiz_misconceptions` flag path). (6.4)

### 6.5 Hints and Skip

- Three hints per question, generated with it: a nudge, the key idea, the first step; stacked
  numbered cards under the prompt; the Hint button's pips show how many are used "and the running
  cost" (the cost is hidden per the brief's §5f). (6.5)
- Skip is locked until all three hints are used (tooltip "Use all 3 hints to unlock skip";
  clicking shows the note "Use all 3 hints to unlock Skip."). Settings → Quiz → "Skip anytime"
  removes the lock. Skip is unavailable on the last question of the main queue and in the retry
  round. (6.5)
- A skipped question moves to the end and returns with the "Returning" tag; the streak counter
  resets; note "Skipped. It comes back at the end." (6.5)
- Production: hint text is generated with the question but served only on request, one request
  per hint, so the help-ledger entry (A93) is recorded server-side. (6.5)

### 6.6 Question order and the prerequisite warm-up

- With "Warm up with prerequisites" on (Setup, default on) and a weak prerequisite on the scope
  concept, the first questions are on the prerequisite, each with "Let's check the foundation
  first: Mitosis"; the first question on the main concept shows "Warm-up done. Now Meiosis." (6.6)
- Then the server's plan: a mix of the chosen types, easier to harder, never two of the same
  type in a row when it can be avoided. (6.6)

### 6.7 Retry round

- Intro after the last main question if anything is still wrong: "Retry round" · "N questions to
  fix before you finish" · "Get them right now and they count as fixed. No wager this time." Each
  missed item shows concept, prompt and a reason chip ("You were sure" when the wager was Fairly
  sure or Certain; "Weak point" when the concept is weak). Buttons: Start retry, Skip to
  results. (6.7)
- `pickRetry`: among questions whose final result is wrong, score = 3 if wagered Certain, 2 if
  Fairly sure, 0 otherwise, + concept weakness, − 1.5 for long reading types (passage, case,
  scenario, design, steps, explain, dialogue). Sort by score, ties by original order. At most 5:
  first pass at most 2 per concept and no repeated type; second pass at most 2 per concept; third
  pass anything. The rest: "N more questions saved to your Quick Review". (6.7)
- Retry questions: label "Retry N of M", gold progress bar, "Retry" tag, no wager, no Skip, one
  attempt. Each is a new version of the missed question (same type, concept and skill; new
  numbers, new example or new order) because the original's answer was revealed; the tag can read
  "New numbers" / "New example". (6.7)

### 6.8 Summary contents

- Header: "BIO 201 · Meiosis" (course · scope), "Session complete", the net mastery XP counting. (6.8)
- Your answers: one square per main question in order (green correct with check, orange partly,
  coral wrong with cross, grey skipped), then gold squares for retry results; caption "9 correct
  · 1 partly · 2 missed, 2 fixed on retry". Stats: % answered correctly, hints used, skipped and
  returned. (6.8)
- Mastery: one row per practiced concept: blob node, name, "was N%", a bar with the old value in
  green and the gain in light green, "Leveled up" on crossing a tier boundary, the new % and the
  change. Values come from the server's evidence result, not the prototype's arithmetic (+5 per
  correct, +2.5 partly, +2 fixed on retry, −1 wrong, in % points). (6.8)
- Time per question: total time, a bar per question against its recommended time (over = coral),
  and a note: "Over the recommended time on N of M · longest: Q7 Case study, 4:10 (recommended
  3:00)" or "Within the recommended time on every question". (6.8)
- What you learned: one short paragraph per concept, written by the server. Buttons: Back to
  study hub (primary), Run it again. (6.8)

### 6.9 Leaving and resuming

- Close (X) opens "Leave session?" with "You've answered N of M. Your progress is saved and you
  can pick up where you left off." · Leave · Keep going. (6.9)
- The attempt stays `in_progress` with its queue position, the current answer draft, hints used,
  wager, elapsed time and per-question times. The Hub shows "Pick up where you left off" ·
  "<scope> quiz" · "Question 5 of 12 · Paused 2 hours ago" · Resume quiz. (6.9)
- Leave, resume and expiry follow the spec (§9.2: Leave marks the session abandoned but
  resumable). (6.9)
- Question: "the current answer draft" is kept on leave, but the brief's §5b records that no
  draft autosave exists (`PATCH …/progress` is missing). This line is a requirement the build
  does not meet today. (6.9)

### 6.10 Keyboard

- Enter: Check; in feedback, Continue or Try again. 1 / 2 / 3: wager (before hints). `?`:
  shortcuts popover. Escape: close drawer, popover or dialog. While typing in a field, shortcuts
  other than Enter and Escape are ignored. (6.10)
- Every drag interaction also works with the keyboard and with tap-to-pick, tap-to-place. (6.10)

## 7. The 26 question types

- The picker offers 26 types in five groups; the Simulation renders and grades every one. Its
  ids differ in two places: `label` is `diagram` and `sequence` is `order` in the Simulation. The
  picker ids are the canonical wire `type`. Each type is one React answer component plus one
  server grader. (7)

### 7.1 Picker groups

- Recall (4): Multiple choice · True or false · Fill the gap · Short answer. Exam-style (6): Data
  & graphs · Passage & sources · Design a study · New scenario · Answer + reason · Case study.
  Concepts (5): Explain · Connect · Compare · Spot the flaw · Dialogue. Visual (6): Label ·
  Sequence · Sketch · Sort · Highlight · Position. Calculate and apply (5): Calculate · Worked
  problem · Manipulate · Predict & reveal · Build. (7.1)
- "Rank & judge" has a preview and a grader in the prototype but is not in the picker: ranking
  is a Sequence with `ranking: true` (the Simulation's Q18, "Rank these by how much genetic
  variation they add…, most first"). The "rank, then say why" variant would be Sequence + a
  required reason field, answered when the reason has ≥ 3 characters. (7.1)

### 7.2 Type by type

The 26 types, each as: id · recommended seconds · Simulation source line · fixture question(s) ·
answered when · grading. All tagged (7.2).

1. Multiple choice `mc` · 45s · line 318 · q1, q21 · one option chosen (multi: at least one) ·
   code; single right/wrong; multi ("Select all that apply"): all right and no extras = correct,
   ≥1 right and ≤1 extra = partly, else wrong. Payload `options[]`, `multi?`.
2. True or false `tf` · 30s · line 318 · q3 · one chosen · code, right/wrong.
3. Fill the gap `fill` · 45s · line 370 · q8 · text ≥ 2 characters · code: normalised match
   against the accepted list (case, spacing, plural); no partial. Payload: a sentence with one
   blank (before, after).
4. Short answer `short` · 75s · line 375 · q9 · text ≥ 2 characters · AI with rubric: all key
   points = correct, some = partly.
5. Data & graphs `data` · 90s · line 278 · q23 · one option chosen · code, right/wrong. Payload:
   chart spec (title, series, categories), `options[]`.
6. Passage & sources `passage` · 210s · line 255 · q27 · every part answered · code: all parts
   right = correct, ≥1 = partly, none = wrong. Payload: `sentences[]`, paragraph breaks, source
   line, `parts[]` (MC parts + one evidence part: click a sentence).
7. Design a study `design` · 120s · line 291 · q26 · every part answered · code, as Passage.
   Parts: independent variable, dependent variable, control, constants, each MC.
8. New scenario `scenario` · 120s · line 302 · q24 · at least 6 words (typed or dictated) · AI
   vs model answer and key points (prototype: ≥2 key ideas = correct, 1 = partly); model answer
   revealed after.
9. Answer + reason `why` · 75s · line 318 · q22 · an answer and a reason chosen · code: right
   answer + right reason = correct; right answer, wrong reason = partly; wrong answer = wrong.
10. Case study `case` · 180s · line 291 · q25 · every part answered · code, as Passage. Parts MC.
11. Explain `explain` · 150s · line 380 · q19 · at least 3 words · AI by rubric (2–4 points): all
    = correct, some = partly, none = wrong; rubric with met/unmet marks shown after. Mic dictation.
12. Connect `connect` · 75s · line 415 · q5 · every left item linked · code: all = correct, ≥
    half = partly.
13. Compare `compare` · 105s · line 467 · q13 · every cell filled · code: all cells = correct, ≥
    ~60% (5 of 8) = partly. Payload: `rows[]` (label, choices for each of 2 columns), column names.
14. Spot the flaw `flaw` · 75s · line 460 · q12 · a line picked and a fix ≥ 2 characters · wrong
    line found + good fix (AI) = correct; line found, weak fix = partly; wrong line = wrong (the
    prototype checks the line only).
15. Dialogue `dialogue` · 150s · line 557 · q20 · at least one reply sent and the classmate not
    typing · AI: did the replies resolve the confusion with correct science (prototype always
    correct).
16. Label `label` (sim `diagram`) · 75s · line 352 · q6 · every anchor filled · code: all =
    correct, ≥1 = partly. Payload: figure (template or document crop), `anchors[]`, label bank.
17. Sequence `sequence` (sim `order`) · 60s · line 332 · q2, q18 · always answered (the shown
    order is an answer) · code: all positions = correct, ≥ half = partly. `ranking?`.
18. Sketch `sketch` · 75s · line 529 · q17 · at least one stroke · code on stroke points vs key
    features, AI for borderline (prototype: ≥2 strokes = correct); model curve overlaid after.
19. Sort `sort` · 75s · line 400 · q4 · every item placed · code: all = correct, ≥ half = partly.
20. Highlight `highlight` · 60s · line 456 · q11 · at least one highlighted · code: exact set =
    correct, ≥1 right = partly.
21. Position `position` · 60s · line 477 · q14 · at least one marker moved · code: full order
    right = correct, first right = partly (generalise: share of pairs in the right order).
22. Calculate `calc` · 105s · line 501 · q15 · a number entered · code: value within tolerance
    and right unit = correct; right value, wrong unit = partly. Working: AI marks the first wrong
    step.
23. Worked problem `steps` · 150s · line 491 · q28 · every step filled · code per step (accepts
    1/2, 0.5, 50%, 1,200; default tolerance 0.005): all = correct, ≥1 = partly.
24. Manipulate `manip` · 60s · line 514 · q16 · control touched · code, right/wrong (no partly).
25. Predict & reveal `predict` · 60s · line 429 · q7 · prediction locked in · code, right/wrong
    (no partly); the reveal plays 2s, then check.
26. Build `build` · 60s · line 446 · q10 · at least one block placed · code: built sentence
    equals an accepted answer = correct, else wrong. Payload: `blocks[]` including decoys.

- "Answered when" is when Check becomes available. Deterministic rules run in code on the
  server; AI rules run on the grader model with the rubric (10.5). The prototype's grading code
  is the reference for partial credit. (7.2)
- Repo starting points named: AnswerOption / MC, WrittenAnswer, ExplainAnswer, ConnectAnswer,
  CompareAnswer, DialogueAnswer, LabelAnswer, SequenceAnswer / RankAnswer, SortAnswer,
  HighlightAnswer, PositionAnswer, CalculateAnswer, BuildAnswer; "new" for data, design, why,
  case, flaw, sketch, steps, manip, predict. (7.2)
- Question: Build is answered at "at least one block placed" while its grading is all-or-nothing
  on the full sentence, so Check enables on an answer that cannot be right. Is that intended? (7.2)

### 7.3 Types that need a figure, chart or simulation

- The generator produces the visual as structured data, never a free-form image prompt. (7.3)
- Label: an image from the student's own document (page crop, with its citation) or a schematic
  from a vetted SVG template library (chromosome pair, cell, graph axes, circuit, molecule,
  map…), plus 2–5 anchors (x, y in the figure's coordinates) each with its correct label and
  leader line, and a label bank of the correct labels + 0–2 distractors. If it cannot: do not
  choose Label; pick another visual type. (7.3)
- Data & graphs: chart spec with kind (grouped bar, line, scatter, table), title, axis labels and
  units, categories, series (name, values), source ("Adapted from…"); values consistent with the
  answer. Fallback: a table spec. (7.3)
- Sketch: axes, the model curve as a polyline in axis units, key features the grader checks,
  tolerance; fallback Sequence or Data. Manipulate: ordered stages (label + state values), the
  control (slider/stepper), the diagram per stage (template id + parameters), the target stage;
  fallback Predict & reveal. Predict & reveal: options, the correct one, a reveal sequence
  (template id + per-step parameters and captions) played for 2s after Lock in; fallback Multiple
  choice. Position: scale (left and right label), markers with their correct order or target
  values and tolerance, starting positions; fallback Sequence. Connect: left items, right items,
  the pairing (one-to-one or many-to-one). (7.3)
- The Simulation's figures (the homologous pair, the meiosis cell stages, the DNA graph, the
  drug X bar chart) set the expected visual quality; template renderers match them. (7.3)

### 7.4 Wire shape

- One discriminated union shared by backend and frontend; what the client gets before answering
  never contains the key, which comes back only in the graded response for that question. (7.4)
- Sketch of `QuizQuestion`: `id`, `type`, `conceptId`, `conceptName`, `source { label,
  documentId, locator, guideSectionId? }`, `prompt`, `stem?`, `tags? { returning?, retry?,
  variant?: "new_numbers" | "new_example" | "new_order", prereqNote? }`, `hintCount: 3`,
  `recommendedSeconds`, `payload`. (7.4)
- Sketch of `GradedAnswer`: `verdict: "correct" | "partial" | "wrong"`, `attempt: 1 | 2`,
  `final`, `xpDelta`, `xpTotal`, `explanation`, `why?`, `reveal?` (only when final), 
  `misconception? { id, label }`, `feedbackItems? { itemId, ok, note? }[]`. (7.4)
- **Not to be applied as written**: the brief's §5b keeps the implemented wire (`{outcome,
  credit, feedback{…}, mastery, xp{delta,total,enabled}, can_try_again}`), which follows the spec
  and outranks this sketch on API shape. (7.4)
- All 28 fixture questions with keys, hints and explanations are in Appendix C as JSON: test
  fixtures and examples of tone and length for the generator's prompts. (7.4)

## 8. The pages around the session

### 8.1 Quiz Setup

- Frames: `s-concept` (one concept from the Hub), `s-added` (related concepts added with one tap
  each, section focus from the guide), `s-basket`, `s-launcher` (three concepts from the
  Builder), `s-types` (picker with the AI exam preset), `s-noexam` (picker with no exam on the
  calendar). (8.1)
- Left: each chosen concept as a card (blob, name, tier pill, flag icon + text for Weak point /
  Going stale / Ready to learn, mastery %, its sections as toggle chips when coming from a
  guide), "Add to this quiz" suggestions (related concepts with a reason), "Browse all concepts"
  (Builder). (8.1)
- Right aside: Length (Quick 5 · 6 min, Standard 12 · 15 min, Deep 20 · 25 min), Difficulty,
  Question types (current preset and the first three types; Change opens the picker), Stopwatch
  toggle, Warm up with prerequisites toggle, the split bar showing how many questions each
  concept gets, Start Quiz. (8.1)
- Back link label and target follow the origin: "‹ Study Hub", "‹ Study Guide", "‹ Quiz
  Builder". Tier is shown only as the coloured pill; Weak point, Going stale and Ready to learn
  are icon + neutral text, never a coloured pill. (8.1)
- Picker dialog: presets row (first slot "Best for next exam" when an exam is on the calendar,
  otherwise "Exam-style · Common exam formats"; then Learn it, Conceptual, Calculation, …); five
  groups of type toggles with icons; "Exam pick" badges on the AI preset's types; hover/focus
  preview popover (296×170 animation + caption); footer "N out of 26 types chosen" · Cancel · Use
  these types (disabled at 0). The exam preset runs an AI step: a loading card cycling "Reading
  Lectures 6 and 7…", "Checking Midterm 1 and last year's Midterm 2…", "Matching to your weak
  spots…", then "Why these types for Midterm 2" with three reasons and "Based on" source chips,
  which in production come from the server. (8.1)

### 8.2 Quiz Builder

- "Choose it yourself": no recommendations or ranked groups (the Hub decides what is next). Opens
  on search and the course By unit; arriving from a concept preselects it; Back returns to the
  origin. (8.2)
- Frames 7.1–7.13: By unit (16 and 54 concepts), arrived from a concept, selection tray (three
  selected), search by concept name, search by plain-language request ("everything on Midterm 2
  I'm weak at" → "Adds 4 concepts"), build added, Map with concept detail, concept detail from By
  unit, new course (MATH 151) with "Start with a quick diagnostic", course menu, Focus on Midterm
  2, Focus-on menu. (8.2)
- Concept detail panel: tier, flags, "Where you stand" (one or two sentences from the server's
  learner model), prerequisites with "Include prerequisites", where it appears ("Appears on
  Midterm 2 and the Final"), Add / Quiz this concept / Open in study guide. (8.2)
- Plain-language build returns a concept set and a one-line description ("Added 4 concepts from
  Midterm 2 where you're below Learning."). Map view reuses `KnowledgeGraph2D`, not the design's
  drawing. The tray: chosen concepts, "+N more", Set up quiz → Setup. (8.2)

### 8.3 Practice from your files (Builder frames 8.1–8.6)

- Requirement (the design's own description): students upload past exams, homework sets or study
  guides as PDFs, up to 30 pages each. Sapling maps every question to a type, topic and point
  value, then makes twin problems (same skill, same format, new numbers or a new setup). A
  practice exam copies the whole blueprint (types, topics, points, length); a homework set twins
  each problem. (8.3)
- Every question cites its origin ("Twin of Midterm 1, Q7"), never repeats across sets; students
  can make as many as they want; each new set leans on what they missed last time. With no answer
  key, Sapling works out the answers, shows its working, and the student can flag anything
  wrong. (8.3)
- Flow: 8.1 upload (empty) → 8.2 files added, each with "This file is…" (exam / homework / study
  guide) → 8.3 reading (progress with steps, `pe-scan`) → 8.4 blueprint (types, topics with
  share, every question with type, concept, points) and twin preview, tabs per file → 8.5 set up
  practice → 8.6 your practice (library of sets). (8.3)
- Backend: reuse the document upload/index pipeline (`services/documents/`,
  `document_indexing`), plus a blueprint extractor and a twin generator. (8.3)

### 8.4 Quick Reviews

- List (left of `16-review-card`): "Due now", "5 questions · about 6 minutes", "Sapling picked
  these from questions you missed and topics you haven't been tested on in a while. Answer them
  like any quiz question. No wager, no XP lost." Start quick review. "In this review" list
  (prompt, concept · source, kind, due). "Coming up" by day with "Doing today's 5 keeps tomorrow
  at 3. Skipping them adds them to tomorrow." "Where these come from" key. (8.4)
- Question (right of `16-review-card`): the session shell with "Question 2 of 5", concept chip,
  "Quick review · Missed on Nov 8", the question, verdict "+0 XP", explanation, source, Review in
  study guide, Why?, Continue. One attempt, no wager, no Skip. (8.4)
- Done (`16-review-done`): "Quick review complete", XP, answer squares, % correct, time spent,
  concepts kept fresh, "When each comes back" (FSRS next due per item with its rating), "Worth a
  closer look" (a repeated mistake in plain words), Quiz <concept>, Back to quiz launcher, Open
  study guide, Back to study hub. (8.4)
- Review items come from questions missed in sessions and not fixed in the retry round, plus
  concepts FSRS says are due; reuse the learner-next / FSRS read (`services/study/next.py`,
  `learner_next`, the loop's `review/next`) so the Hub count, this page and the plan agree. (8.4)
- Brief overrides: "No wager, no XP lost" is dropped (§5f hides the XP half) and the wager IS
  shown in Quick Reviews (§10b). (8.4)
- Question: this section describes a list on the "left side" of `16-review-card`, but in
  `Quick Reviews.dc.html` the list view (with the "No wager, no XP lost." line, line 91) sits in
  a branch no frame turns on; both rendered frames are full-bleed with `nav:false`. Which is the
  list page to port: the unrendered branch in the source, or something else? (8.4; found by the
  page digest, to be confirmed by my own read before slice 6.)

### 8.5 Study Hub additions

- Up next is the only recommendation (reason, concept, %, gap line, "Prerequisites mastered",
  Start quiz → Session start directly, an alternative line), in plan order: fix what you got
  wrong → unblock prerequisites → learn next for the exam → refresh stale. (8.5)
- Header: Quiz Builder (outlined), Flashcards, Study Guide. Roadmap tile "⋯" menu: Quiz this
  concept, Make flashcards. Resume card (`11-hub-resume`) only while a session is unfinished. (8.5)
- Daily goal "20 of 30 min", "This week · Goal met 4 of 6 days", "Today by activity" rows with
  minutes. Quiz minutes come from the session's tracked time (`qTimes`), feeding
  `services/study/daily.py` (switch the quiz part from attempt timestamps to recorded
  per-question time). (8.5)
- "5 Quick Reviews ~ 6 min" opens Quick Reviews. Recent Activity rows show concept chips with
  mastery deltas. (8.5)

### 8.6 Returning to the Study Hub: the progress update

- Not drawn; built from these rules with `useCountTo`, `useFlip`, `hubMotion`. Trigger: "Back to
  study hub" navigates to `/study?after=<attemptId>`; the Hub also loads `GET
  /api/quiz/attempts/{id}/hub-delta` with before and after values. It plays once per attempt (the
  server marks it seen); a reload shows the final state with static delta chips for the rest of
  the day. (8.6)
- Every affected number renders in its before state first; the whole sequence is under 3
  seconds; clicking anywhere or pressing a key finishes it instantly. (8.6)
- 0.3s daily goal: minutes count before → after (900ms, ease-out), the ring or bar fills, the
  "Quizzes" row counts the same way and today's bar grows; crossing the goal switches to the
  goal-met state with a check that pops (`qs-sq .35s`) and "Goal met N of M days" counts up. (8.6)
- 0.6s recent activity: the finished session slides in as the first row (others move down with
  FLIP; the row enters `qs-up .4s cubic-bezier(.2,1.2,.4,1)`): title "<scope> quiz", meta "12
  questions · 14 min", result, one chip per concept ("+14%" green, "−6%" coral). (8.6)
- 0.9s concepts, one by one, 250ms apart, in session order, on the Roadmap tiles and anywhere
  else the concept shows. Gain: outline glows once in light green; % counts up; the bar grows
  with a light-green gain segment (`width 1.2s cubic-bezier(.3,1,.4,1)`) and settles into the
  base colour; the blob node morphs to its new size and tier colour (400ms cross-fade); a "+14%"
  chip pops (`qs-sq`); a tier crossing shows "Leveled up" with the new tier pill. (8.6)
- Loss: the lost part of the bar turns coral `#b25855`, holds 300ms, shrinks away (600ms
  ease-in-out); the % counts down; the node cross-fades; a "−6%" chip in coral on `#f5d8d3`.
  Dropping a tier shows the new pill and the neutral line "Added to Quick Reviews" when review
  items were saved. No shaking, no alarm red, no exclamation marks. No change: a quiet "Steady"
  chip (`#ebe6dc`). (8.6)
- Same time: tier legend counts and readiness % ("68% Ready for Midterm 2", "+4% this week")
  count to their new values; the Quick Reviews count bumps (`qs-pop .4s`) when items were
  added. (8.6)
- Last, about 2.2s in: if Up next changes, its card cross-fades (out 200ms, in 320ms with 8px
  rise). The Resume card for this session collapses (300ms, FLIP). (8.6)
- Loss from time: `hub-delta` also reports changes since the last Hub visit (FSRS decay); play
  them with the loss treatment on the first visit after they happen, with "Last seen N days ago"
  and a "Going stale" flag. Reduced motion: final values immediately with the delta chips. The
  per-concept change must match the summary's mastery rows exactly; both read the same server
  result. (8.6)

### 8.7 Study Guide, Knowledge Tree, Settings

- Study Guide v2: "Quiz this concept" in the header; "Quiz this section" on each section; the
  personalised callout ("You mixed up sister chromatids and homologous chromosomes…"),
  struggling markers on sections, mastered sections collapsed. Callout and markers come from quiz
  misconceptions and mistakes (`services/study_guides/inputs` already reads quiz mistakes). (8.7)
- Knowledge Tree: concept panel (mastery, tier, last studied, Learn this, Quiz this concept,
  Delete concept) with "Recent quizzes" ("Yesterday 3/5 · +3% mastery", "5 days ago 2/5 · −2%
  mastery"). (8.7)
- Settings v2: a new "Quiz" section, "Hints and skip": "Hints before skip: Skip unlocks after you
  use all 3 hints on a question." / "Skip anytime: Skip is always available, with no hints needed
  first." A segmented control, saved per user (extend `QuizPrefs` / `prefs.ts` and the settings
  table). (8.7)

## 9. Edge cases, errors and accessibility

- Every item needs a defined behaviour and a test. Thresholds not from the design (60% minimum,
  20s grading timeout, 60s hidden-tab pause, 2,000-character cap, 3× time cap) are proposed
  defaults: one config constant each, listed for the owner to confirm. (9) (The brief's §10b
  records them as decided, with the minimum as `max(3, 0.6 × requested)`.)

### 9.1 Starting and generating

- No indexed source for a concept: do not generate from model knowledge alone. Setup shows the
  card with a note that Sapling needs a lecture or notes, and an Upload action
  (`DocumentUploadModal`); Start is disabled if no chosen concept has sources. Some lacking:
  generate for those that have them, the split bar shows only them, a one-line note names the
  skipped ones. (9.1)
- New course, no graph: Builder 7.10, "Start with a quick diagnostic". (9.1)
- Slow generation: keep the Building screen; never a spinner over 30s without a step change;
  start as soon as the first verified question exists and stream the rest. (9.1)
- Generation fails: the `QuizErrorPanel` pattern inside focus mode (what happened in one line,
  Try again, Back); 502/503/429 get distinct copy, 429: "You've made a lot of quizzes this hour.
  Try again in N minutes." (9.1)
- Fewer verified questions than requested: serve what passed if at least 60% of the requested
  length, with the real count in the progress label; below that retry once, then fail. Never
  serve a question that failed verification. (9.1)
- Types impossible for the material (Calculate for a philosophy concept): the planner swaps to
  the nearest suitable type in the same group and Session start shows the real mix. Picker at 0
  types: "Use these types" disabled. Flags off: keep the existing gates; with the new flag off
  the old quiz is unchanged. (9.1)

### 9.2 Answering and checking

- Grading fails or times out (20s): "Couldn't check this answer. Your answer is saved." · Try
  again; no XP change, attempt not used. Offline: keep the draft locally, Check shows the error
  state and retries when back online. (9.2)
- Double click on Check / Continue is idempotent: each submission carries a client
  `submission_id` and the server returns the same result for a repeat. (9.2)
- Refresh mid-question restores the same question, attempt number, hints already shown, wager,
  draft answer (saved every few seconds and on blur) and stopwatch. Refresh on feedback shows the
  stored feedback again. (9.2)
- Two tabs: the server rejects stale writes (409 with a version number); the stale tab shows
  "This quiz is open in another tab" and a Reload button. (9.2)
- Hints are per question (max 3 total), not per attempt. Skip on the last main question is
  disabled. Every question correct: no retry round. Every question wrong: retry round with up to
  5, the rest to Quick Review; the summary still celebrates effort (confetti stays) and the
  mastery rows show losses honestly. Leaving during the retry round saves like any other point
  and Resume returns to it. (9.2)
- Free text (empty, whitespace, pasted essay, other language, code, profanity, prompt
  injection): minimum lengths per type; max 2,000 characters with a counter near the limit; the
  grader treats the answer as data, injection is graded on content and logged; crisis language
  goes through the existing `crisis_support` screen. (9.2)
- Dictation is browser speech only (Web Speech API, spec §9.2): unsupported browser hides the
  mic; permission denied hides it for the session; typing always works. Dialogue: the classmate
  replies up to the configured maximum (`DIALOGUE_*`), Check needs at least one reply. Sketch on
  touch / pen: pointer events with `touch-action: none`. (9.2)
- Numbers "1/2", "0.5", "50%", "1,200", "3.2 pg", wrong unit: parse like the prototype's
  `parseNum`; unit from the select; right number, wrong unit = partly right (Calculate). (9.2)
- Disputed question: a small "Report a problem" action on feedback (existing report flow); a
  reported question is voided as evidence (`void_evidence`, A123) and re-checked. (9.2)

### 9.3 Time

- Tab hidden: the stopwatch pauses after 60s hidden and resumes when visible; time attributed to
  a question is capped at 3× its recommended time for analytics and daily-goal minutes. (9.3)
- Daily goal days use the student's local day (`tz_offset_min`); a session crossing midnight
  splits its minutes by question timestamps. (9.3)
- Resume after the abandon window: the attempt is abandoned, the Hub shows no Resume card,
  answered questions still count as evidence. (9.3)

### 9.4 Accessibility

- Real buttons, links and inputs with labels; icon-only buttons carry the design's `aria-label`s:
  "Leave session", "Keyboard shortcuts", "Pause stopwatch", "Hide stopwatch", "Close study
  guide". (9.4)
- Progress bar `role="progressbar"` with "Question N of M"; stopwatch `role="timer"`;
  notifications and verdicts `role="status"` (polite); the Leave dialog traps focus (existing
  `Dialog`). (9.4)
- Every drag has a keyboard path (pick with Space/Enter, move with arrows, drop with
  Space/Enter) and announces moves in a live region. Colour is never the only signal: right/wrong
  also use check/cross icons, partly a half mark. (9.4)
- Text contrast AA (4.1); focus rings visible on all raised controls; reduced motion
  respected. (9.4)

## 10. Backend target

- On `feat/quiz-v2` the spec `docs/design/quiz-v2.md` is the backend source of truth; this
  section is only a checklist of what the screens need. Where it names `services/quiz/` or
  `quiz_attempts`, read the quiz_v2 equivalent. Follow the spec where they differ and list any
  gap. (10)
- Guides to read first: `CLAUDE.md`; in `docs/learning-loop/`: `HANDOFF-learning-system.md`,
  `architecture.md`, `data-model.md`, `invariants.md`, `flag-rollout.md`,
  `quiz-shell-port-map.md`, `w7-*.md`; `docs/quiz-mastery-model.md`, `docs/quiz-prompt-budget.md`.
  Rules: thin routes over `services/<domain>/`, every agent through `agents/_providers.py`,
  graded evidence the only mastery writer via `apply_graph_update`, student text encrypted, flags
  default off and byte-identical while off, tests patch where names are looked up. (10)

### 10.1 Principles

- Accurate and grounded: written from retrieved passages of the student's own documents
  (`course_chunks`), citing the source ("Lecture 7, slide 9" = document title + page/slide
  locator), passing the A119 concept check and A124 blind solve on the `quiz_check` slot
  (`learning/quiz_gates.py::decide`) and the A132 lint (`learning/quiz_evidence.py`). A disputed
  or failed item is dropped, never served. (10.1)
- Relevant: targets the concepts and skills the plan chose (`learning/quiz_plan.py`,
  `quiz_planned_questions`). The server is the authority: keys, grading, XP, mastery and review
  scheduling; no key before the final verdict. (10.1)
- Per-question round trips: the backend grades per question and submit only closes the session.
  Works for any course: nothing assumes biology or BU. (10.1)

### 10.2 API the UI needs

- Field names are suggestions; keep the shapes. All responses for a session include `version`
  for the 409 stale-tab check. (10.2)
- Listed: `GET /config`; `GET /plan?course_id`; `POST /setup/suggest`; `POST
  /builder/interpret`; `POST /generate` (creates the attempt immediately, returns `attemptId`,
  generation continues on the job queue); `GET /attempts/{id}/events` (SSE: `status` for the four
  steps with details "38 slides", "2 concepts", "12 questions", "All verified"; `question_ready`
  per stored question; `error`); `GET /attempts/{id}` (full client state for resume and
  refresh). (10.2)
- `PATCH /attempts/{id}/progress` (draft answer, elapsed, per-question seconds, stopwatch
  on/paused/hidden; cheap, debounced); `POST /attempts/{id}/hint` (`{questionId}` → next hint
  text, cost, new XP total; forces the wager to Unsure; records an A93 help row); `POST
  /attempts/{id}/answer` (`{questionId, attempt, wager, answer, submissionId}`; attempt 1
  non-correct returns the verdict and "try again" with no key; final returns key/reveal,
  explanation, why, misconception, XP delta); `POST /attempts/{id}/skip` (refuses if hints < 3
  and skip mode is "hints first"). (10.2)
- `POST /attempts/{id}/retry` (runs the retry selection, generates new versions, returns the
  list with reasons and the count saved to Quick Review; `{skip:true}` = Skip to results); `POST
  /submit` (closes; returns net XP, results, stats, mastery before/after per concept with tier
  change, time per question with recommended, "what you learned", items saved to Quick Review;
  writes gamification G8 once); `POST /attempts/{id}/abandon` (Leave does not abandon). (10.2)
- `GET /attempts/{id}/hub-delta` (before/after: daily minutes, minutes by activity, week goal
  days, readiness %, tier counts, per-concept mastery and tier, quick review count, the new
  recent-activity row, the new Up next; decay since the last Hub visit; a `seen` flag, POST to
  mark seen); `GET /reviews`, `POST /reviews/start` (mode `review`: one attempt, no wager, no XP
  loss); `POST /practice/files`, `GET /practice/{id}/blueprint`, `POST /practice/{id}/sets`, `GET
  /practice`. (10.2)
- Against the build (brief §5b, C2): the paths are the spec's `/api/quiz/v2` with `session_id`;
  `version`, `PATCH …/progress` and `hub-delta` do not exist yet. (10.2)

### 10.3 Generation pipeline

- Plan in code, no model: concepts and their share, length, difficulty, prerequisite warm-up, a
  type per slot matched to what the material supports, difficulty and misconception targets per
  slot, recommended seconds from §5.5. Retrieve passages per slot, keeping the locator for the
  source chip and the guide section id for the drawer. (10.3)
- Write each question with a type-specific prompt and a strict schema: payload + key + three
  hints + explanation + why + misconception tags on distractors + rubric for AI-graded types +
  figure/chart spec for visual types. Haiku on every quiz_v2 slot (spec §0), batched to the
  existing budget. (10.3)
- Verify on the `quiz_check` slot: the blind solve must reach the key; the concept check must
  agree; numeric items are recomputed in code; figure/chart specs are validated (anchors inside
  the figure, chart values consistent with the key); lint (A132). Drop failures and rewrite that
  slot once. (10.3)
- Store and stream: each passing question is saved (encrypted, keys server-only) and announced
  with `question_ready`; the session can begin after the first prerequisite/first slot is ready.
  Never repeat a recently seen question (`question_hash`, `repetition.py`); retry versions and
  twins must differ from their originals by hash. (10.3)

### 10.4 Other AI pieces

- Short fixed-schema text agents, grounded on the learner model and the student's documents,
  behind `integrity_guard` where student text goes in: exam preset reasons and sources, Setup
  suggestions, Builder "Where you stand", plain-language build, summary "What you learned", Quick
  Reviews "Worth a closer look". (10.4)
- Dialogue classmate: a turn agent seeded with the question's misconception that must never
  state the answer; bounded replies (`DIALOGUE_*`). Practice from files: classify each upload,
  extract each question with type, topic and points, solve when there is no key (show working,
  allow flags), generate and verify twins. Calculate working: mark the first wrong step. (10.4)

### 10.5 Grading

- Deterministic in code, with the prototype's partial-credit rules generalised to any item
  count (20 types): MC, T/F, Data, Answer + reason, Case, Passage, Design, Connect, Compare,
  Label, Sequence, Sort, Highlight, Position, Calculate, Worked problem, Manipulate, Predict,
  Build, Fill. (10.5)
- AI-graded on the `grader` slot (and `grader_second` for disagreement) with the item's rubric (6
  types): Short answer, Explain, New scenario, Spot the flaw's fix, Dialogue, Sketch. Correct
  when every rubric point is met, partly when some, wrong when none; returns which points were
  met and a one-line reason. Sketch is graded in code first, AI only for borderline cases. (10.5)
- Answers are data: the grader prompt fences the student text. A wrong answer on a
  misconception-tagged distractor with high confidence → a misconception record (A127). (10.5)

### 10.6 XP, mastery, reviews, time

- XP per spec §9.4 (`mastery_xp_service.sync`, the `xp_source` seam, the `mastery_xp` flag);
  each graded-answer response returns the change and the new total. (10.6)
- Mastery: each final, verified, lint-clean answer is one evidence record through
  `apply_graph_update` (one evidence per 24h claim, A100). Correct and partly raise, wrong
  lowers; hints and attempt 2 weaken the evidence; confidence is recorded. The summary and
  hub-delta read the resulting before/after, never recompute. (10.6)
- Quick Review: missed questions not fixed in the retry round (and retry misses) become FSRS
  review items shared with `learner_next`; a concept still missed after its retry moves to the
  top of the plan. Per-question seconds and elapsed are stored and feed the daily-goal estimate.
  Events: `quiz.*` for start, question served, hint, answer, skip, retry, submit, hub-delta
  seen. (10.6)

### 10.7 Data model

- What the screens need stored, to be mapped onto the spec's tables: on the attempt, encrypted
  questions plus plaintext resume state: `mode` (main/retry/review), `queue`, `position`,
  `retry_queue`, `settings` (length, difficulty, types, preset, warm-up, stopwatch), `elapsed_s`,
  `version`, `scope` (concept ids, section focus, from), `source`
  (setup/hub/practice/review/diagnostic). (10.7)
- Per response, per question per attempt number: answer (encrypted), verdict, wager/confidence,
  hints used, seconds, xp delta, submission id (unique), graded_by (code/ai), rubric results. (10.7)
- Hub delta snapshot: before values stored at session start (or computed from evidence history)
  and `hub_delta_seen_at` per attempt. Practice-from-files tables: file ↔ blueprint ↔ practice
  sets ↔ twins. User settings: `quiz_skip_mode`, `quiz_stopwatch_default`. Every new per-user
  table goes into the account wipe/seed lists. (10.7)

### 10.8 What to retire

- Client-only kit stubs on the `short_answer` wire and fixture prompts used as production
  content; submit-time-only grading for the new path (the old path stays behind the flag). (10.8)
- Exam Twin wrappers if nothing else uses them: ask before deleting (the owner has decided: none
  deleted in this PR). Delete nothing the tutor, flashcards, study guide or learning loop still
  call. (10.8)

### 10.9 Rollout

- Everything behind `quiz_v2` (per user), XP display behind `mastery_xp` (global); both off =
  exactly today's product; the old quiz is deleted in a later PR. Suggested slices: (1) shell +
  deterministic types + per-answer grading, (2) hints, skip, wager, try again, XP display, (3)
  AI-graded types, (4) visual types and figures, (5) retry round + Quick Reviews, (6) summary +
  Hub update, (7) Builder, Setup and the picker, (8) practice from your files. (10.9) (The
  brief's slice table, 0–9, is the one to follow.)

## 11. Definition of done

- Every Appendix A frame has a matching production state reachable with real data or a seeded
  test account, including a BIO-like `services/account_seed` pack that reproduces the fixtures. (11)
- Visual diff at 1440×900 against the captured reference passes for every focus-mode screen and
  every question type in its answering, try-again, correct, partly and wrong states. (11)
- Motion: timings and easing from §5 are named constants in code, and a Playwright test asserts
  the key ones: slide out 190ms / in 320ms, screen fade 230ms + 220ms, drawer 320ms, verdict
  shake/pop. (11)
- §3.5's responsive checks pass; no `transform: scale` in production code. (11)
- All 26 types: generated from real documents, verified, served without keys, graded on the
  server with partial credit, evidence written, shown correctly after checking. Unit tests per
  grader with the Appendix C fixtures and edge inputs; an e2e per type (answer right, partly,
  wrong twice). (11)
- A test each for: hints, skip (both settings), wager, two attempts, XP floor, retry selection,
  Quick Review saving, resume after refresh and after leaving, two-tab conflict, grading error
  and retry, offline. (11)
- Summary values equal the server result; the hub-delta animation plays once, matches the
  summary, and shows losses with the loss treatment. (11)
- axe passes on every screen; a keyboard-only run of a full session succeeds; reduced motion
  honoured. (11)
- With `quiz_v2` and `mastery_xp` off the product behaves exactly as today (pinned tests);
  backend, frontend and e2e green. Unresolved questions are listed in the PR description, not
  guessed. (11)

## 12. Screenshots of every screen and state

- Rendered from the embedded design files at 1440×900, 1×, in Chromium, with the design's own
  runtime and fonts; unpacked to `reference/screenshots/` with `index.json` (label + source per
  file). A reference, not the spec: where a screenshot and the source disagree the source wins,
  and motion only shows in the running prototype. (12)
- Retry and summary values come from the reviewer panel's "jump" seeding (for example Meiosis at
  100%); in production they come from the server. The reviewer panel is cropped out of the
  Simulation shots, but the black coach-mark pills still show on the four journey screens: ignore
  them. Page frames show the stand-in sidebar. The picker previews image is one moment of each
  3.8s loop. (12)

### 12.1 Gallery

88 images, in the gallery's order. All under `reference/screenshots/`. (12.1)

- Journey screens (4): `sim-01` Study Hub (entry) · `sim-02` Quiz Builder loading skeleton ·
  `sim-03` Quiz Builder · `sim-04` Quiz Setup. (12.1)
- Session (3): `sim-05` Session start · `sim-06` Building your quiz, step 1 · `sim-07` Building
  your quiz, step 3. (12.1)
- Every question in its answering state (28), in the Simulation's display order: `sim-08` Q1
  Choice · `sim-09` Q2 Sequence · `sim-10` Q3 True/false · `sim-11` Q4 Design · `sim-12` Q5
  Passage · `sim-13` Q6 Worked · `sim-14` Q7 Sort · `sim-15` Q8 Connect · `sim-16` Q9 Label ·
  `sim-17` Q10 Predict · `sim-18` Q11 Fill gap · `sim-19` Q12 Short · `sim-20` Q13 Build ·
  `sim-21` Q14 Highlight · `sim-22` Q15 Flaw · `sim-23` Q16 Compare · `sim-24` Q17 Position ·
  `sim-25` Q18 Calculate · `sim-26` Q19 Manipulate · `sim-27` Q20 Sketch · `sim-28` Q21 Sequence
  (the ranking one) · `sim-29` Q22 Explain · `sim-30` Q23 Dialogue · `sim-31` Q24 Choice (select
  all) · `sim-32` Q25 Reason · `sim-33` Q26 Data · `sim-34` Q27 Scenario · `sim-35` Q28 Case. (12.1)
- Question states (11): `sim-36` Q1 option selected, no wager yet (Check disabled) · `sim-37` Q1
  wager Certain selected · `sim-38` Q1 checking · `sim-39` Q1 attempt 1 wrong → Try again ·
  `sim-40` Q1 attempt 2 wrong → Here's the right answer · `sim-41` Q1 Why? open · `sim-42` Q2
  correct first try (Nice work!, +XP float) · `sim-43` Q3 attempt 1 partly right → Try again ·
  `sim-44` Q7 hint 1 (−2 XP, wager forced to Unsure) · `sim-45` Q7 3 hints used, Skip unlocked ·
  `sim-46` Q1 Couldn't check this answer. (12.1)
- Session overlays and end (8): `sim-47` Study guide drawer · `sim-48` Keyboard shortcuts
  popover · `sim-49` Leave session? dialog · `sim-50` Recommended time reached notification ·
  `sim-51` Retry round intro · `sim-52` Retry question (gold bar, Retry tag, no wager) · `sim-53`
  Summary, animating · `sim-54` Summary, settled. (12.1)
- Quiz Setup (7): frames 1, 2, 4, 5, 6, the picker hover preview (Sketch), 3; plus
  `qtype-previews-all-26.jpg`, all 26 picker previews (1). Quiz Launcher 7 (19): 7.1–7.13 and
  8.1–8.6. Quick Reviews (2): 16.12, 16.13. Study Hub v3 (2): with and without the Resume card.
  Study Guide v2 (1), Knowledge Tree (1), Settings v2 (1). (12.1)
- Coverage against §11's "every type × answering, try-again, correct, partly, wrong": the
  bundle has the answering state for all 28 questions, and the other states for Q1, Q2, Q3 and
  Q7 only. The remaining type × state references have to be captured from the running prototype
  through the reviewer panel's outcome buttons. (12.1)
- Questions: `sim-44` shows "−2 XP" on a hint and `sim-42` an old-rules "+XP float"; both are
  the prototype's numbers, which §6.3 says are not used, so those two references cannot be
  matched pixel for pixel. The Simulation's "Q7" in `sim-44` / `sim-45` is the display order (Q7
  = Sort), not fixture id `q7` (Predict). (12.1)

## Appendix A. Every frame

54 frames in all, as the brief's §5e counts them. (A)

- `Quiz Simulation.dc.html` (9 screens): `hub` (embeds Study Hub v3 `#11-hub-no-resume`) ·
  `builder` (embeds Quiz Launcher 7) · `setup` (embeds Quiz Setup `#s-launcher`) · `start` ·
  `loading` · `quiz` (28 questions, all 26 types; states answer / checking / try again / feedback
  / error; drawer; shortcuts; leave dialog; notifications) · `retryIntro` · `quiz` in retry mode
  · `summary`. Query: `?screen=start`, `?screen=resume`. (A)
- `Quiz Setup.dc.html` (6): `#s-concept` 1 – From Study Hub: Start quiz on one concept ·
  `#s-added` 2 – Related concepts added (one tap each) · `#s-launcher` 4 – From Quiz Launcher:
  three concepts ticked · `#s-types` 5 – Question types menu: AI preset for Midterm 2 ·
  `#s-noexam` 6 – Question types menu: no exam on the calendar · `#s-basket` 3 – From the study
  basket: three concepts. (A)
- `Quiz Launcher 7.dc.html` (19): `#7-default` 7.1 – By unit – 16 concepts · `#7-from-concept`
  7.2 – Arrived from a concept – Meiosis selected · `#7-big` 7.3 – By unit – 54 concepts ·
  `#7-tray` 7.4 – Selection tray – Three selected · `#7-search-name` 7.5 – Search – Concept name
  · `#7-search-build` 7.6 – Search – Plain-language request · `#7-build-added` 7.7 – Search –
  Build added · `#7-map-detail` 7.8 – Map – Concept detail · `#7-detail` 7.9 – Concept detail –
  From By unit · `#7-new-course` 7.10 – New course – MATH 151 · `#7-course-menu` 7.11 – Course
  menu open · `#7-exam-only` 7.12 – Focus on Midterm 2, 54 concepts · `#7-focus-menu` 7.13 –
  Focus on menu open · `#pe-upload` 8.1 – Upload: empty · `#pe-uploaded` 8.2 – Upload: an exam
  and a homework set added · `#pe-reading` 8.3 – Reading the files · `#pe-blueprint` 8.4 –
  Blueprint and twin preview (switch to Homework 4 with the tabs) · `#pe-settings` 8.5 – Set up
  practice · `#pe-library` 8.6 – Your practice. (A)
- `Quick Reviews.dc.html` (2): `#16-review-card` 16.12 – Quick review – Question answered ·
  `#16-review-done` 16.13 – Quick review – Done. `Study Hub v3.dc.html` (2): `#11-hub-resume` 11
  – Study Hub – With Resume card · `#11-hub-no-resume` 11 – Study Hub – Without Resume card. (A)
- `Study Guide v2.dc.html`, `Knowledge Tree.dc.html`, `Settings v2.dc.html`: a single frame
  each. (A)
- Question: §8.1 and §2.3 list `s-basket` third; here and in the source it is last in render
  order (labels run 1, 2, 4, 5, 6, 3). Nothing depends on the order, but frame "3" being a
  "study basket" entry point has no row in §2.1's ways in. Is the study basket a real entry
  point to build? (A)

## Appendix B. Embedded files

- 13 design files under `project/`: the nine `.dc.html` pages (Knowledge Tree 21,430 bytes;
  Quick Reviews 39,204; Quiz Launcher 7 132,951; Quiz Setup 51,919; Quiz Simulation 220,359;
  Settings v2 10,461; SideNav 7,101; Study Guide v2 36,685; Study Hub v3 44,642) and four
  scripts (`qtype-previews.js` 28,711; `sapling-graph.js` 6,136; `sapling-path.js` 3,081;
  `support.js` 69,150). (B)
- What to do with each: Quiz Simulation is the source of truth for the session, its right-hand
  dark panel never built. `SideNav.dc.html`: do NOT port. `qtype-previews.js`: port as a
  component. `sapling-graph.js`: use the repo's `ConceptNode`. `sapling-path.js`: use the repo's
  `KnowledgeGraph2D`. `support.js`: the design runtime, prototype only, do not port. (B)
- Assets: 6 fonts (Aleo variable + italic, IBM Plex Mono 400/500/600, SUSE variable); 19
  illustrations (by-unit, course-bio, course-math, course-phil, diagnostic, grp-attention,
  grp-exam, grp-mastered, grp-new, grp-progress, grp-ready, len-deep, len-quick, len-standard,
  map, mode-exam, mode-practice, quick-review, smart-groups); 4 logo files; 377 icon files (29
  names × 12 tones + the untinted set, 1,050,465 bytes); `reference/screenshots/*.jpg` +
  `index.json`, 89 files, 6,762,597 bytes. (B)
- The bundle unpacks to 508 files; the repo folder holds 510 (counted 2026-12-06): those 508,
  the folder's own `README.md`, and the bundle `sapling-quiz-handoff.html` itself. The brief's
  §1 says 509, written before the bundle was committed. (B)
- Question: the reference `README.md` says "347 icons" and "88 screenshots … with `index.json`";
  this appendix and the brief say 377 icons and 89 files (88 images + the index). The README's
  347 looks wrong (29 × 12 = 348, + 29 untinted = 377). The README also says the document half of
  the handoff "is not vendored here", which stopped being true when the bundle was committed. (B)

## Appendix C. Fixture questions

- The prototype's 28 questions as JSON. `answer`, `answerText`, `pairs`, `reason`, `keywords`,
  `modelAnswer`, `rubric` and `explain` are server-only in production. Every question has `id`,
  `type`, `concept`, `src`, `prompt`, `explain` and exactly three `hints`. (C)
- By id: q1 `mc` Mitosis, "What holds sister chromatids together until anaphase?", answer 1
  ("Cohesin proteins at the centromere"), `prereq: true`, Lecture 6, slide 4 · q2 `order`
  Mitosis, "Put the stages of mitosis in order.", `prereq: true` · q3 `tf` "Meiosis I separates
  sister chromatids.", answer False · q4 `sort`, 3 buckets (Mitosis / Meiosis / Both), 5 items ·
  q5 `connect`, 4 pairs `[1,3,2,0]` · q6 `diagram` "Label this homologous pair.", 3 labels · q7
  `predict` options 1/2/4/8, answer "2" · q8 `fill` "Fill in the missing word.", `answerMatch`
  `["prophase"]` · q9 `short`, 5 `keywords` · q10 `build`, 7 blocks (two decoys: "two",
  "diploid"), answer "Meiosis makes four haploid cells". (C)
- q11 `highlight`, 5 sentences, answer `[1,3]` · q12 `flaw`, 4 lines, answer line index 1 · q13
  `compare`, 4 rows × 2 columns (8 cells) · q14 `position`, 3 markers, `start` `[0.78, 0.2,
  0.5]` · q15 `calc` "6.4 pg of DNA in G1", `answerText` "3.2 pg" · q16 `manip` "Move the slider
  to the first point where the cells are haploid." · q17 `sketch` DNA amount from G1 through
  meiosis II · q18 `order` "Rank these … most first.", 3 items · q19 `explain`, 3 rubric points
  · q20 `dialogue`, `opening` + 2 `follow` lines. (C)
- q21 `mc` with `multi: true`, 5 options, answer `[0,2,3]` · q22 `why`, 4 options (answer 2) + 4
  reasons (reason 1) · q23 `data` Mitosis, chart "Share of dividing cells in each stage (%)",
  series Control `[45,20,15,20]` and Drug X `[25,68,2,5]`, answer 1 · q24 `scenario`, `stem` +
  `prompt`, 11 `keywords`, a `dictation` sample, a `modelAnswer` · q25 `case`, 3 MC parts
  (answers 0, 2, 3) · q26 `design` Mitosis, 4 MC parts (answers 0, 1, 2, 0) · q27 `passage`, 10
  sentences, `paras` `[3,7]`, source "Adapted from research on maternal age and trisomy 21", 2 MC
  parts + 1 evidence part (sentence 6) · q28 `steps`, 3 steps (answers 0.5, 0.25, 50; shown as
  "1/2", "1/4", "50"; the third with `tol` 0.5), each with a `why`. (C)
- Type coverage: 26 type ids over 28 questions; `mc` appears twice (q1 single, q21 multi) and
  `order` twice (q2 sequence, q18 ranking). Concepts: Mitosis on q1, q2, q23, q26; Meiosis on the
  other 24. The ids use the Simulation's names `order` and `diagram`, not the wire's `sequence`
  and `label`. (C)
- The file is in fixture-id order, but the Simulation shows a reordered queue: "the three newest
  types as Q4–Q6", which §12.1 confirms as Design (q26), Passage (q27) and Worked (q28). So a
  displayed "Q7" is fixture q4, and so on. §7.2's "q1, q21" are fixture ids. (C)
- Questions: q14 `position`, q15 `calc`, q16 `manip` and q17 `sketch` carry no machine-readable
  key here (no target order, no numeric value/tolerance/unit, no stages or target, no model
  curve); their keys live in the Simulation's code. q6 has no anchor positions and q8 no sentence
  with its blank. The seed pack and the per-grader tests need those from the source, not from
  this appendix. (C)

---

## The design pages (not handoff sections)

The handoff also asks for every design page to be read in full. State of that reading on
2026-12-06, so nobody mistakes it for more than it is:

- Read in full by Sonnet subagents, each returning a digest with `file:line` references and
  line coverage of 100%: `Quiz Launcher 7.dc.html` (982 lines), `Quiz Setup.dc.html` (396),
  `qtype-previews.js` (190), `Quick Reviews.dc.html` (313), `Study Hub v3.dc.html` (407), `Study
  Guide v2.dc.html` (261), `Knowledge Tree.dc.html` (223), `Settings v2.dc.html` (117),
  `SideNav.dc.html` (89), `sapling-graph.js` (92), `sapling-path.js` (49), `README.md` (68). A
  digest is a pointer, not a substitute: each page is re-read at source by whoever ports it,
  before its slice.
- What the digests establish that the handoff prose does not: none of these pages defines a CSS
  custom property (every colour is an inline literal); the only keyframes outside the Simulation
  are `qt-*` (Setup), `qs-drop` / `pe-spin` / `pe-scan` (Launcher) and `qs-drop` (Hub);
  `qtype-previews.js` has 27 keys (the 26 types + `rank`), each loop 3.8s linear with the cursor
  on `cubic-bezier(.4,0,.2,1)`; Settings v2 has exactly one quiz setting ("Hints and skip") and
  no stopwatch setting.

Questions the pages raise, for Jack:

- Quick Reviews: the list view ("Due now", queue, "Coming up", the "No wager, no XP lost." line)
  exists in the file but no frame renders it; both frames are full-bleed with no sidebar. The
  done screen shows "+40 XP" and the answered card "+0 XP", both old-rules numbers.
- Quiz Setup: section chips are computed (`focus` `{meiosis:["Prophase I"]}` on `s-added`) but
  no element in the concept card renders them, although §8.1 and the lane copy ("Narrow to
  sections") promise them. Where do they sit? The Length labels "6 min / 15 min / 25 min"
  disagree with the per-type time estimate the same file computes (Standard, 12 questions, AI
  preset: about 22 min). Which is shown?
- Quiz Builder: the reviewer note says "No recommendations or ranked groups", yet the Map (7.8)
  has a "Recommended" legend and a green glow on three concepts. Smart-groups, Quick Review
  cards and filter chips are computed but never rendered: confirm they are not built. The
  concept detail panel is drawn for Meiosis only; which chips and sections are conditional?
- Practice from files: no error states are drawn (over 30 pages, non-PDF, failed read, an empty
  blueprint); "Remove" on one file clears both; the 8.6 row "Homework 4 practice" shows "5/8 · so
  far" with the action "Start", not "Continue". Out of scope, or to be designed?
- Study Guide v2: the header's "Quiz this concept" links to `#s-section` with an empty focus,
  and `Quiz Setup.dc.html` has no `s-section` frame. Mastered sections have no quiz link.
- Knowledge Tree: "Recent quizzes" has no empty state. (And `main` has since deleted the
  standalone Tree page.)
- Dates in the fixtures disagree across pages ("Midterm 2 in 9 days" against "Fri, Nov 20" and
  "Missed Nov 12"). Fixtures only; noted so nobody copies one as a rule.

---

## Cross-reading: where the handoff, the spec and the hard rules meet

`docs/design/quiz-v2.md` (the spec, all 22 sections) and `docs/design/quiz-v2-handoff.md` (the
hard rules, §0–§11) were read in full after the handoff. They are not logged section by section
here; this is only where they touch what the handoff says. "Spec wins" and "handoff wins" follow
the brief's §3 (behaviour, grading, data and XP to the spec; copy and screens to the handoff).

Settled by the order of authority:

- Wager labels: the spec says "Guessing / Fairly sure / Sure" (spec §8.2); the handoff says
  "Unsure / Fairly sure / Certain" (6.4). Copy: handoff wins. The wire values are the spec's
  `unsure | fairly | certain` (spec §3.3).
- Retry leftovers: the spec's intro line is "N more are in your review queue" with a link to Due
  on Study (spec §9.3); the handoff's is "N more questions saved to your Quick Review" (6.7).
  Copy: handoff wins; the mechanism is the spec's (FSRS-due through evidence, no separate list).
- Partial credit is the spec's, not the prototype's: Sequence by Kendall distance (spec §4.17)
  against "≥ half positions" (7.2); Highlight by F1 (spec §4.20) against "≥1 right"; multi-select
  `credit = max(0, (hit − extra)/|key|)` (spec §4.1); `why` right answer + wrong reason = 0.5
  (spec §4.9); `calc` wrong unit = 0.5 (spec §4.22). Outcome bands: `credit ≥ 0.999` correct, `0
  < credit < 0.999` partial, `0` wrong (spec §5.1).
- Evidence is committed per graded answer, keyed by the response id (spec §8.1); stated
  confidence is never a weight (spec §8.2); `mastery_xp` is global and `quiz_v2` per user (spec
  §9.4, hard rule 6).
- Paths and ids: `/api/quiz/v2`, `quiz_v2_sessions`, `session_id` (spec §7; brief C2), not the
  handoff's `/api/quiz` and `attemptId` (10.2).
- The spec adds layout rules the handoff does not state (spec §10.4): Passage is two columns
  that each scroll while the page does not; the summary's answer grid wraps at about 13 per row;
  time-chart labels are Q1 and every 5th when there are more than 14 items; long questions scroll
  inside the question area with the action bar fixed.

Contradictions that are still open, for Jack:

- Grading timeout: the spec says the grader times out at 8 s and Check spins "up to 8 s, then
  ungraded path" (spec §5.4, §11); the handoff says "Checking…" after 1.5s and a 20s timeout
  (5.2, 9.2); the brief's §10b records "20s grading timeout" as decided. Which number is the
  constant, and is 8 s the grader's own timeout inside a 20s request budget?
- What "couldn't check" is: the spec's is outcome `ungraded`, the model answer shown, and "I got
  it" / "I missed it" self-assessment (spec §5.4, `POST /items/{id}/self-assess`); the handoff's
  is an error state, "Couldn't check this answer. Your answer is saved." · Try again, attempt not
  used (6.1, 9.2), and it draws no self-assessment buttons. Are these two different states
  (transport error against a grader that cannot decide), and if so what does the second look
  like?
- Try again after a partly-right first attempt: the handoff gives it ("Almost there" · Try
  again, 6.2); the spec says "once, after a wrong main-round answer" (spec §5.1, §9.2). The
  build returns `can_try_again`; which outcomes set it?
- Leave: the spec marks the session `abandoned`, resumable for 7 days (spec §7, §9.2, §9.6); the
  handoff's API table says "Leave does not abandon" (10.2) while its §6.9 defers to the spec.
- Hidden tab: the spec pauses the stopwatch as soon as the tab is hidden (spec §9.5); the
  handoff pauses after 60s hidden (9.3). Per-item time: the spec clamps to `[0, 30 min]` (spec
  §9.5); the handoff caps at 3× the recommended time for analytics and daily-goal minutes (9.3).
  Both, at different layers?
- Offline: the spec disables Check with the toast "You're offline" and pauses the stopwatch
  (spec §11); the handoff keeps the draft, shows the error state on Check and retries when back
  online (9.2).
- Hint and Study guide keys: resolved by the source. The handoff's keyboard table lists neither
  (6.10), but the simulator handles `H` (Hint) and `G` (Study guide) and lists both in its
  shortcuts popover (Quiz Simulation:998–999, :1520), and the spec lists H (spec §9.2). Both keys
  stay.
- Minimum to serve: the spec serves "what passed (≥ 3 items)" (spec §11); the handoff says 60%
  of the requested length (9.1); the brief's D1 resolves it as `max(3, 0.6 × requested)`. Noted
  as resolved, with the source of each half.
- Dialogue: the spec caps a dialogue at 6 student turns with "Finish" enabled after 1 (spec
  §4.15); the handoff has no Finish button, only Send and then Check (5.3, 7.2).
- Two tabs: the spec's answer is idempotent answers and a claim-once complete (spec §11); the
  handoff wants a `version` and a read-only second tab (3.6, 9.2). The brief's §5b already lists
  the missing `version` column as a gap; this is the spec side of the same gap.

Hard rules that govern how this work is committed (`quiz-v2-handoff.md` §2, §11):

- No AI attribution in any commit message, PR title, PR body or PR comment; commits are authored
  by the owner's git identity. Conventional Commits, many small commits, never squash, amend a
  pushed commit, force-push or `--no-verify`.
- Stop only for: a learning-system change beyond spec §19.4; a spec-versus-code contradiction
  the spec cannot settle; deleting something the plan does not list; a credential this session
  does not have (§11.6). The PR is never marked ready and never merged from a session.

---

## Quiz Simulation.dc.html and support.js, read at source

Both files were read in full, line by line, by me (not by a subagent): `Quiz Simulation.dc.html`
lines 1–1551 (template 39–861, script 863–1548) and `support.js` lines 1–1912. Line numbers
below are the committed file's. Where this section and an earlier bullet disagree, this section
is the later reading and the source line is quoted.

### The page and how to measure it

- The stage is a fixed 1440×900 box, centred, `transform: scale(s)` with
  `s = min((innerWidth − 244 − 24)/1440, (innerHeight − 24)/900)` (:41, :991). The 244 is the
  simulator panel (232 wide + 12 margin, :837). At 1708×924 `s` is exactly 1, which is why every
  measurement has to be taken at that window size.
- The stage has `border-radius: 6px` and sits on `#2a271f` (:16, :41); a capture has to crop the
  stage box, not the window.
- Screen changes fade: opacity to 0, swap after 230ms, back to 1, with `opacity .22s ease` (:42,
  :1021–1028). Summary numbers start 350ms after the swap (:1027).
- Type scale root: `'SUSE', system-ui, sans-serif`, 14px, line-height 1.5, `#1a1814` (:39);
  headings `'Aleo', georgia, serif`. Placeholders `#8a8372` (:19).
- The right-hand panel is the simulator's own control ("Outcome when you press Check": Auto,
  Correct, Partly, Wrong, Can't check; "Jump to question"; "Jump to 5s before time's up"; "Jump
  to screen"), not product UI (:837–860, :1458).

### The DC runtime (`support.js`)

- It is a generated, generic runtime ("GENERATED from dc-runtime/src/*.ts", :1), not session
  logic. The session's behaviour is the `class Component extends DCLogic` in the page's
  `<script data-dc-script>`; `support.js` compiles the `<x-dc>` template and re-renders it from
  `renderVals()` (:817–851, :1080–1104).
- It loads React 18.3.1 and ReactDOM from `unpkg.com` with SRI unless `window.__resources`
  supplies them (:1143–1153, :1838–1847). A Playwright capture of the prototype therefore needs
  network access, or those two URLs fulfilled from a local copy. Without them the page stays
  blank and a baseline would be captured blank.
- `<dc-import name="X" only="frame">` fetches the sibling `./X.dc.html` (:1642–1685), so the
  prototype must be served over http from its folder; opened as `file://` the embedded Hub,
  Builder and Setup frames do not load.
- `style-hover` / `style-active` attributes become generated classes whose declarations are all
  made `!important` (:428–431, :1542–1589). So a hover or active style in the prototype always
  beats the inline style, including an inline `transform` or `box-shadow`. The port has to give
  those states the same precedence.
- Every `{{ value }}` in text renders inside `<span class="sc-interp">` and every component in a
  `div.sc-host` (:607, :1034–1039). A computed-style read on the prototype must target the
  element that carries the `style` attribute, not the innermost span.
- `sc-if` / `sc-for` are plain conditionals and loops; the `hint-placeholder-*` attributes only
  matter while a design is streaming and never at rest (:611–660). The atomic class sheet
  (:1357–1360) is not used by the simulation (no `data-dc-atomics`).

### Session shell, as measured in the template

- Header: 76px, grid `auto minmax(0,1fr) auto`, gap 28, padding `0 40px` (:186). Close button
  40×40, radius 12, icon 14 (:187). Progress track 16px high, `#e6e1d6`, inset shadow; fill
  `min-width: 16px`, `width .6s cubic-bezier(.3,1.3,.5,1), background .3s`, `#688443` in the main
  round and `#c89b5e` in retry, with a 4px highlight stripe (:189, :1492). Label "Question N of
  M" / "Retry N of M", 13px/600 (:190, :1492). The fill counts the current question once
  feedback shows (:1392).
- Stopwatch slot is a fixed 200px (:193): clock icon 16, time 15px/700 tabular, a 48px sub-label
  that reads "Paused" or nothing, pause/resume and hide buttons 28×28 (:195–202). Hidden state is
  a "Show stopwatch" button, 32px high (:206). XP: gold star 16, "1,240 XP" 14px/700 (:209).
  Shortcuts button 30×30, radius 6, border turns `#597536` when open (:212, :1519).
- Chip row: 52px high, content width 1000, gap 10 (:216–217). Concept chip: height 36, padding
  `0 14px 0 11px`, border `1.5px solid rgba(42,39,31,0.12)`, `#fdfcf9`, **15px/700**, 12px dot
  (:218). Source chip: height 36, **padding `0 14px`**, 14px/600 `#3f3b31`, 14px file icon, gap 7
  (:219). "Skipped earlier" chip `#eef4f7` / `#b9cfdb` / `#2f5870` (:220); "Retry round" chip
  `#fbf3e6` / `#e6cfa6` / `#8a5a1c` (:221). Per-question time sits at the right of this row,
  14px, hidden with the stopwatch (:223).
- Body: scrolls (`overflow-y: auto`, `hidden` for Passage, :228, :1299); column width 1000, gap
  18, padding `10px 0 28px` (:229). Prompt `h2` 28px/700, line-height 1.3, letter-spacing
  −0.01em (:237). "How to answer" button 32×32 round beside it; its popover is 322 wide at
  `right: 0; top: 44px`, padding 12, radius 16, preview 296×170, caption 13px (:238–243).
- Info note above the prompt: "Let's check the foundation first: Mitosis" on prerequisite
  questions, "Warm-up done. Now Meiosis." on the first question after them (:231–234, :1393).
- The verdict banner and the "couldn't check" alert are their own rows between the body and the
  footer (wrapper padding `0 40px 14px`, card width 1000), not part of the footer (:603–628).
  Verdict: padding `20px 24px`, radius 16, 34px icon disc, label Aleo 24px/600, a second line of
  text 15px/700, explanation 16px (:615–624).
- Footer: 100px, grid `1fr auto 1fr`, gap 24, padding `0 40px`, top hairline (:630). Left: Hint
  (56px high, min-width 120, three 7px pips after a divider), then in feedback the source
  button, then "Study guide" / "Review in study guide" (:634–639, :1515). Centre: wager pill
  (`#e6e1d6`, padding 6, three 38px buttons, selected `#445D22` with `0 3px 0 #2f4016`) over a
  16px caption line (:641–648, :1499). Right: Skip (56px, min-width 120, lock icon) and Check
  (56px, padding `0 40px`, 17px/700); in feedback "Why?" / "Hide why" and the CTA (padding
  `0 44px`) (:650–665).
- Study guide drawer 420 wide over a `rgba(26,24,20,0.12)` scrim (:670–671). Shortcuts popover
  280 wide at `top: 66px; right: 40px` (:685). Notification: one at a time, centred at
  `top: 88px`, min 360 / max 560 wide (:827). Leave dialog 460 wide, buttons 52px (:815–820).

### Behaviour the script fixes

- Keys (:993–1002): Escape closes guide, shortcuts, leave and "How to answer". In an input,
  textarea, select or a `span[role=button]`, nothing else fires. Enter = Check, or the CTA in
  feedback. `H` = hint, `G` = toggle the study guide, `?` = toggle shortcuts. `1/2/3` set the
  wager only in the main round, while answering, with no hint used. The popover lists five rows:
  Check · Enter, Hint · H, Wager options · 1 / 2 / 3, Study guide · G, Close drawer or panel ·
  Esc (:1520).
- Check (:1111–1119) needs an answered question and, outside retry, a wager; it shows the
  spinner and resolves after 750ms. The spinner is `qs-spin 0.9s linear infinite`, 14px (:660),
  and the label changes to "Checking…" at once (:1524). The wager dims to 0.55 (:1501).
- Try again (:1122, :1389): any first main-round attempt that is not correct, partial included,
  shows the banner in its own colours with "Almost there" or "Not quite", the line "Attempt 1 of
  2" where the XP change normally sits, the text "Not quite yet. Take another look, use a hint
  if you need one, and try once more." and the CTA "Try again". No key is shown (`fb` is false
  while `tryAgain`, :1349). The Hint button stays available in that state, and pressing it
  starts attempt 2 (:1163, :1515). Attempt 2 labels: "Got it" / "Here's the right answer"
  (:1389). Retry-round correct reads "Fixed it"; otherwise "Nice work!", "Almost there", "Not
  quite" (:1388).
- Hints (:1162–1168, :1508–1511): three, labelled "Nudge", "Key idea", "First step"; the second
  carries "See in your study guide". Using one forces the wager to Unsure and locks it, with the
  caption "Hints used: wager set to Unsure." (:1166, :1500, :1502). Captions otherwise: "Set
  before you check", then the stake text.
- Skip (:1155–1161): main round only, never on the last question; under 3 hints it only shows
  "Use all 3 hints to unlock Skip." (warn); otherwise the question moves to the end, gets the
  "Skipped earlier" chip, and "Skipped. It comes back at the end." shows (positive).
- "Couldn't check" (:603–611, :1116, :1513): `role="alert"`, "Couldn't check this answer. Your
  answer is saved." with Try again, which re-runs Check. The attempt is not consumed.
- Predict (:1215–1220): "Lock in prediction" needs a wager first ("Set how sure you are
  first."), then reveals three stages at 0 / 0.6 / 1.2s and checks itself after 2000ms.
- Dialogue (:1208–1213, :1077): no Finish button. Send appends the student's bubble; the
  classmate replies after 1100ms behind a typing indicator, twice at most; Check is enabled once
  the student has sent one message and no reply is pending.
- Sequence drag (:1169–1188, :1363–1372): 68px row pitch, lifted row `scale(1.035)` and tilts up
  to ±2° with pointer speed, neighbours move by 68px on `transform .28s
  cubic-bezier(.2,1.3,.4,1)`; pointer deltas are divided by the stage scale. Arrows move one row.
- Stopwatch (:1006–1011): ticks once a second only on a question, switched on, not paused, with
  the leave dialog closed and the screen fully faded in. At the session budget it raises one
  sticky notice: "You've reached the recommended time" / "Keep going if you need to. Your time
  on each question is still tracked." / "Got it" (not raised while the stopwatch is hidden). It
  has no tab-visibility rule; that is the handoff's and the spec's.
- Notices (:1042): a plain one closes itself after 3200ms; a sticky one waits. Tones: info,
  warn, positive, time (:1456).
- XP counter (:1012–1016): every 30ms the shown number moves by `max(1, round(|gap|/6))`; the
  summary's by `/14`.
- Retry pick (:1134–1143): the wrong (not partial) main-round answers, scored `3` certain / `2`
  fairly / `0` + concept weight − `1.5` for long types, then three greedy passes to five. Intro
  reasons: "You were sure" for certain or fairly, else "Weak point" for the weak concept
  (:1533). Leftover line: "N more question(s) saved to your Quick Review" (:1534).
- Summary (:1401–1416, :1450–1455): squares 30×30, gap 6, in a 456px-wide wrap, which fits
  **12** per row (13 would need 462px); retry squares follow a divider and use gold for a fix.
  Caption "N correct · N partly · N missed" plus ", N fixed on retry". Stats: "Answered
  correctly" = `(correct + ½ partly) / answered`, "Hints used", "Skipped and returned". "Leveled
  up" pill when a concept crosses 45%. Time chart labels: every bar when 14 or fewer, else Q1
  and every 5th. Buttons "Back to study hub" and "Run it again", 320×60, in a 112px footer.

### Things in the script that are never shown

- `hasWagerChip` is hard-coded `false` (:1496) and `burstOn` is hard-coded `false` (:1527), so
  the wager chip (:224) and the "N in a row!" burst (:693–698) never render. `streak`,
  `streakFg`, `streakFill`, `needWager`, `wagerPulse`, `ansOp`, `ansFilter`, `timeUpOpen`,
  `timeUpText`, `tNote`, `tBudget`, `aimB`, `swFg`, `qAimText`, `qFg` and `qOverText` are
  computed and bound to nothing. None of these is a screen to build.
- `TYPES`, `AIM` and the `isRank` branch carry a 27th key, `rank` (:954, :969, :553–555), with
  its own text field "Why is your top choice first?". No fixture has `type: "rank"`: the ranking
  question q18 is `type: "order"` (:905). So Sequence's rank variant is drawn as a plain
  Sequence, and the `rank` field is unreachable.
- The old XP economy is all here and all superseded by the spec's §9.4: wager stakes `+10/−5`
  and `+25/−15` (:965), hint costs 2 / 4 / 6 with the header total `−2 / −6 / −12 XP` and the
  "Next hint costs N XP" title (:1165, :1509, :1511), per-answer deltas (:1123), `START_XP =
  1240` (:967). The layout of those slots is the reference; the numbers are not.

### Questions the source settles

- (4.3) Concept chip 15px/700 and source chip left padding 14: both are in the source (:218,
  :219). The brief's "per §4.3" should read "per Quiz Simulation:218–219".
- (5.2 / 5.7) Check's spinner is 0.9s (:660). §5.2's `.7s` is the "Transcribing…" spinner (:310,
  :388); the loading step spinner is `.8s` (:164).
- (5.6) `qs-up` is used with `.4s cubic-bezier(.2,1.2,.4,1) both` for the answer component and
  the verdict banner (:1503, :615) and `.5s cubic-bezier(.2,1.2,.4,1) both` for Session start
  rows (:113); the answer component's value is built in the script, which is why a scan of the
  template missed it. The same holds for `qs-shake .45s ease` and `qs-pop .4s ease` (:1503).
- (5.3) The hints header's right-hand slot is the running XP cost (:574, :1509). With no hint
  cost under the spec, the slot is empty; the brief already says to hide the cost and keep the
  pips.
- (7.2 / C) Keys the appendix lacks: Position is correct when the markers' left-to-right order
  is fixture order, partial when only the first is leftmost (:1099); Calculate is 3.2 within
  0.01, unit `pg`, partial on the wrong unit (:1100), units `pg`, `ng`, `µg` (:504); Manipulate
  is slider stop 2 of 0–3, "After meiosis I" (:1101, :1325); Sketch's model curve is the
  polyline `60,160 200,160 350,60 560,60 600,160 740,160 780,240 960,240` with three ringed key
  points (:544–547), graded in the prototype only by stroke count (:1102); Label's three slots
  sit at `(18,40)`, `(18,128)`, `(486,128)` in a 700×300 figure (:358, :1377); Fill's sentence is
  "Crossing over happens during ____ I, while homologous chromosomes are paired up." (:371).
  These prototype rules are fixtures for the seed pack and the e2e; grading stays the spec's §4.
- (6.2) Try again covers a partly-right first attempt in the simulator (:1122). The spec's
  "after a wrong main-round answer" is narrower. Still a question for Jack, now with the source
  on the handoff's side.
- Spec §10.4's "answers grid wraps at ~13 per row" is 12 in the source (above).

### Still open after the source

- Build's "answered when at least one block is placed" (:1069) against all-or-nothing grading
  (:1095): the simulator really does allow Check on a one-block answer. Not a transcription
  slip; a product question.
- Sequence is "answered" from the start (:1064), so Check is live on the untouched starting
  order once a wager is set. Intended, or should it need one move?
- The summary's "Run it again" returns to Session start with fresh state (:1539), and "Back to
  study hub" resets too (:1485). What "again" means in production (same plan, new items?) is the
  spec's to say and it does not.
- The leave dialog says "Your progress is saved and you can pick up where you left off" (:1529)
  while the simulator's Leave throws the session away (:1530). The copy is the requirement; the
  resume behaviour is the spec's §9.6.
