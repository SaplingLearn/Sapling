# Quiz v2 — handoff status

**Branch** `feat/quiz-v2` (PR #985, draft) · **worktree** `Sapling-quizv2` · based on PR #866
(`feat/learning-loop-reland`). **Last updated** 2026-12-06.

This is the working brief for whoever picks the branch up. It restates the standing
instructions, then records what is actually built, what is deliberately different from the
design, and what is left — slice by slice.

> **Read this first if you are new to the branch.**
>
> **The design source IS in this repo**, at `docs/design/quiz-v2-reference/` — slice 0
> (`e9f74f8e5`) committed the whole unpacked bundle there: 9 `.dc.html` pages
> (`Quiz Simulation.dc.html` is the session's single source of truth), `qtype-previews.js` and
> 3 helper scripts, `assets/icons/` (12 tone folders × 29 names + 29 untinted = 377),
> `assets/fonts/` (6), `assets/illustrations/` (19), `assets/logo/` (4), and
> `reference/screenshots/` (88 + `index.json`). **Nothing needs unpacking to port an asset or
> read the design.**
>
> What is **not** in the repo is the handoff's written *document* — sections 1–12 and
> Appendices A, B, C (interaction rules, motion catalogue, grading rules, frame list, the 28
> fixture questions). `design-handoff/` is gitignored, so that, plus `PLAN.md` and
> `READ-LOG.md`, must come from the owner as `sapling-quiz-handoff.html`. Every `§` citation in
> this file refers to that document.

---

## 1. The standing brief

Bring quiz v2 one-to-one with the latest design handoff. "Exactly" means the same sizes,
colours, shapes, shadows, borders, radii, fonts, icons, copy, button placement, states and
animations as the design, laid out to fit every common desktop and laptop screen. Treat any
difference you cannot justify from the handoff as a bug.

### Branch and system (decided)

- Stay on `feat/quiz-v2`. Quiz v2 continues as its own system: `services/quiz_v2/`,
  `components/quizV2/`, its router, its tables, the `quiz_v2` flag.
- The old quiz (`components/quiz/`, `services/quiz/`, including the W7 port inside them)
  stays as the flag-off path. **Do not edit it to add v2 behaviour.**
- Reuse shared pieces — `apply_graph_update`, FSRS, `quiz_gates`, agents, `Dialog`,
  `ConceptNode`, `KnowledgeGraph2D`, tokens — rather than copying them.
- **Do not edit the `Sapling-pr866` worktree.**

### Order of authority

1. Screens, layout, copy, motion, question-type UI → **the handoff wins**.
2. Product, backend, learning decisions (XP, mastery, evidence, data model, models,
   dictation, flags, commits, no AI attribution) → **`docs/design/quiz-v2.md`** (owner-approved
   2026-12-03) and the hard rules in **`docs/design/quiz-v2-handoff.md`** win.
3. Inside the handoff, the **design source files** win over the written sections, which win
   over the screenshots.
4. Where §3.4 and the "Screen sizes" section below disagree, **this file wins**.

### Rules throughout

- If something is unclear after reading the handoff, the design source and the spec, **ask
  the owner** rather than guessing.
- The quiz session is **full-screen focus mode**; every other quiz page uses the real SideNav
  and app shell (§3.2).
- The **server** grades, scores XP, writes mastery evidence and schedules reviews. The client
  only renders what the server returns. **Answer keys never reach the browser before the
  final verdict.**
- With `quiz_v2` and `mastery_xp` off, the product behaves **exactly as today**. Never edit or
  regenerate pinned flag-off tests, snapshots or test ids to make them pass — if one fails,
  fix the code.
- Leave the temporary re-export shims and the modules teammates' open PRs touch alone.
- Do not delete anything the tutor, flashcards, study guide or learning loop still use.
  Search callers first.
- New tables or columns must allow existing rows, and go into the account wipe and seed lists.
- **Always say whether the reader is looking at the real model or test fixtures.**

### Screen sizes (decided)

Components keep their exact size on every screen; only the layout around them adapts.

Supported viewports (CSS px): 1280×720, 1280×800, 1366×768, **1440×900** (the design's size),
1512×982, 1536×864, 1600×900, 1680×1050, 1920×1080, 1920×1200, 2560×1440.

The real SideNav is a 64px rail that opens *over* content, so app-shell pages lay out in
(viewport width − 64px). **The quiz session has no SideNav.**

- **Fixed everywhere:** text, buttons, inputs, selects, toggles, chips, option rows, answer
  cards, drag cards, tiles, icons, illustrations, concept nodes, dialog content, the session
  header and footer heights, and the 1000px question column (which may only shrink below
  1080px viewport width). Inside a component nothing changes: padding, inner gaps, radius,
  border, shadow.
- **Adapts:** the space *between* and *around* components, via spacing tokens per band.
  Width bands: compact <1366, base 1366–1599, wide 1600–1919, xwide ≥1920. Height bands:
  short <800, normal 800–999, tall ≥1000. Horizontal scale 0.75× / 1× / 1.15× / 1.3×;
  vertical 0.75× / 1× / 1.2×. Round to whole pixels.
  Tokens: `--page-pad-x`, `--page-pad-y`, `--section-gap`, `--column-gap`, `--grid-gap`,
  `--stack-gap`. **Write all layout spacing as these tokens**, never the design's raw px.
- Grids keep the design's column count and tile width; extra width goes into `--grid-gap` up
  to its band value, then the grid centres. On compact screens a grid may drop a column
  rather than shrink tiles — **say where that happens**.
- Side panels and asides keep their design width; the main column fills the rest.
- Content is centred; leftover width splits equally. Cap each page's content at its design
  width plus the tokens' extra, so very wide screens do not spread components apart.
- Session: header and footer span full width with `--page-pad-x`; the question column is
  centred; the middle area scrolls when taller than its space and the bands never scroll
  away. **The Check button is always visible.**
- Short screens (720/768): nothing is cut off. Dialogs use
  `max-height: 100vh − 2 × --page-pad-y` and scroll inside.
- Components drawn on a 1000-unit canvas (Connect lines, Position track, Sketch, charts,
  diagram labels) keep their coordinates and scale with the column.
- **No `transform: scale`, no zoom, no viewport-based font or component sizes.** Browser zoom
  80–200% works. No horizontal page scroll at any supported size.

> ⚠️ **The spacing-token system above is NOT built yet.** `--page-pad-x`, `--section-gap`,
> `--column-gap`, `--grid-gap` and `--stack-gap` do not exist in `tokens.css`. Current layout
> spacing is written as literal Tailwind utilities. See §5, "Carried debt".

### Per-slice procedure (unchanged)

1. Build it to match the design source exactly.
2. Add that slice's tests from §11 and spec §21.
3. Verify, and put every result in the slice report:
   - **Screenshot diff at 1440×900** against the reference, every screen and state, with a
     pixel-diff tool. Fix every difference the handoff cannot justify; report the rest with
     reasons.
   - **Computed-style check**: a Playwright script comparing `getComputedStyle` for key
     elements (font family/size/weight/line-height, colour, background, border, radius,
     padding, box-shadow, width, height) between prototype and build. List every mismatch.
   - **Screen-size check**: render every screen at all 11 viewports. Assert each component's
     width and height equal its 1440×900 size (except the column below 1080 wide and any grid
     that dropped a column), nothing overflows or overlaps, no horizontal scroll, content
     centred, Check visible. Include shots at 1366×768, 1536×864, 1920×1080.
   - **Motion check**: record the same interactions as the reference videos, side by side;
     confirm each named constant matches.
4. Walk the slice in a browser as a student, **on the real model with a seeded account**
   (tests stay hermetic). One click sends one request; every wait shows a state.
5. Run the **full** backend, frontend and e2e suites — not a subset.
6. Commit, then stop. Send the owner the local URL, the screenshots beside the reference, the
   three screen-size shots per screen, the motion recordings, the computed-style mismatch
   list, and **what you did not check**.

---

## 2. Slice map

| # | Slice | Status | Spec phase |
| --- | --- | --- | --- |
| **0** | Docs swap | ✅ **done** (`e9f74f8e5`) | — |
| **1** | Session shell, focus mode, routes, deterministic types, per-answer grading | 🟡 **in progress** — see §3 | §2, §4, §5 |
| **2** | Generation: attempt-first + job + SSE events — **highest-risk slice, see below** | ⬜ not started | §6 |
| **3** | Hints, skip, wager, two attempts, XP display | ⬜ not started | §9.4, §13 |
| **4** | AI-graded types (short, explain, scenario, flaw fix, dialogue, sketch) | ⬜ not started | §5.3 |
| **5** | Visual types and figures (label, data, sketch, manip, predict, position, connect) | ⬜ not started | §4.16 |
| **6** | Retry round + Quick Reviews | ⬜ not started | §9.3, §16 |
| **7** | Summary + Study Hub progress update | ⬜ not started | §9.5 |
| **8** | Builder, Setup, type picker | ⬜ not started | §9.1, §16.4 |
| **9** | Practice from your files | ⬜ not started | §6.8 |

Slices 2 and 3 carry migrations and new endpoints; see `design-handoff/PLAN.md` §1 for the
per-slice file/endpoint/migration table (not in this repo — get it from the owner).

#### Slice 2 is the one real architectural rewrite on this branch

§10.3 requires: create the attempt immediately (fast POST returning `attemptId`), generation
continues in the background, **each verified question streams individually** as
`question_ready`, and the session begins once the first slot is ready.

What `services/quiz_v2/sessions.py::_run` does today (~lines 370–482): `POST /sessions` *is*
the `EventSourceResponse`, held open for the whole generation, emitting four coarse
`status` events — read, concepts, write, check — then one final `ready`. Every item is written
in one `write_batch` (line 413), checked in one `checking.check_batch` (line 425) and stored in
one `_store_items` (line 453). **There is no per-item `question_ready` anywhere in the
codebase**, and the student cannot start before the entire batch finishes checking.

Turning that into a per-slot streaming loop is a control-flow rewrite of the core generation
sequence, not a tweak. Budget for it accordingly — it is the single highest-risk item on the
branch. The underlying pieces (writer, gates, store) are all reusable; it is the orchestration
that has to change.

### What already exists (measured 2026-12-06, not recalled)

The slice table above is about *design fidelity and flow*, not about whether code exists. A
surprising amount does. Before assuming something is missing, check:

| Area | State |
| --- | --- |
| **All 26 question types** | **Implemented on both sides.** Frontend `types/index.ts` pins `TYPE_COUNT = 26` and maps every key across `TypeA`–`TypeE`; `rendererFor`'s fallback to the `short` renderer is currently **dead code** (no key is missing). Backend `types/__init__.py` has all 26 modules and an import-time assertion that the set matches `TYPE_KEYS`. |
| **Backend service** | 73 files, ~15,290 lines under `services/quiz_v2/`. `wire.py` (1,478) is the seam; `store.py` (558) is the only DB-touching module. |
| **Endpoints** | 23 already mounted in `routes/quiz_v2.py` (sessions, items, hints, skip, self-assess, dialogue, report, source, source-sets, resume, history, retry). |
| **Frontend** | ~19,000 lines under `components/quizV2/`, ~4,300 under `lib/quizV2/`. Builder, Setup, TypePicker, Practice, Reviews, Summary and RetryIntro components all exist as files. |
| **Migrations** | 6, all 2026-12-03..05: `quiz_v2_flag`, `_sessions`, `_items_responses`, `_sources`, `_events`, `_items_is_spare`. |
| **Stub markers** | **Zero.** No `TODO`, `FIXME`, `NotImplementedError` or "not implemented" anywhere in ~34,000 lines of quiz v2 code. Every `return null` is a genuine guard clause. Incompleteness must be inferred from behaviour and test gaps, never from code markers. |

So slices 2–9 are mostly about **wiring, flow, design fidelity and verification** over code that
largely exists — not about writing it from nothing.

### Is the existing code compatible with the handoff? (audited 2026-12-06)

Short answer: **yes.** This is not a codebase built against a retired design. It was built
faithfully against `docs/design/quiz-v2.md` — the owner-approved backend spec that handoff §10
*explicitly subordinates itself to* on data model and API ("the owner-approved quiz v2 spec …
wins over this section"). Rough allocation across `services/quiz_v2/` + `lib/quizV2/`:

| | Share | What |
| --- | --- | --- |
| **Directly usable as-is** | ~70% | the 26 type modules, grading and partial credit, mastery/XP through `apply_graph_update` + `mastery_xp_service`, the two-attempt machine, session/item CRUD, stopwatch, retry round, source-sets, catalog/config |
| **Targeted modification** | ~20% | the three genuinely missing capabilities below |
| **Structural rewrite** | ~10% | the generation pipeline (see §Slice 2 risk) |

#### Not a defect: the wire-shape "disagreement"

The handoff §7.4 sketches `GradedAnswer` as flat
`{verdict, attempt, final, xpDelta, xpTotal, explanation, why, reveal, misconception}`. The
code returns `{outcome, credit, feedback{…}, mastery, xp{delta,total,enabled}, can_try_again}`.

**Frontend and backend agree with each other** — both follow the spec. Every semantic the
handoff asks for is present, under different keys, plus `credit` and `mastery` which the
handoff's sketch lacks. Since the order of authority puts the spec above the handoff on API
shape, and the handoff's own field names are illustrative, **keep the current shape.** Do not
rename these to match the sketch; that would be a large diff for no behavioural gain and would
break the spec's contract.

The one genuinely narrower spot: the code's `outcome` enum adds `ungraded` and `skipped`,
which the handoff's `verdict` enum has no concept of. That is the code being *more* complete,
not less.

#### Three real gaps — capabilities, not naming

| Gap | Handoff requires | Repo today |
| --- | --- | --- |
| **No `version` column** | §10.2: "all responses include `version` for the 409 stale-tab check"; §9.2: "server rejects stale writes (409 with a version number)" | Zero occurrences of an optimistic-concurrency field anywhere in `services/quiz_v2/`. The only 409 is duplicate-answer idempotency via `client_request_id` — a different mechanism that does **not** detect two-tab conflict. Spec §21 has a two-tab test; it cannot pass as built. |
| **No draft autosave** | §9.2 requires `PATCH /attempts/{id}/progress` | Only `POST /sessions/{id}/stopwatch` exists, and no draft-answer field exists on any of the three tables. **A refresh mid-question loses the student's in-progress written answer.** |
| **No hub-delta** | §8.6's Study Hub progress update | No endpoint, route or service function, and no snapshot columns. Slice 7. |

Smaller shape notes, workable as-is: `quiz_v2_sessions` has no `mode` column (`status` doubles,
with `'retry'` as a status value); scope/settings live inside encrypted `plan_json` rather than
the plaintext resume columns §10.7 describes.

#### §1.4 reversals / §10.8 retirements

All 26 types first-class and two attempts (was one) are **confirmed done**. Exam Twin is
**not** retired — `learning/quiz_session_mode.py` still defines it and `services/quiz/`
still references it — but that is the flag-off path, which §10.9's rollout keeps alive until
cutover, and §10.8 itself says "ask before deleting". Open, not a violation. (Owner decision
already recorded: build no Exam Twin screens, delete no Exam Twin code in this PR.)

### What is redundant — keep / adapt / delete (audited 2026-12-06)

Checked against the committed design source and repo-wide usage. Don't delete anything that is
not on this list without doing the same check.

| Item | Action | Why |
| --- | --- | --- |
| `quizV2/typeIcons.ts` | **KEEP** | 26 glyph paths verified byte-identical to the current `QT` map |
| `quizV2/setup/icons.ts` | **KEEP** | Already collapsed — re-exports `TYPE_ICONS`, no second copy |
| `types/index.ts` `FALLBACK` | **KEEP, document** | Unreachable today (all 26 keys have entries, pinned by `TYPE_COUNT`). A real safety net, not scaffolding |
| `quizV2/artPaths.ts` | **REGENERATE** | Hand-copied, holds **2 of 29** icon names. Geometry is tone-invariant → codegen from `quiz-v2-reference/assets/icons/<one-tone>/*.svg` |
| `previews/definitions.ts` | **ADAPT** | `qtype-previews.js` has **27** keys — `sequence` *and* `rank`, matching `catalog.py`'s `VARIANTS["sequence"]`. `PREVIEW_BY_TYPE` has no `variant` dimension, so a `sequence.rank` item shows the wrong caption, though `TypeD.tsx:225-311` renders the variant correctly |
| `previews/HowToAnswer.tsx` scenes | **KEEP, known gap** | Captions are verbatim; the scenes are abstract redraws, not ports of the reference's literal animations. Deliberate simplification — raise before investing |
| `rollups.readiness_for` / `by_scope` / `Readiness` | **DELETE** | **Dead in production.** Only `rollups.py` and its own test reference them; the readiness UI is a different path that never imports `rollups` |
| `rollups.is_due` | **MIGRATE then DELETE** | Q7. Two callers: `reviews.py:114-115`, `wire.py:306`. `LearnerState` already has `fsrs_due_at`, so no adapter needed. Then `_retrievability`, `DEFAULT_WEIGHT`, `_weight` go too and the module all but disappears |
| Invariant comments in `reviews.py` / `wire.py` | **UPDATE with it** | Both assert "due is decided once, here". False the moment one caller moves — move both together |
| `Icon.tsx` vs the handoff icon set | **KEEP both** | Different systems by design, but **10 names collide** with different artwork: `check`, `clock`, `home`, `lock`, `mic`, `plus`, `search`, `send`, `stop`, `target` |
| Exam Twin, `components/quiz/`, `services/quiz/` | **LEAVE ALONE** | The flag-off path §10.9 keeps alive until cutover |

**This resolves Q11.** It asked whether deleting `rollups.is_due` would break `readiness_for`
and therefore the "exam ready" claim. It would not — **`readiness_for` has no production
callers at all**, and the exam-readiness UI is served by a path that never imports `rollups`.
It can be deleted outright rather than rewired. Confirm with the owner, but no design decision
is needed.

**Nothing else is orphaned.** Every other component and lib module under `components/quizV2/`
and `lib/quizV2/` has a live non-test importer, and the three sources of question-type metadata
(`catalog.py`, `typeIcons.ts`+`setup/icons.ts`, `Quiz Setup.dc.html`'s `QT`/`GROUPS`) agree on
all 26 keys, names, groups and order.

### Test gaps (frontend composition layer)

31 quizV2 frontend test files, 48 `test_quiz_v2_*.py` on the backend, 8 quiz Playwright specs
(2 explicitly v2: `quiz-v2-learning.spec.ts`, `quiz-v2-types.spec.ts`). The types are well
covered. The **screen/composition layer is not** — these have no dedicated test:

`QuizV2Root` · `QuizV2Reviews` · `QuizV2Summary` · `SessionFooter` · `setup/TypePicker` ·
`setup/SettingsRail` · `setup/ConceptCard` · `builder/builderModel` · `practice/PracticePane` ·
`types/Chart` · `types/GeneratedDiagram` · `types/shared` · `types/useDragDrop`

Also unverified: whether `store.py` (the only DB writer) has store-level coverage, or only
incidental coverage through `test_quiz_v2_sessions/items/routes`.

---

## 3. Slice 1 — what is done and what is left

### Done

- Focus mode: the session fills the viewport with **no SideNav** (`d0e2b0198`, `3fb51920e`).
- Per-session URL: `/quiz/session/[id]` (`7d78973a6`).
- The design's raised language on every key and answer surface (`bf26ee128`, `f36845559`).
- The verdict names which attempt it is talking about (`05e260076`).
- Two live blank-icon bugs fixed — `QuizV2Summary`'s `clock` and `panels`' `info` were names
  the registry did not have, and `Icon` returns `null` silently (`cbcb696aa`).
- Options pair two to a row where they fit, which is what keeps the fourth option off the
  footer (`d245027c5`).
- The handoff's own filled artwork inlined as `QuizArt` + `artPaths.ts` (§4.4), replacing the
  single-stroke `Icon` glyphs on the session's keys.
- A measurement harness: `e2e/design/measure.mjs` (design-vs-app box diff) and
  `e2e/design/sizes.mjs` (every element's size beside its target).
- `designContract.test.tsx` pins the numbers the design states.

### Left — blocking

| What | Why it is not done |
| --- | --- |
| **Source-locator chip** | Needs embeddings. `GEMINI_API_KEY` is invalid, so grounding returns `source: null` and every item shows "General practice". Anthropic has no embeddings API, so this cannot move to the Anthropic key — it needs a valid Gemini key or a different embeddings provider plus a full re-embed of `course_chunks`. **Owner action.** |
| **XP display** | `mastery_xp_on()` resolves the flag **globally** (`flag_on(FLAG, None)`, spec §9.4). `/api/flags` reports `on` because a per-user target is set, but the global is off, so XP is dark. **Owner action — config, not code.** |

### Left — not blocked

| What | Notes |
| --- | --- |
| **§11's visual-diff baseline** | The 88 bundled screenshots are unpacked and indexed, but the **Playwright capture of the prototype has not been run**, so there is no diff baseline. This is explicitly slice-1 work. |
| **Motion constants + Playwright assertions** | §5.7's table is not extracted into named constants, and no motion test exists. |
| **26 types end to end** | No per-type e2e. |
| **Seed pack** | Q8/§11's static no-LLM pack under `services/account_seed/packs/` does not exist. |
| **axe + keyboard + reduced-motion audit** | Not run. §11 puts the audit in slice 1. |
| **The 11-viewport responsive test** | Not written. Nothing currently asserts the screen-size rules above. |
| **Full backend suite** | Not run this session. |
| **e2e suite** | Not run this session. |
| ~~`typeIcons.ts` re-verification~~ | **Done 2026-12-06 — it is correct.** All 26 glyph paths are byte-identical to the current `quiz-v2-reference/Quiz Setup.dc.html` `QT` map. Earlier notes (and `PLAN.md`) warned it came from a retired file; that worry is resolved. Keep as-is. |
| **`?` "How to answer" popover** | Built, not polished against the frame. |
| **Feedback footer transform** | §6.2's `source · Review in study guide · Why? · Continue` row is not built. |

---

## 4. Deviations from the handoff (deliberate, owner-approved 2026-12-06)

These are the only places the build knowingly differs from the design source. Anything else
that differs is a bug.

**The problem.** Every number in the design was measured off the prototype at 1:1 in its
**1708×924** frame. (The prototype renders at `transform: scale(0.88)` to fit its reviewer
panel — it must be opened at 1708×924 for its own transform to be identity. Measuring it at
any other size silently invalidates every reading.) The question column is a fixed 1000px, so
1708 is the only width at which those absolute px are the *proportion* that was drawn. On a
real laptop the same column is 69–78% of the screen, and a 56px key that read as confident at
1708 reads as oversized at 1440 — with nowhere left for the question. §3.1 forbids
`transform: scale` and §3.4 says "≥1440 — as designed; extra width becomes margin", so the
handoff mandates exactly the thing that fails.

**The resolution.** The quiz is sized against the app it lives in, not the frame it was drawn
in. Each number is matched to its twin in `styles/components.css` (`.btn--lg` 39px, `.btn` 36,
`.btn--sm` 28), so a student moving from the study guide into a quiz does not feel the
controls grow. Scaled flat, not stepped at a breakpoint — an earlier attempt kept the
prototype's numbers and shrank them under `max-[1599px]`, which made the design three
different sizes and the right one at a width nobody has.

| Element | Design | Build | Note |
| --- | --- | --- | --- |
| Footer keys (Hint, Guide, Skip, Check) | h 56, r14, 15–17px | **h 40, r12, 14px** | §4.3 draws its *own* 40px key (`height:40px;padding:0 16px;font-size:14px`) — this is that one |
| Option row | h 60, pad 12/18, 17px | **h 48, pad 9/14, 15px** | §4.3's own **compact** row; the design draws three densities (60/54/48) and keeps r14 at all of them |
| Chips (concept, source, wager) | h 36, 14–15px | **h 28, 12px** | labels the question rather than competing with it |
| Question stem | 28–30px/700 | **22px/600 Aleo** | face and tracking are §4.2's (`font-serif`, −0.015em); only the step is scaled |
| Header band | 76px | **60px** | a band is sized by the keys standing in it |
| Footer band | 100px | **76px** | same |
| Option gap | 12px | **16px** | each row sits on a 4px solid shadow, so the *visible* gap is 16−4=12 — the design's number, measured correctly |
| Key radius | — | **`--r-quiz-key` 12px** | new token; `--r-quiz` stays 14 for rows. A key is not a row |
| Key border | 1px | **2px** | §4.3's own `border:2px solid rgba(42,39,31,0.14)`; the 1px hairline made keys read as pills |

Also deviating, and **awaiting an owner call**:

- **The header's "ahead" / "on pace" word is not in the design.** It has a test and a written
  rationale. Left in place pending a decision — remove it or bless it.

Open design deltas **not yet fixed** (found by measurement, real):

- Concept chip should be **15px/700** per §4.3; it is 12px/700 after the scale-down. Decide
  whether the scale or the design wins here.
- Source chip should be **pad-left 14**; it is 10. `Pill` is one component, but the design
  differentiates by chip kind.

---

## 5. Carried debt

- **The band-scaled spacing tokens do not exist.** `--page-pad-x`, `--page-pad-y`,
  `--section-gap`, `--column-gap`, `--grid-gap`, `--stack-gap` are specified in §1 above and
  are not in `tokens.css`. Layout spacing is currently literal Tailwind utilities, which
  means the width/height bands are unimplemented. **This should probably be the first thing
  the next person builds**, because every later slice is supposed to be written in those
  tokens and retrofitting them is worse.
- **The handoff's written document does not travel with the branch.** The design *source* does
  (`docs/design/quiz-v2-reference/`, see the note at the top), but `design-handoff/` is
  gitignored, so sections 1–12, Appendices A–C, `PLAN.md` and `READ-LOG.md` live only on the
  original machine. Every `§` citation in this file and in the code comments points at a
  document a new reader cannot open. Worth either committing the document part or keeping a
  copy somewhere the team shares.
- **Two definitions of "due" still coexist.** Q7 decided `learning/learner_next.is_due`
  (`fsrs_due_at <= now`) is canonical and `rollups.is_due` goes — **not done yet**. Q11 notes
  `rollups.is_due` also feeds `readiness_for` (the "exam ready" claim), so removing it changes
  exam readiness too. Still open.
- **11 files are over the 800-line `max-lines` limit.** All pre-existing, none in quizV2:
  `notetaker/page.tsx`, `GradescopeSyncModal`, `KnowledgeGraph2D`, `LoopLearn`, `Admin`,
  `AdminAnalytics`, `Dashboard`, `Gradebook/Course`, `Social`, `lib/api.ts`,
  `graph/radialLayout.ts`.

---

## 6. Decisions already made (do not relitigate)

- **XP display**: keep the design's three XP animations (float after Check, counting top-bar
  total, counting summary total), showing **mastery XP from spec §9.4** — gains green, losses
  neutral grey, `+0 XP` grey, **no float for hints**. A zero or negative summary still counts
  and shows.
- **Wager stakes text**: do **not** show it. `+10 / −5` and `+25 / −15` are gone from
  `WAGERS` (the `stake` field is deleted and a test pins its absence). The caption
  ("Set before you check") and the hint line ("Hints used: wager set to Unsure.") stay.
- **Exam Twin**: build no Exam Twin screens and delete no Exam Twin code in this PR (Phase 4).
- **Quick Reviews**: answers are evidence, so mastery XP moves both ways; "No wager, no XP
  lost" is dropped. **The wager IS shown** — this overrides §6.4. The retry round keeps no
  wager. A review still gets one attempt.
- **"No change"**: feedback shows `+0 XP · <Concept> stays at N%` plus the spec's reason
  ("Already counted today"); summary rows and the Hub update show a grey **"Steady"** chip.
  Exact strings go in the slice report for approval.
- **Stopwatch**: Setup owns the toggle; Session start shows it only when Setup was skipped.
- **Diagnostic**: deferred. Build Builder 7.10 with "Start diagnostic" **hidden**.
- **Routes**: every session has its own URL. New routes only when `quiz_v2` is on; with it on,
  old `/quiz?…` links redirect; with it off nothing changes.
- **"Due"**: `learning/learner_next.is_due` is canonical (see §5 — not yet implemented).
- **Seed pack**: static, no-LLM, under `services/account_seed/packs/`, test and review
  accounts only.
- **Generation defaults**: serve if `passed >= max(3, 0.6 × requested)`, else regenerate once
  then fail; 20s grading timeout; 60s hidden-tab pause; 2,000-char written cap; 3× per-question
  time cap; no spinner >30s without a step change.

---

## 7. Still open — needs the owner

| # | Question |
| --- | --- |
| **Q3** | **"No change" state.** The owner asked to see a design before it is built. §6.3 says a zero total "still counts and shows; the screen does not change" — sufficient, or is wording wanted? |
| **Q10** | **Stuck ladder.** The old Shell frame had "What got you stuck?" and a worked solution (`5-1-stuck` / `5-1-solution`), excluded on the reading that §19.4 Q4 caps the help ladder at H1–H3. The new §6.5 describes three hints and says nothing about a stuck ladder. Is it out for good? |
| ~~**Q11**~~ | **Answered by the 2026-12-06 audit — no decision needed.** The worry was that deleting `rollups.is_due` would change `readiness_for` and so the "exam ready" claim. It does not: **`readiness_for` has no production callers**, and the readiness UI is served by a path that never imports `rollups`. Delete `readiness_for`/`by_scope`/`Readiness` outright; migrate the two real `is_due` callers to `learner_next`. Confirm before removing, but there is no design question here. |
| **Q12** | **Quick Reviews attempts.** §6.2 gives a review one attempt; the main session gets two. With the wager now shown in reviews, is one attempt still right? |
| — | **Pull Builder (slice 8) forward?** It is the largest missing surface (19 frames) and slices 2–7 do not depend on it. |
| — | **The "ahead"/"on pace" word** in the header (see §4). |
| — | **Embeddings provider** (see §3, blocking). |

---

## 8. Known conflicts between the handoff and the spec

Resolved per the order of authority; recorded so nobody re-derives them.

| # | Conflict | Follow |
| --- | --- | --- |
| C1 | XP per answer | No conflict — §6.3 defers to spec §9.4 |
| C2 | §10.2 names `/api/quiz`, `quiz_attempts`, `attemptId`; spec uses `/api/quiz/v2`, `quiz_v2_sessions`, `session_id` | **Spec.** `/quiz/session/[id]` is the UI route only |
| C3 | §10.8 "retire Exam Twin wrappers" | **Neither** — Phase 4 |
| C4 | §6.5 Settings "Skip anytime" removes the lock; we have the lock, not the setting | Handoff. Slice 3 + Settings in slice 8 |
| C5 | §6.2 retry verdict "Fixed it"; our verdict set has no such label | Handoff (copy). Slice 6 |
| C6 | §7.1 `label`↔`diagram`, `sequence`↔`order` ids differ in the prototype | Picker ids are canonical; our keys already match |
| C7 | §7.1 "Rank & judge" not in the picker; rank = Sequence + `ranking: true` | Handoff. No `ranking` flag yet — add in slice 5 |
| C8 | §9.1 "serve what passed if ≥60%" vs our `MIN_SERVABLE_ITEMS = 3` | Resolved as D1: `max(3, 0.6 × requested)` |

---

## 9. How to verify what is here

```bash
cd frontend
npx vitest run src/components/quizV2   # the quiz's own suite
npx tsc --noEmit                       # typecheck
node scripts/complexity_ratchet.mjs    # max 25
node scripts/max_lines_ratchet.mjs     # max 800 (11 pre-existing offenders)

# measurement, against a running dev stack (:3000 app, :5050 api)
W=1440 H=900 SESSION_ID=<id> node e2e/design/sizes.mjs
```

`sizes.mjs` prints each element beside its target and marks which targets are the handoff's
and which are the 2026-12-06 app-scaled deviations.

### Known-failing baseline, measured 2026-12-06 — do not chase these

**Frontend** (`npx vitest run` from `frontend/`): **6,702 pass, 18 fail** across 14 files.
**None are quizV2** — flashcards, chat security, `dependencySecurity`, `licensedFonts`,
`saplingSymbol`, `feedbackFlows`, `StudyViews`. The `dependencySecurity` ones are the
documented Windows CRLF digest mismatch (normalise `patches/` to LF); `saplingSymbol` arrived
with the logo merge from main.

**Backend** (`python -m pytest tests/ -q --deselect "tests/test_worker.py::test_sigterm_sets_the_stop_event"`):
**19,892 pass, 128 fail**, 643 skipped, 45 min. **Zero are quiz_v2.** The causes are almost
entirely platform, not code:

| Cause | Count | What it is |
| --- | --- | --- |
| `AttributeError: module 'signal' has no attribute 'SIGPROF'` | 74 | SIGPROF is POSIX-only; the linear-time perf guards cannot run on Windows |
| `UnicodeDecodeError: 'charmap' codec` | ~40 | UTF-8 files read under the Windows ANSI codepage |
| `ModuleNotFoundError: docling` / hermetic egress | 4 | `docling`/`torch` are in `requirements-worker.txt` and deliberately not installed |

That leaves ~a dozen real assertion failures, all in the learning-loop suite this branch
**inherits from its base (PR #866)** — `test_learning_loop_invariants`,
`test_learning_check_items`, `test_e2e_learning_rate_env`, `test_migration_units`. Whether the
base itself is clean has **not** been verified; assume inherited until shown otherwise.

The `--deselect` is mandatory on Windows: `test_sigterm_sets_the_stop_event` does
`os.kill(os.getpid(), SIGTERM)`, which on Windows maps to `TerminateProcess` and kills the
pytest runner outright, so the suite "dies at ~98%" with no summary. Do not read a truncated
run as a pass.

**Watch for line-ending churn.** Running the frontend suite rewrites some snapshot files with
CRLF. The content is identical; `git checkout --` them rather than committing the noise, and
never commit a regenerated pinned flag-off snapshot.

**Note `vitest.setup.ts` has no auto-cleanup.** A test file that re-renders needs a
`// @vitest-environment jsdom` pragma and an explicit `afterEach(cleanup)`, or you get
"multiple elements found". jsdom applies no stylesheet, so assert styles with `twStyle(el)` /
`toHaveTwStyle` from `@/test-utils/twStyle`.
