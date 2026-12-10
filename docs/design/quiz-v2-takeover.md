> **SUPERSEDED (2026-12-07). Do not work from this file.**
> The one instruction document for quiz v2 is `design-handoff/BUILD.md`.
> This file is kept for history only; parts of it are known to be wrong
> (notably the component inventory, which lists built components as missing).

# Taking over Quiz v2 — `feat/quiz-v2` (PR #985)

Hi Andres — handing you the Quiz v2 build.

> ## Start here
>
> **Read the handoff document — sections 1–12 and Appendices A, B, C — in full, end to end,
> before writing any production code. Then write `READ-LOG.md` and send it to me for review.**
>
> Send me the read log and keep going — you don't need to wait on me. But do the reading first
> and do it properly: the last pass skipped it, and stated requirements were missed as a direct
> result — a footer specified to reflow into two rows that never did, and a column width wrong
> by 16px in a way no desktop could reveal. Both were written plainly in one short table that
> nobody read.

Read this brief start to finish too. Several constraints are non-obvious, and two in particular
will cost you real time: the job splits into **porting the look** and **adapting the plumbing**,
which want opposite instincts (§0) — and the prototype must be opened at a specific viewport or
every measurement you take is silently wrong (§1).

**The short version of what's expected:**

- **Port the look one-to-one from the playable simulator** in the repo — screenshots, assets,
  components, states, animations (§0, §1, §2). Where the existing UI differs from the
  simulation, the simulation wins and the code changes.
- **Make it work on all eleven desktop sizes**, not just the 1440×900 it was drawn at (§7).
  Components keep their exact size; only the space around them adapts.
- **Don't rewrite the plumbing** — grading, evidence, XP, the state machine and the wire are
  ~70% sound and should be adapted, not replaced (§5b).
- **Run Sonnet subagents** for anything that divides cleanly (§7c).
- **Run the full test suites every time** — all three lanes (§8).
- **Report back with paired screenshots**, yours beside the reference, not prose (§8).
- **Keep going.** Report each slice, then start the next one — don't wait for approval.

**Before any of that: read the handoff document in full and write the read log (§1b).** Send it
to Jack and carry straight on — he'll read it alongside your first slice. The reading itself is
not optional: this brief summarises, the handoff specifies, and it contains stated requirements
that were missed last time precisely because nobody read it end to end.

---

## 0. What you're taking over, and how to approach it

- **Branch** `feat/quiz-v2`, PR #985 (draft), based on PR #866 (`feat/learning-loop-reland`).
- Everything is pushed to `origin/feat/quiz-v2` as of 2026-12-06.
- **This brief is the single source of truth** for what is built, what deliberately differs
  from the design, and what is left. It is committed at `docs/design/quiz-v2-takeover.md`, so
  the copy in the repo and the copy you were sent are the same file. If you find another quiz
  v2 status doc anywhere, it is stale — tell Jack.
- **Do not edit the `Sapling-pr866` worktree.**

### Port the look. Adapt the plumbing.

These are two different jobs on the same branch, and conflating them is how this goes wrong in
either direction. Be clear which one you are doing at any moment.

#### The visual layer is a PORT — one-to-one, from the simulation

Everything a student sees comes across from `docs/design/quiz-v2-reference/` **exactly**:
structure, markup, sizes, colours, shapes, shadows, borders, radii, fonts, icons, illustrations,
copy, button placement, every state, and every animation. Take the values from
`Quiz Simulation.dc.html` and the other `.dc.html` sources, and the artwork from `assets/`.
Copy SVG paths verbatim. **Do not eyeball any of it, and do not treat what the branch already
renders as correct just because it exists.**

The existing UI was built against an earlier design export. Where it differs from the
simulation, **the simulation wins and the code changes** — including where that means replacing
a component wholesale. The only exceptions are the deviations in §4, which the owner approved
explicitly and in writing.

This is the heart of the job. Assume the current screens are *approximately* right and
*precisely* wrong, and prove each one against the source by measurement (§8).

#### The plumbing is an ADAPTATION — don't rewrite what works

Underneath the pixels there are ~34,000 lines that an audit on 2026-12-06 found largely sound:
**~70% directly usable as-is** (§5b). 19,892 backend tests pass with **zero quiz_v2 failures**;
553 quizV2 frontend tests pass. All 26 question types exist on both sides, 23 endpoints are
mounted, 6 migrations have landed, and there is not one `TODO` or `NotImplementedError` in the
feature.

So keep the data flow, the grading, the evidence and XP wiring, the state machine, the type
models and the wire format. §5b names the specific trap here: the handoff's §7.4 sketch of the
graded-answer payload **disagrees with the implemented wire, and the implementation is the one
to keep.** Renaming it to match an illustrative sketch would break the spec's contract for
nothing.

#### So, per screen

1. **Open the frame in the simulator** at 1708×924 (§1) and drive it to the state you need.
2. **Find what currently renders it** — §5 maps frames to components. Most frames have one; slice 8's 19 Builder/Setup frames and slice 9's practice
   library mostly don't.
3. **Measure both**, don't compare by eye (`frontend/e2e/design/sizes.mjs`, plus the
   computed-style diff in §8).
4. **Port the presentation across until the numbers match**, at **every** supported viewport
   (§7) — not only 1440×900.
5. **Leave the plumbing alone** unless §5b/§5c says otherwise.

**Before deleting anything, read §5d "What is redundant."** Some of what is here is genuinely
superseded leftovers; some only looks like it.

---

## 1. What you need, and what you already have

**The design source is already in the repo.** Slice 0 (`e9f74f8e5`) committed the whole
unpacked bundle to **`docs/design/quiz-v2-reference/`** — 509 files, verified:

| Contents | Count |
| --- | --- |
| `.dc.html` pages (`Quiz Simulation` is the session's single source of truth) | 9 |
| Scripts — `support.js`, `qtype-previews.js`, `sapling-graph.js`, `sapling-path.js` | 4 |
| `assets/icons/` — 12 tone folders × 29 names, plus 29 untinted | 377 |
| `assets/fonts/` | 6 |
| `assets/illustrations/` | 19 |
| `assets/logo/` | 4 |
| `reference/screenshots/` + `index.json` | 89 |

**So you do NOT need to unpack anything to port assets or read the design source.** `git pull`
and it's there. Earlier drafts of this brief told you to unpack the bundle — ignore that; it
would produce a second copy of files you already have.

**The handoff bundle itself is in the repo too**, at
`docs/design/quiz-v2-reference/sapling-quiz-handoff.html` — sections 1–12 and Appendices A, B
and C (the interaction rules, the motion catalogue, the grading rules, the frame list, the 28
fixture questions), plus the embedded design source it unpacks to. Open it straight from the
repo; **you need nothing from outside it.**

(The read-the-whole-thing requirement is §1b below. Do it before you write code.)

### Everything you need is in the repo

| Document | Status |
| --- | --- |
| **This brief** — `docs/design/quiz-v2-takeover.md` | **Current.** The single source of truth for state, decisions and what is left. |
| **`docs/design/quiz-v2-reference/sapling-quiz-handoff.html`** | **Current and authoritative on design.** Sections 1–12 + Appendices A–C. Beats this brief wherever they differ (except §4's approved deviations). Read it in full (§1b). |
| **`docs/design/quiz-v2.md` + `quiz-v2-handoff.md`** | **In the repo, live, and authoritative** on product, backend and learning — they beat the design handoff there. See the table below. |

### The repo's own quiz v2 docs, and which are live

`docs/design/` has several. Exactly three are current, and the order of authority (§3) depends
on knowing which:

| File | Status |
| --- | --- |
| `quiz-v2.md` | **LIVE and authoritative.** The owner-approved spec (2026-12-03). **Wins over the handoff** on product, backend and learning: XP, mastery, evidence, data model, models, dictation, flags, commits. |
| `quiz-v2-handoff.md` | **LIVE.** The hard rules that accompany the spec — read with it. |
| `quiz-v2-takeover.md` | **LIVE.** This brief. |
| `quiz-v2-reference/` | **LIVE.** The design source — simulator, assets, screenshots (§1). |
| `quiz-v2-implementation-plan.md` | **SUPERSEDED.** Pre-handoff order of work; points at two docs that no longer exist. Use §5's slice table instead. |
| `quiz-v2-kickoff.md` | **SUPERSEDED.** The original kickoff prompt; this brief replaces it. |
| `quiz-v2-rollout.md` | Flag rollout — still accurate, narrow scope. |

Anything else calling itself a quiz v2 status, inventory or gaps document is **stale — don't
act on it, tell Jack.** Several were written during earlier iterations against a design that has
since been replaced; two were deleted in slice 0 for exactly that reason.

You never need to unpack it: `quiz-v2-reference/` already holds all 508 files it contains. If
you ever want to verify that, run the unpack from the comment at the bundle's top (also §1.2)
into a scratch directory — it must print `508 files written`. Treat that as a cross-check, not
as the thing you work from.

### The simulator IS in the repo, and it is the thing you compare against

`docs/design/quiz-v2-reference/Quiz Simulation.dc.html` is not a static mockup — it is the
**playable prototype**, and it is the single source of truth for the session. It ships with
`support.js` (69 KB of runtime), `qtype-previews.js`, `sapling-graph.js` and `sapling-path.js`,
and every path inside it is relative. Verified 2026-12-06: every dependency it references
resolves inside the committed folder.

Serve the folder and play it:

```bash
cd docs/design/quiz-v2-reference
python -m http.server 8080
# then open http://localhost:8080/Quiz%20Simulation.dc.html
```

Open it **at 1708×924** (see below). Its reviewer panel has outcome buttons that force a
verdict — that is how you reach the states the bundled screenshots don't cover (attempt-1
wrong, attempt-2 revealed, partial credit, the retry round).

**All the motion lives here.** §5.6's keyframe catalogue and §5.7's per-animation table describe
what this file does; the file itself is the authority when the prose is ambiguous. Every
duration, delay, easing and interval you port should be read off it and checked back against it
— side by side, not from memory.

### The one gotcha that will waste your week if you miss it

The prototype renders at `transform: scale(0.88)` to fit its own reviewer panel. You must open
it at **1708×924** so its transform resolves to identity (`matrix(1, 0, 0, 1, -720, -450)`).
At any other viewport every measurement you take is silently wrong. This invalidated an entire
earlier round of comparison work.

Never build the reviewer simulator panel, the black coach-mark pills, the stand-in green
sidebar, or the reviewer notes above each page's frames. Those are scaffolding, not design.

---

## 1b. First: read the handoff in full, and prove it, before any production code

**Do this before you write production code.** You don't have to wait for Jack's reply — send
the read log and carry on — but the reading comes first, properly, not in parallel with
building.

### Read it

Read the handoff document **sections 1 through 12 and Appendices A, B and C, start to end, in
full.** Not skimmed. Not looked up section by section as you reach each screen. Not searched for
the bits that seem relevant. The file is large because the design source is embedded after the
prose; the prose itself is a normal read, and it is the specification for everything you are
about to build.

Then read every unpacked design page in full, **including the scripts** — all of
`Quiz Simulation.dc.html` and its `support.js`. The simulation is the session's source of truth,
and its behaviour lives in that script.

**This brief is a summary. The handoff is the specification.** Everything here is a pointer into
it, deliberately — duplicating its rules would create a second copy that drifts. Where this
brief and the handoff disagree, **the handoff wins** (except the §4 deviations, which the owner
approved in writing).

### Prove it — a read log

Write it to `docs/design/quiz-v2-read-log.md` and commit it. It is a durable artefact, not a
scratch file: the next person to touch this needs it as much as you do, and the reason it is
being asked for is that the last pass produced nothing like it.

For **every section and subsection** (1.1 … 12.1, plus A, B, C), write 2–5 bullets of the
concrete facts it states — numbers, timings, colours, copy, rules — **each tagged with its
section number.** Include the full frame list from Appendix A and the 26 question types from
§7.2. Note anything unclear or contradictory as you go; those become questions for Jack rather
than guesses.

Then **send Jack the read log and keep going.** He reads it alongside your first slice. Writing
it is what makes the reading stick — skipping this step is how the facts below got missed.

### Why this is a gate and not a nicety

The previous pass never produced a read log, and specific, stated requirements were missed as a
direct result. Two found on 2026-12-06, both by finally reading the section rather than looking
at a screen:

- **§3.4**: between 768 and 1079px the footer **becomes two rows** — Hint/Guide/Skip/Check on
  one, the wager centred above — rather than the buttons shrinking. That is the design's own
  answer to "the controls don't fit." Not implemented, and nothing in this brief would have
  pointed you at it.
- **§3.4**: the focus column is `100vw − 80px`. The code said 64, with a plausible-sounding
  justification written into the comment. At ≥1440 the column caps at 1000px so the difference
  never renders — **no amount of looking at a desktop would have caught it.** Fixed in
  `ac12454e8`.

Both were stated plainly in one short table. Neither was guessable. Assume there are more, and
that the read log is how you find them rather than discovering them a slice at a time.

The document is dense with values you will not guess and will not find here: exact reflow
behaviour per width band, the pixel tolerance a visual diff must meet (**§3.5: layout boxes
within 2px, colours exact**), recommended seconds per question type, the long-content cases every
component must survive, the full keyframe catalogue with source line numbers. **Treat every one
as a requirement to verify the build against**, not as background.

### Then keep using it

The read log is your verification checklist for the rest of the work. Before each slice report,
re-read the sections that slice touches and tick them off against what you built. "I read it
once in week one" is not the same as verified.

---

## 2. Asset porting

Port **from the design source, not from the screenshots and not from memory.** Take each
element's structure, text and style values from the `.dc.html` and reproduce them exactly.
**Copy SVG paths verbatim** — question-type icons, stat icons, stopwatch, star, figures.

The design source is `docs/design/quiz-v2-reference/` in the repo (§1). Everything below reads
from there; nothing needs unpacking.

### Icons

§4.4 is explicit: the tone folders are the *same* 24×24 path recoloured, so do **not** ship
377 files. One `QuizIcon`/`QuizArt` component inlines the path with `fill="currentColor"` and
the tone becomes a `text-*` token on the element.

The component and `components/quizV2/artPaths.ts` already exist, but `ART` holds only **2 of
the 29** names (`bulb`, `file`) and was hand-copied. Since the geometry is tone-invariant and
the SVGs are now committed, **generate the other 27 rather than pasting path data in by hand** —
read `docs/design/quiz-v2-reference/assets/icons/<any-one-tone>/*.svg` once and emit `ART`.
See §5d.

Watch for this failure mode: `components/Icon.tsx` returns `null` silently for a name it
doesn't have, so a wrong name renders as blank space rather than an error. Two live instances
of exactly that were found and fixed on 2026-12-05 (`QuizV2Summary`'s `clock`, `panels`'
`info`). Grep for icon names that aren't in the registry before you trust a screen.

### `typeIcons.ts` is fine — verified, don't touch it

Earlier notes on this branch warned that `typeIcons.ts` was extracted
from a now-retired file and must be re-verified. **It was verified on 2026-12-06: all 26 path
strings are byte-identical to the current `docs/design/quiz-v2-reference/Quiz Setup.dc.html`'s
inline `QT` map.** The file is accurate and current, despite its own docstring hedging.
KEEP as-is.

(It is *not* sourced from `qtype-previews.js` — that file carries preview and animation data,
no icon geometry.)

### Fonts

Go through the repo's existing font setup. ⚠️ **Never commit a Gummi font file** — it is
licensed for saplinglearn.com only, lives in the R2 bucket, and must be referenced as
`var(--font-gummi)`, never a bare `'Gummi'`. See `docs/licensed-fonts.md`.

### Everything else

- **Concept nodes** use the repo's existing `ConceptNode`/`blobShape`, not a new drawing.
- **Illustrations and logos** — port from `docs/design/quiz-v2-reference/assets/`; don't redraw.
- **Colour, size, spacing, radius, border, shadow, font size and weight** all come from the
  design values. Map each to an existing repo token where the value is identical; otherwise
  add a named token (in `tokens.css` + its `--color-*`/`--radius-*` alias in `theme.css`) and
  list it in your slice report. **No hardcoded colours or pixel values in components.** The
  only sanctioned colour deviation is the four AA text-contrast swaps in §4.1.
- **Motion** — copy every `@keyframes` from §5.6 **verbatim** into the one quiz motion
  stylesheet (`components/quizV2/quizV2.module.css`). Put every duration, delay, easing and
  interval from §5.1–5.4 into **named constants**, each commented with its handoff section and
  source `file:line` (§5.7 lists them). Respect `prefers-reduced-motion` as §5 says — there's
  an app-wide reset in `globals.css`, so the module doesn't need its own media query.
- **The raised 3D style** (border, solid bottom shadow, press translate) goes exactly where the
  design uses it. **Inputs stay flat** (§4.3).

---

## 3. Order of authority

> **Reversed by the owner on 2026-12-09.** The house design system (the app shell, the
> components in `frontend/src/components/ui/`, the app's tokens) is the authority for how the
> quiz looks, not the handoff. Item 1 below no longer holds, and the pinned sizes in §4 no
> longer apply.

1. Screens, layout, copy, motion, question-type UI → **the handoff wins**.
2. Product/backend/learning — XP, mastery, evidence, data model, models, dictation, flags,
   commits, no AI attribution → **`docs/design/quiz-v2.md`** (owner-approved 2026-12-03) and
   the hard rules in **`docs/design/quiz-v2-handoff.md`** win.
3. Inside the handoff: **design source files** beat the written sections, which beat the
   screenshots.
4. The "Screen sizes" section of this brief (§7) beats handoff §3.4.

**If something is still unclear after reading the handoff, the design source and the spec —
ask Jack. Do not guess.**

---

## 4. Deviations already approved — do not revert these

One deliberate, owner-approved departure from the handoff, made 2026-12-06. §4 of
The full table is below. The reasoning:

Every number in the design was measured off the prototype at 1:1 in its 1708×924 frame. The
question column is a fixed 1000px, so 1708 is the only width where those absolute px are the
*proportion* that was drawn. On a real laptop that column is 69–78% of the screen and the same
keys read as oversized, with nowhere left for the question. §3.1 forbids `transform: scale` and
§3.4 says "≥1440 — as designed, extra width becomes margin" — so the handoff mandates exactly
the thing that fails.

Resolution: the quiz is sized against the app it lives in, matched to `styles/components.css`
(`.btn--lg` 39px, `.btn` 36, `.btn--sm` 28). Footer keys 56→40, option rows 60→48, chips 36→28,
stem 28→22, header 76→60, footer 100→76.

Several of these are the handoff's *own* smaller variants, not inventions — it draws a 40px key
beside the 56px one, and an option row at three densities (60/54/48) keeping radius 14 at all
three.

**On other screen heights the two bands follow §7's height bands** (decided by Claude Code
2026-12-06, pending owner review). A band is a 40px key with space above and below it; the key
never changes and the space is vertical space, so it scales 0.75× / 1× / 1.2× like any other:
header 60 and footer 76 at 800–999 tall, 56 and 68 below 800, 64 and 84 from 1000 up. This
replaces the build's own `max-height: 880px` / `760px` steps (56/72, 52/68), which no document
asked for and which put 1536×864 in a shorter band than the design's own height.

**Anything else that differs from the design is a bug.** The two deltas this section used to
list are fixed (2026-12-06): the concept chip is 15px/700 on an 11px left inset with a 12px dot,
and every other chip is 14px/600 with 14px either side, as `Quiz Simulation.dc.html`:218-225
draws them. The chip's 28px height is the only thing about it that is not the simulation's.

**The question is asked in the UI sans, 700** (decided by Claude Code 2026-12-06, pending owner
review). The handoff's prose (§4.2) says prompts and screen titles are Aleo 600, and the build
followed it. The simulation does not: its screen titles are Aleo, and every question prompt is
SUSE 700 at line-height 1.3 and -0.01em (`Quiz Simulation.dc.html`:237). The visual layer is a
port of the simulation, so the prompt is the simulation's, at the approved 22px. If the owner
wants the handoff's serif instead, it is one class on one element (`quiz-v2-prompt`).

**The marked answer shows more than the simulation has to show** (decided by Claude Code
2026-12-06, pending owner review). The verdict is ported as drawn: a banner in a row of its own
above the footer with the label, the XP and the explanation (handoff §6.1, simulation :613-627),
one footer key that is Try again or Continue (:664), "Why?" / "Hide why" beside it, the citation
and "Review in study guide" on the left (:638-645), the wager faded out (:1501). The simulation
only ever has an explanation to show. The implemented wire also returns per-part marks, each
concept's mastery before and after, why mastery did not move (spec §8.2), a named misconception
(§5.5), a self-assessment for an ungraded answer (§5.4), why the quiz chose the question (§16.5),
and Report a problem (§7). None of that is dropped, and none of it is drawn in the simulation, so
it is placed by one rule: what a student must not have to go looking for stays on the banner (why
mastery did not move, the misconception, the self-assessment), and everything else is what "Why?"
opens (the part marks, the mastery lines, why this question, Report). The old separate "Why this
question?" popover is gone: two things called "why" on one footer was one too many.

**The Hint key is dim on a first miss, and still works there** (as drawn; flagged for the owner).
The simulation draws the key at 0.45 whenever the phase is not "answer" (`hintOp`, :1522), which
includes the Try-again state, while the handoff (§6.2) and the simulation's own handler (:1163)
say pressing it there starts attempt 2 with a hint, and the banner's own sentence says "use a hint
if you need one". The port copies the drawing and the behaviour. If the dimming is an oversight in
the simulation, it is a one-word change (`dim` on `HintButton`).

**The keys are the simulation's, with one exception** (decided by Claude Code 2026-12-06,
pending owner review). Its handler (`Quiz Simulation.dc.html`:995-1001) is ported as written:
`?` opens and shuts the key card (the build had it open "How to answer", which has its own round
button and no key), G opens and shuts the study guide, Escape closes the guide, the key card and
the how-to from wherever focus is, and 1 / 2 / 3 set the wager and change it until Check or a
hint. The option list no longer takes the number keys: the build had them choose an option as
well, so pressing 2 with focus in the options chose B and wagered "fairly" in one keystroke. The
exception is Enter. The simulation takes Enter from every button on the page (:997), so a
keyboard student with a complete answer cannot press Hint, Skip, "?" or Leave: Enter checks
instead. In the port, Enter on a key is that key's press; Enter on an answer choice, or with
focus on no key at all, is Check (and Continue or Try again once marked). The build's own rule
that Enter checks from inside a text box, with Shift+Enter for a new line, is unchanged; whether
`dialogue`'s reply box should send on Enter instead (the simulation's `draftKey`, :1340) is
slice 4's to settle with the type.

### What the six sizes carry

The six approved sizes are heights. A height does not change alone: the type, corners and insets
that were drawn for a 56px key are wrong on a 40px one. Every one of these follows from an
approved size, is written out as a value in `frontend/e2e/quiz-v2-design.spec.ts` (`APPROVED`),
and is checked there on every run, so none of it is taken on trust and nothing else can hide
behind it (decided by Claude Code 2026-12-06, pending owner review).

| Approved | What it carries | Why |
| --- | --- | --- |
| Footer keys 56→40 | 14px/700 type, 12px corners, 16px a side on Hint, Study guide, Skip, Why?, the citation key | At 40 the key is the simulation's own 40px key (`Quiz Simulation.dc.html`:607), drawn exactly so |
| Footer keys 56→40 | Check and Continue: 14px type, 12px corners, 28px a side | The same key; the wider inset keeps its proportion of the 56px one (40/56) |
| Footer keys 56→40 | The leave dialog's two keys: 40 high (52 drawn), 14px, 12px corners, 16px a side | The owner's reason for 40 was that a quiz control is the size of the app's own; a 52px key over a 40px footer is what that removed |
| Option rows 60→48 | 9px/14px inside, 12px between the dial and the text. (The dial is 20px for the drawn 22; it is not one of the measured parts.) | The simulation's own compact row (:321, drawn at 60, 54 and 48) |
| Header 76→60 | The leave button is 32px (40 drawn) | 0.8 of the drawn size, as the band is |
| Chips 36→28 | The chip row is 44px: its chips and the same 8 above and below | The row is its chips plus fixed space |
| Footer 100→76 | The wager track is 40 high with 4px inside; its three choices are 32 high, 13px, 14px a side | 0.8 of the drawn track, as the band is |
| Stem 28→22 | Line height 28.6 and tracking -0.22px (the same 1.3 and -0.01em); the "?" sits 2px higher | The same ratios at the approved size; the button stays centred on the first line |

### Colour is the app's tokens

The simulation is drawn in literal hex. The app draws in tokens and the repo forbids new hex in a
component (`frontend/CLAUDE.md`; the hardcode ratchet). Where the app has a token for the
design's colour, the port uses it, and the two can differ by a few steps: the warm neutrals,
`--border` at 0.10 for the simulation's 0.12 and 0.14, `--text-muted` and `--accent` as adjusted
for AA contrast. The design diff accepts a colour within 6 steps a channel and 0.04 of alpha as
"the app's token for it", and still lists every one with both values. Where the app had NO token
within that distance, one was added in `src/styles/tokens.css` with the simulation's value and a
quiz name (`--quiz-progress`, `--quiz-right`/`-wrong`/`-part` and their raises,
`--quiz-shadow-pop`), not approximated with the nearest existing one. The primary key is the
brand forest (`#445D22`), which is the simulation's fill for Check, Continue and Keep going; it
had been `--accent`, a different green with a different job.

### The leave dialog is the app's dialog

It is the shared `components/Dialog` (focus trap, Escape, scrim, scroll lock, the app's modal
layer), at the simulation's 460px and 28/30/26 inside, with the simulation's title, sentence and
key order. Its card is the app's card: 16px corners (18 drawn), a hairline border (none drawn)
and `--shadow-lg` (one darker shadow drawn). Recorded, not ported: a second dialog look in an app
with one is a worse trade than 2px of corner (decided by Claude Code 2026-12-06, pending owner
review).

### What the simulation has that the app does not, and the reverse

- The simulation's first question is a warm-up with a "stake" note; the fixture's is not, so
  those two parts are not compared in the states they appear in.
- The app's stopwatch carries a pace word ("ahead", "on track", "over") the simulation does not
  draw. It is in the open questions for Jack; it sits in a fixed 48px so it moves nothing.
- The simulation nests the pause and hide buttons inside its `role="timer"`. The app keeps them
  beside it: a timer that contains buttons reads its buttons out as the time. Same 8px, same
  place.

---

## 5. Slices — what's left

| # | Slice | Status |
| --- | --- | --- |
| 0 | Docs swap | ✅ done (`e9f74f8e5`) |
| 1 | Session shell, focus mode, routes, deterministic types, per-answer grading | 🟡 built; five types' e2e tests still `fixme` |
| 2 | Generation: attempt-first + job + SSE events | 🟡 built, unit-tested (see §5g) |
| 3 | Hints, skip, wager, two attempts, XP display | 🟡 built, unit-tested |
| 4 | AI-graded types (short, explain, scenario, flaw fix, dialogue, sketch) | 🟡 states ported; no real-model grading walk |
| 5 | Visual types and figures (label, data, sketch, manip, predict, position, connect) | 🟡 states ported |
| 6 | Retry round + Quick Reviews | 🟡 built, unit-tested |
| 7 | Summary + Study Hub progress update | 🟡 built, unit-tested |
| 8 | Builder, Setup, type picker — 19 missing frames, the largest surface | 🟡 frames ported; several need data nothing serves |
| 9 | Practice from your files | 🟡 frames ported |

🟡 means the code is written and passes the unit lanes (pytest, vitest in jsdom). **None of
slices 2–9 has been driven in a browser or by a real model.** §5g says exactly what was built,
what was decided along the way, and what is still open.

**Don't read the slice numbering as "nothing exists."** A measured inventory on 2026-12-06
found: all 26 question types implemented on both sides (the frontend registry pins
`TYPE_COUNT = 26`; the backend has an import-time assertion that the sets match), 23 endpoints
mounted in `routes/quiz_v2.py`, 6 migrations landed, ~15,300 lines of backend service and
~19,000 of frontend components — and **zero `TODO`/`FIXME`/`NotImplementedError` across
~34,000 lines.** Slices 2–9 are mostly wiring, flow, design fidelity and verification over code
that already exists.

### Slice 1's remaining items

**Blocked on Jack, not you:**

- **Source-locator chip** — needs embeddings. `GEMINI_API_KEY` is invalid, so grounding returns
  `source: null` and every item shows "General practice". Anthropic has no embeddings API, so
  this cannot move to the Anthropic key; it needs a valid Gemini key, or a different provider
  plus a full re-embed of `course_chunks`.
- **XP display** — `mastery_xp_on()` resolves the flag *globally* (`flag_on(FLAG, None)`, spec
  §9.4). `/api/flags` reports `on` because a per-user target is set, but the global is off, so
  XP is dark. Config, not code.

**Yours** (state on 2026-12-06):

- ✅ The §11 visual-diff baseline: `e2e/design/capture-prototype.mjs` captures 209 states of the
  prototype (screenshots and measured styles), and `e2e/quiz-v2-design.spec.ts` diffs the
  session's ten states against them. Zero differences that are not in §4; the XP parts of a
  marked answer were not measured (they needed the `items.py` XP fix running, and the full lane
  was stopped before it was).
- ✅ Motion constants + Playwright assertions: `lib/quizV2/motion.ts`, pinned to the stylesheet
  by `motion.test.ts` and read off the page by `e2e/quiz-v2-motion.spec.ts`.
- 🟡 26 types end to end: `e2e/quiz-v2-types.spec.ts`. 21 pass; **five cannot be planned at
  all** (§6, "Walked on 2026-12-06") and are `fixme`.
- ✅ The static no-LLM seed pack: `services/account_seed/packs/biology_quiz_v2.py`.
- ✅ axe + keyboard + reduced motion: `e2e/quiz-v2-a11y.spec.ts` (nine states under axe; one
  question walked with no mouse) and the reduced-motion test in the motion spec.
- ✅ The 11-viewport test: `e2e/quiz-v2-viewports.spec.ts` (the session in seven states, with a
  multiple-choice question). The other types' controls are not swept at the eleven sizes yet.
- ✅ `?` "How to answer" popover; the §6.2 feedback footer row.

Not done, and why:

- The §3.4 two-row footer below 1280 wide: no supported size is below 1280 (§7), so there is
  nothing to render it at. Left until a narrower size is supported.
- `rollups.is_due` → `learner_next.is_due`: §5d says `readiness_for` has no production callers;
  deleting it wants Jack's yes first.
- The design diff covers the SESSION with a multiple-choice question. The other types' own
  controls are compared in their slices (4, 5), against the captures that already exist for
  them.

### Do this first

**The band-scaled spacing tokens don't exist.** `--page-pad-x`, `--page-pad-y`,
`--section-gap`, `--column-gap`, `--grid-gap`, `--stack-gap` are specified in the brief and are
not in `tokens.css` — layout spacing is currently literal Tailwind utilities, so the
width/height bands are unimplemented. Every later slice is supposed to be *written in* those
tokens, and retrofitting gets worse with each one you add.

---

## 5b. Is the existing code compatible with the handoff? (audited 2026-12-06)

Short answer: **yes, mostly.** This is not a codebase built against a retired design. It was
built faithfully against `docs/design/quiz-v2.md` — the owner-approved backend spec that
handoff §10 *explicitly subordinates itself to* on data model and API ("the owner-approved quiz
v2 spec … wins over this section").

| | Share | What |
| --- | --- | --- |
| **Directly usable as-is** | ~70% | the 26 type modules, grading and partial credit, mastery/XP through `apply_graph_update` + `mastery_xp_service`, the two-attempt machine, session/item CRUD, stopwatch, retry round, source-sets, catalog/config |
| **Targeted modification** | ~20% | the three missing capabilities below |
| **Structural rewrite** | ~10% | the generation pipeline (§5c) |

### Do NOT "fix" the wire shape to match §7.4

The handoff sketches `GradedAnswer` as flat
`{verdict, attempt, final, xpDelta, xpTotal, explanation, why, reveal, misconception}`. The code
returns `{outcome, credit, feedback{…}, mastery, xp{delta,total,enabled}, can_try_again}`.

**Frontend and backend agree with each other** — both follow the spec. Every semantic the
handoff asks for is present under different keys, plus `credit` and `mastery` which the
handoff's sketch lacks. The order of authority puts the spec above the handoff on API shape, and
the handoff's field names are illustrative. **Keep the current shape.** Renaming would be a
large diff for no behavioural gain and would break the spec's contract.

(The code's `outcome` enum adds `ungraded` and `skipped`, which the handoff's `verdict` enum
lacks entirely — the code being *more* complete, not less.)

### Three real gaps — capabilities, not naming

| Gap | Handoff requires | Repo today |
| --- | --- | --- |
| **No `version` column** | §10.2 "all responses include `version` for the 409 stale-tab check"; §9.2 "server rejects stale writes (409 with a version number)" | Zero optimistic-concurrency field anywhere in `services/quiz_v2/`. The only 409 is duplicate-answer idempotency via `client_request_id` — a different mechanism that does **not** detect two-tab conflict. Spec §21's two-tab test cannot pass as built. |
| **No draft autosave** | §9.2's `PATCH /attempts/{id}/progress` | Only `POST /sessions/{id}/stopwatch` exists, and no draft-answer field exists on any of the three tables. **A refresh mid-question loses the student's in-progress written answer.** |
| **No hub-delta** | §8.6's Study Hub progress update | No endpoint, route or service function, and no snapshot columns. Slice 7. |

**All three are built as of 2026-12-06** (spec §15.18, §15.19): `version` with a 409
`QUIZ_V2_STALE`, `PATCH /sessions/{id}/progress` with an encrypted `draft_json`, and
`GET /sessions/{id}/hub-delta` with a snapshot and a seen stamp. The table above is the state
they were found in.

Smaller, workable as-is: `quiz_v2_sessions` has no `mode` column (`status` doubles, with
`'retry'` as a status value); scope/settings live inside encrypted `plan_json` rather than the
plaintext resume columns §10.7 describes.

### §1.4 reversals / §10.8 retirements

All 26 types first-class and two attempts (was one) are **confirmed done**. Exam Twin is **not**
retired — `learning/quiz_session_mode.py` still defines it and `services/quiz/` still references
it — but that is the flag-off path, which §10.9's rollout keeps alive until cutover, and §10.8
says "ask before deleting". Owner has already decided: build no Exam Twin screens, delete no
Exam Twin code in this PR.

## 5g. State after the build of 2026-12-06 (written by Claude Code)

Slices 2–9 and the three capability gaps were built in one pass on `feat/quiz-v2`. Read this
before trusting any 🟡 above.

### How far it was verified

- Unit lanes only. Backend: ruff, the lint ratchet, the import contracts, the type ratchet
  (one known error, `services/study_guides/verify.py:127`, not from this branch) and pytest.
  Frontend: tsc, eslint, vitest (jsdom), max-lines, hardcode, complexity.
- **No screen was driven in a browser.** The ported screens were built from the prototype's
  source and its measured captures (`frontend/e2e/design/out/prototype/`), not compared
  against a running app.
- **Every model call was run against the real model on 2026-12-07**, one at a time, from
  scripts with nothing stored: the writer (all 26 types), the two item gates, the written
  grader, the dialogue classmate, the hints' leak check, the diagram drawing and its blind
  solve, the rerank, the material profiler and the paper reader. What that found is the next
  section and spec §15.20–§15.23.
- **The session build was run whole against the real model, twice, with the store faked and
  hand-written passages in place of retrieval:** 12 of 12 questions served both times, the
  first after 13 to 14 seconds and the last after 37, one or two dropped by the checks and
  rewritten. Of the 12, 4 were verified (two `mc`, two `tf`) and 8 were practice.
- **One real session has been through the database, by API and not by browser** (2026-12-07,
  a local slot, real model, the seeded student): built 5 of 5, read back, a first attempt
  answered wrong, the page reloaded, the second attempt answered right. Mastery and XP moved
  and were stored. What that found is under "The merge of main" below.
- **Nothing has been retrieved for real.** The embeddings key (Gemini) is refused with
  "prepayment credits are depleted", so retrieval returns nothing and no session has been
  written from a student's real files. **No screen has been driven in a browser.**
- No Playwright spec was added or run in this pass (owner instruction: no whole-suite e2e runs
  or new e2e tooling unasked). Two testids moved (`quiz-v2-sequence-N` to the row's inner div;
  `quiz-v2-bucket-N` to the bucket's name button, with a new `quiz-v2-bucket-zone-N`), so
  `e2e/support/quizV2Answers.ts` needs a run before it is trusted.
- **`main` was merged in on 2026-12-07** (it holds the learning system, #866). The PR is
  mergeable and CI runs on it again. See "The merge of main" below.

### What was built, by slice

| Slice | Built |
| --- | --- |
| 2 | `POST /sessions` answers `{session_id, wanted}` at once; the build runs detached; `GET /sessions/{id}/events` (SSE) and `/items`; the client goes to `/quiz/session/[id]`, shows Session start from the plan, and "Building your quiz" when Start is pressed early or the student catches up with the writer. |
| 3 | Try again after a wrong OR partly right first attempt; that attempt's response carries the verdict only; XP announced once per question; a skipped question returns at the end; "Skip anytime" setting (Settings → Quiz); header XP counts to its new total. |
| 4, 5 | All 26 types to their frames' states: locked while checked, nothing revealed on a retryable first attempt, the right answer in place on the final one. Written answers stop at 2,000 characters. |
| 6 | Retry spares written per miss (spec §15.17); the retry intro lists what was missed and why; Quick Reviews' "Due now" band; a review's done screen. |
| 7 | The summary to its frame, drawn from the server's rows; net XP summed over both rounds; hub-delta endpoint and the hub's progress update; the resume card to its frame. |
| 8 | Setup's six frames, the type picker dialog with previews, the Builder's frames. |
| 9 | Practice from your files: upload, reading, blueprint, settings, library. |
| gaps | `version`/409 and the "open in another tab" notice; draft autosave and restore; hub-delta. |

### Bugs found and fixed on the way

- A first attempt that could be retried was sent the answer key, the explanation and the
  per-part marks (invariant 6).
- A skipped question was never asked again.
- Nothing wrote retry spares, so the retry round was always empty.
- A quiz finished without a reload drew a summary with every question unanswered: a sitting's
  answers were never put on the items the summary reads.
- A session's `xp_delta` was stamped 0; every item was stored as `medium` difficulty.
- Per-row final marks for sequence, sort, highlight and steps looked up grading parts by index;
  the grader names them otherwise, so they never appeared.
- Quiz v2 sessions were not counted in the Study hub's daily minutes.
- Run it again and Try again opened a new session at a new URL while the screen kept the old
  session's state.

### Found by running the real model (2026-12-07), all fixed

None of these could show in the unit lanes or in function mode, where the model is scripted.

- The first batch of every session was dropped: the writer numbered its answers its own way.
- A correct worked problem was dropped for saying "square root of".
- Every question not written from material scored 0 for relevance and was dropped: every
  recall question, and every question for a student with no uploads past two-thirds mastery.
- A written answer was never sent to the grader on six types.
- The dialogue's classmate never replied.
- The item gates dropped 15 of 25 sound questions: they were shown the instruction and not
  the question.
- **No question could ever be written from a student's files:** the step that judges which
  retrieved passages teach the concept was never wired (spec §15.22).
- The paper reader named true-or-false and ordering questions as other types, left out the
  marks, named concepts the graph could not match, and about one read in eight lost most
  of the paper.
- A hint was checked against field names no quiz key has.

### The merge of main (2026-12-07)

- **Ten quiz v2 migrations were renamed** to `20261206200000`–`20261206200900`. Main gathered
  the learning system's migrations into one later file (`20261206174653_learning_system.sql`),
  and ours sorted before it: a fresh database would have created `learning_evidence_commit`
  from our file and then replaced it with the older definition. The bodies did not change.
  Checked on a fresh local database: all 141 migrations applied in order and the commit
  function has the quiz surface.
  **A local database built from the branch before the merge has the old basenames in its
  ledger: reset it** (`scripts/local-db-reset.sh`). No shared environment had them applied.
- `store.update_session` refuses a column outside `SESSION_PATCH_COLS`, so main's schema-drift
  check can read what it writes.
- Main's hardcode ratchet now counts Tailwind arbitrary values (`rounded-[12px]`,
  `border-[1.5px]`). The quiz screens carry 199 of them in 48 files, taken from the handoff's
  measurements. They were recorded in `frontend/hardcode-baseline.json` as they stand; turning
  them into tokens is its own piece of work and none may be added.
- Main forbids fading a disabled control with opacity. Seven quiz controls were changed to
  `--ink-400` on `--bg-subtle`, as the shared button does. **Not looked at in a browser.**
- **Main's schema-drift check found seven reads of columns that do not exist**, all in code no
  unit test could catch because a mocked table accepts any name: the mastery XP total
  (`graph_nodes.is_subject_root`), three reads of `documents.title` (it is `file_name`), the
  source drawer's `course_chunks.document_id` (it is `doc_id`), and the admin report's quiz
  block, which named three columns the response and event tables do not have and so always
  came back empty. All fixed. With `mastery_xp` on, the first of these would have failed every
  read of a student's XP.
  The check now reports 0 problems against the migrated database.
- **The integration lane ran on this branch for the first time since the frontend was built**
  (CI did not run while the PR conflicted). Its cross-user matrix failed one case of 165:
  the build's event stream opened with 200 for a session that was not the caller's and said
  "not found" in its first frame. Nothing leaked; it is a 404 before the stream opens now.
- **The session view sent answers' explanations before they were earned** (found in the body
  of the first real session). The writer keeps each explanation in the question's payload and
  the view sent the payload whole; it also sent a wrong first attempt's stored marks on
  reload, and the history page gave the key for a question whose second attempt was open.
  Nothing drew them. `services/quiz_v2/reveal.py` is now the one rule for what an open
  question is sent as, applied where rows leave `wire`.

### Decided without the owner (spec §15.16–§15.23), all pending review

Try again after a partly right answer with the answer held back; "Skip anytime" as a
`user_settings` column; spares per miss, none for `label`; a 20 second wait at the retry intro;
"Weak point" means under 30% shown mastery; the hub update reads a snapshot taken at
completion; quiz v2 time counts in daily minutes; a stale write is refused with 409 and a
client that sends no version is not checked; one draft per session.

### Open: needs the owner, or needs data nothing serves

- **Only five types can move mastery.** An item is evidence only when both gates verify it,
  and the blind solve can be compared with the key of `mc`, `tf`, `predict`, a one-question
  `data` and `calc` (plus `label`, which has its own solve). The other twenty types are
  served as practice: no mastery, no XP. That is the rule as written, now measured: 5 of 25
  real questions verified, and 4 of 12 in a whole session. Widening it is a decision about
  what counts as verified. Related: the loading screen's last step reads "12 verified" for
  a session in which 4 are; it counts questions that passed the checks.
- **A student's first answer on a concept, right or wrong, adds most of a thousand XP.** Seen
  in the real session: the seeded student's "Variables and Types" had a stored mastery of
  0.96 and no graded answer, so it showed "Not started" and counted 0 XP (spec §9.4). One
  WRONG answer made it measured at 0.80: the response said mastery fell from 96% to 80% and
  XP rose by 798. Every existing student has stored mastery and no graded quiz v2 answers, so
  each will see this once per concept. The answer card's "before" (the stored belief) and the
  tile's (shown mastery, 0) are also two different numbers. Needs a decision on what an
  unmeasured concept with a prior is worth.
- **The 8 second limit on grading a written answer** (spec §5.4) against a measured median
  of 5.4 s and a slowest of 7.3 s for correct answers; one correct dialogue answer timed out.
- **The grader does not always give a question's own model answer full marks** (0.8 twice on
  a scenario; a flaw's model fix rejected once).
- **A material question's source chip has no document or page**: retrieval returns chunk ids
  only (spec §15.22).
- **Copy that was written here and is in no frame:** the stale dialog's second line ("Your
  answers are saved. Reload to carry on from where it is now."), "Finishing your quiz…"
  (screen-reader only), and several lines in Practice from your files ("Getting your
  practice…", "Down N points since your first try").
- **Setup / Builder data with no backend:** the exam plan, exam dates and countdowns,
  prerequisites, "Where you stand", plain-language `/builder/interpret`, map edges; frame 7.10
  (the diagnostic) is not built.
- **Practice controls with no backing:** closeness, coverage, number of sets, "Mixed", the
  fourth kind "Practice exam", the reading percentage.
- **Summary:** "What you learned" draws nothing until the server writes it; the `heading`
  ("BIO 201 · Meiosis") is not passed, so it falls back to the concept names.
- **Hub update, not built because the contract does not carry it:** week-goal days, readiness,
  tier legend counts, the new Up next card, decay since the last visit, the Quick Reviews bump.
- **Review done screen:** "when each comes back" and the "closer look" paragraph have no source.
- **Types:** dictation (the mic) does not exist anywhere; sketch has pen and clear only; predict
  has no staged reveal; a ranking Sequence shows its own preview only once the planner writes a
  `variant`, which it does not.
- **Colour:** the retry tag and the retry intro's eyebrow use `warn` tones; the frame's
  gold-brown (#8a5a1c) has no token.
- **Recent quizzes on the dashboard's concept card** read the old quiz's history, so a quiz v2
  session does not appear there.
- **Hints shown before a refresh are not restored** (the draft and the wager are).
- **Function mode** unlocks only `label` among the five material-gated types.
- **Check is available while the dialogue's classmate is typing**; the handoff holds it.

## 5c. Slice 2 is the one real architectural rewrite

§10.3 requires: create the attempt immediately (fast POST returning `attemptId`), generation
continues in the background, **each verified question streams individually** as `question_ready`,
and the session begins once the first slot is ready.

What `services/quiz_v2/sessions.py::_run` does today (~lines 370–482): `POST /sessions` *is* the
`EventSourceResponse`, held open for the whole generation, emitting four coarse `status` events
— read, concepts, write, check — then one final `ready`. Every item is written in one
`write_batch` (line 413), checked in one `checking.check_batch` (line 425), stored in one
`_store_items` (line 453). **There is no per-item `question_ready` anywhere in the codebase**,
and the student cannot start before the whole batch finishes checking.

Turning that into a per-slot streaming loop is a control-flow rewrite of the core generation
sequence, not a tweak. Budget for it accordingly. The underlying pieces — writer, gates, store —
are all reusable; it is the orchestration that changes.

## 5d. What is redundant — keep / adapt / delete (audited 2026-12-06)

Every item below was checked against the committed design source and repo-wide usage. Do not
delete anything not on this list without doing the same check.

| Item | Action | Why |
| --- | --- | --- |
| `components/quizV2/typeIcons.ts` | **KEEP** | All 26 glyph paths verified byte-identical to the current `Quiz Setup.dc.html` `QT` map. The "needs re-verification" warning in older notes is resolved. |
| `components/quizV2/setup/icons.ts` | **KEEP** | Already-collapsed duplication — it re-exports `TYPE_ICONS` from `typeIcons.ts` rather than holding a second copy. Correct as-is. |
| `types/index.ts` `FALLBACK` / `rendererFor`'s `?? FALLBACK` | **KEEP, document** | Currently **unreachable**: all 26 catalog keys have entries, pinned by `TYPE_COUNT = 26`. It is a real safety net for a backend key with no renderer, not scaffolding — but a reader should know it never fires today. |
| `components/quizV2/artPaths.ts` | **REGENERATE** | Hand-copied, and holds only **2 of the 29** icon names (`bulb`, `file`). The geometry is tone-invariant, so a one-time codegen reading `quiz-v2-reference/assets/icons/<one-tone>/*.svg` can emit all 29. Don't keep pasting raw path data in by hand. |
| `previews/definitions.ts` — `Preview` / `PREVIEWS` | **ADAPT** | **Real disagreement with the new design.** `qtype-previews.js` has **27** keys, not 26: `sequence` *and* a separate `rank` ("Drag to put the best choice first, then say why"), matching `catalog.py`'s `VARIANTS["sequence"] = ("sequence.time", "sequence.rank")`. `PREVIEW_BY_TYPE` is keyed by bare type with no `variant` field, so a `sequence.rank` item shows the plain-sequence caption — even though `types/TypeD.tsx:225-311` already renders the rank variant correctly. Add a variant dimension and the `rank` entry. |
| `previews/HowToAnswer.tsx` `Scene*` components | **KEEP, know the limit** | The captions are verbatim from the reference; the scenes are generic abstract redraws, **not** ports of `qtype-previews.js`'s literal looping animations. A deliberate simplification. Treat as a known fidelity gap, not a bug — raise it with Jack before investing in faithful previews. |
| `services/quiz_v2/rollups.py` — `readiness_for`, `by_scope`, `Readiness` | **DELETE** | **Dead in production.** Referenced only inside `rollups.py` and its own test. No route or service calls them, and the frontend's readiness UI (`useExamReadiness.ts`, `ReadinessBand.tsx`) is backed by a different, non-quiz-v2 path that imports nothing from `rollups`. |
| `services/quiz_v2/rollups.py::is_due` | **MIGRATE, then DELETE** | Owner decision Q7: `learning/learner_next.is_due` is canonical. Exactly **two** production callers: `reviews.py:114-115` (a thin re-export wrapper) and `wire.py:306`. `LearnerState` already carries `fsrs_due_at`, so no adapter type is needed — swap the call and pass `now` instead of `n_scheduled`/`exam_within_days`. Once done, `_retrievability`, `DEFAULT_WEIGHT` and `_weight` go too, and essentially the whole module disappears. |
| Stale invariant comments in `reviews.py` and `wire.py` | **UPDATE with the migration** | Both assert "due is decided once, here, in `rollups`". That becomes false the moment one of the two call sites moves. Move both together. |
| `components/Icon.tsx` vs the handoff icon set | **KEEP both, mind the collision** | Deliberately different systems (single-stroke body-text glyphs vs filled design artwork). But **10 names exist in both with different artwork**: `check`, `clock`, `home`, `lock`, `mic`, `plus`, `search`, `send`, `stop`, `target`. Easy to reach for the wrong one. Worth a lint or a comment. |
| `docs/design/quiz-v2-design-inventory.md`, `quiz-v2-ui-gaps.md` | **ALREADY DELETED** | Built on retired design files; removed in slice 0. Don't resurrect them. |
| Exam Twin (`learning/quiz_session_mode.py`, `services/quiz/*`) | **LEAVE ALONE** | Still referenced, but only on the flag-off path §10.9 keeps alive until cutover. Owner decided: build no Exam Twin screens, delete no Exam Twin code in this PR. |
| `components/quiz/`, `services/quiz/` (incl. the W7 port) | **LEAVE ALONE** | The flag-off path. Never edit it to add v2 behaviour. |

### This resolves open question Q11

Q11 asked whether deleting `rollups.is_due` would break `readiness_for` — the "exam ready"
claim, whose docstring says the "and none due" half is what stops it going green after a cram.

**It doesn't, because `readiness_for` has no production callers at all.** The exam-readiness UI
is served by a different code path that never imports `rollups`. So `readiness_for` can be
deleted outright rather than rewired, and Q11 needs no owner decision — just confirm with Jack
before you remove it.

### Nothing else is orphaned

Every other component and lib module under `components/quizV2/` and `lib/quizV2/` has a live,
non-test importer — `QuizV2Reviews`, `QuizV2Summary`, `QuizV2Root`, `QuizV2RetryIntro`,
`QuizV2ResumeRail`, `QuizV2States`, `builder/QuizV2Builder`, `practice/*`, `unmoved.ts`,
`refusals.ts`, `diagramTemplates.json`, `Chart.tsx`, `GeneratedDiagram.tsx`, `useDragDrop.ts`,
`builderModel.ts`. The three sources of question-type metadata — `catalog.py`,
`typeIcons.ts` + `setup/icons.ts`, and `Quiz Setup.dc.html`'s `QT`/`GROUPS` — **agree** on all
26 keys, names, groups and order. There is no sprawl to clean up here.

## 5e. Appendix A — every frame, its slice, and what renders it

All 54 frames from Appendix A, each mapped to the component that renders it today and what
must change. **This is the "find what already renders it" step of the port, pre-answered.**
"Changes" is against the code as of 2026-12-05, so re-check anything slice 1 has since touched.

### Quiz Simulation (focus mode) — slices 1, 2, 3, 6, 7

| Frame | Slice | Component | Changes |
| --- | --- | --- | --- |
| `start` Session start | 1 | `QuizV2Preview` | Course label; stopwatch toggle **only when not via Setup**; measured spec applied today (44px title, 81px tiles, 56px button) |
| `loading` Building your quiz | 2 | `QuizV2Loading` | Drive from `question_ready` SSE, not a blocking POST; source line; 3s tip rotation |
| `quiz` ×28 (answer/checking/try-again/feedback/error) | 1, 3, 4, 5 | `QuizV2Session` + `types/*` | Focus mode; chips row; 1000px column (done); per-type states `revealed`/`disabled` (absent) |
| drawer | 1 | `panels.StudyGuideDrawer` | 420px + 12% ink scrim |
| shortcuts | 1 | `panels.ShortcutsPanel` | verify against frame |
| leave dialog | 1 | `QuizV2States.QuizV2LeaveDialog` | copy: "You've answered N of M…" |
| notifications | 3 | `panels.QuizToast` | verify |
| `retryIntro`, retry mode | 6 | `QuizV2RetryIntro` | reason chips; gold bar; "Retry N of M"; no wager/skip |
| `summary` | 7 | `QuizV2Summary` | mastery rows, time-vs-recommended, "what you learned", confetti |

### Page frames (app shell + real SideNav)

| Frames | Slice | Component | Changes |
| --- | --- | --- | --- |
| Quiz Setup `s-concept` `s-added` `s-basket` `s-launcher` `s-types` `s-noexam` | 8 | `setup/**` | `s-noexam` missing; picker is a dialog with `qtype-previews` |
| Quiz Launcher `7-default`…`7-focus-menu` (13) | 8 | `builder/**` | Map view, course menu, focus menu, concept detail, diagnostic (7.10) all missing |
| `pe-upload`…`pe-library` (6) | 9 | `practice/**` | `pe-settings`, `pe-library` missing; copy differs throughout |
| Quick Reviews `16-review-card` `16-review-done` | 6 | `QuizV2Reviews` | card built today; **`16-review-done` does not exist** |
| Study Hub `11-hub-resume` `11-hub-no-resume` | 7 | `components/study/**` | resume card + §8.6 progress update |
| Study Guide v2, Knowledge Tree, Settings v2 | 8 | existing screens | quiz additions only |

### §11 Definition of done → slice

| §11 line | Slice |
| --- | --- |
| Every Appendix A frame reachable with seeded data | all; BIO-like seed pack in 1 |
| Visual diff 1440×900, every focus screen + every type × 5 states | 1 (harness), each slice thereafter |
| Motion constants + Playwright assertions | 1 |
| §3.5 responsive, no `transform: scale` | 1 |
| 26 types end to end + unit per grader + e2e per type | 1, 4, 5 |
| Hints/skip/wager/attempts/XP floor/retry/review/resume/two-tab/error/offline tests | 2, 3, 6 |
| Summary == server; hub-delta once, losses shown | 7 |
| axe + keyboard + reduced motion | each slice; audit in 1 |
| Flags off == today (pinned) | every slice |
| Open questions in the PR description | this file |

---

## 5f. Copy lines that state the old XP rules — hide these

The design's copy still states the OLD XP rules in several places. Owner decision: **keep the
design text everywhere except these lines.** Port the screen, then apply this table — otherwise
you will ship copy that contradicts the XP model in §10b.

| Where | Line | Proposal |
| --- | --- | --- |
| Wager · Unsure | "No bonus, no loss" | hide |
| Wager · Fairly sure | "+10 if right, −5 if wrong" | hide |
| Wager · Certain | "+25 / −15" | hide |
| Wager caption | "Set before you check" | **keep** |
| Wager after hint | "Hints used: wager set to Unsure." | **keep** |
| Retry intro | "Get them right now and they count as fixed. **No wager this time.**" | keep — it is about the wager, not XP |
| Quick Reviews | "No wager, no XP lost" | **hide the XP half.** Also contradicts your 2026-12-05 owner decision that quick reviews gain *and* lose XP like any quiz. Open question Q2 |
| Hint button | "running cost" pips (§6.5) | hide the cost; keep the pips — hints have no XP float under §6.3 |
| Summary | "+186 XP" (fixture) | real signed mastery XP |

Our current footer renders `+10 / −5` and `+25 / −15` live — I saw it in today's screenshots. Slice 3 removes it.

---

## 6. The known risk: wire-shape mismatches in the untested types

This is the thing most likely to bite you, so it gets its own section.

All 26 types render, and all 26 have unit tests. But **no per-type end-to-end test has ever
run** — nothing has verified that type X's answer payload round-trips to the server and grades
correctly against the real models.

That matters because of what the earlier bug sweep found. Eight bugs were fixed on this branch,
and **five of them were exactly this class** of defect:

| Bug | What was wrong |
| --- | --- |
| `compare` | sent `{"0.0": …}`; the server wants a grid |
| `steps` | sent a record; the server wants a list |
| `sketch` | sent `shape` into a model with `extra="forbid"` |
| `mc` | sent a bare index; the wire is `list[int]` |
| 5 types | `dict[int, …]` is unsatisfiable over JSON (case, connect, data, passage, sort) |

Every one of those existed **because the type had never been exercised end to end.** Unit tests
on both sides passed the whole time, because each side was internally consistent and they
disagreed only at the boundary.

So: assume more of these exist in the types that still haven't been walked. The cheapest way to
find them is a per-type e2e that answers one question of each type against a real backend and
asserts a graded verdict comes back — before you spend time on that type's pixels.

### Walked on 2026-12-06: what the per-type e2e found

`frontend/e2e/quiz-v2-types.spec.ts` now does exactly that: one test per type, a session of that
type alone, the first question answered right and the second wrong with the type's own controls
(`e2e/support/quizV2Answers.ts`), and for each answer the POST is a 200, the card is marked, and
the stored row's outcome is the one the server returned. Function mode, so the items are the
fixture items (`backend/tests/quiz_v2_fixtures.py`) and the AI grader is the test handler.

| Found | What was wrong | State |
| --- | --- | --- |
| `dialogue` | The reply handler put a UI-only `pending: true` in the draft, and the draft is the answer that is posted. The server's model forbids unknown fields, so every dialogue answer was a 400 | Fixed (`TypeC.tsx`), pinned by a unit test on the draft's exact shape |
| `sketch`, stated shape | The renderer offered Rises, Falls, Step, Curve. The server accepts `step`, `curve`, `line`, and marks a stated shape right when it IS the key's. Two of four chips were a 400 and `line` could not be said at all | Fixed: the three chips are the server's three (`quiz-v2-sketch-shape-{value}`) |
| `label`, `highlight`, `calc`, `steps`, `passage` | **No session can contain them.** `fit.py::_never` refuses each unless the concept's `Material` says the course is quantitative, has a diagram, or has enough prose, and nothing computes a `Material`: `wire.py` builds every `ConceptNeed` with the empty default. This is not function mode; it is the same with a real model | **Not fixed.** A capability (§16.1's affordances read off the course's chunks), not a wire shape. Their five tests are `fixme` with this reason. Decide which slice owns it before slice 5 draws `label` |
| XP block of an answer | With `mastery_xp` on, an answer that moved nothing (practice, ungraded, excluded) said `enabled: false`, so the header's star vanished and the banner lost its XP line. With it off, a counted answer said `enabled: true, total: 0`, a "0 XP" star for a student with no mastery XP | Fixed (`items.py::_award`/`_unchanged`, `wire.py::_sync_xp`), three unit tests |

Seen and left as they are, so nobody rediscovers them:

- A right answer to `explain`, `scenario`, `dialogue`, `flaw` and `case` is stored `ungraded` in
  function mode. The test grader credits only an answer carrying its marker constant
  (`agents/function_handlers_e2e.py`); the spec pins that as `RIGHT_OUTCOME`.
- No fixture answer writes evidence, mastery or XP: fixture items are practice-gated by design
  (spec §13 A145). `quiz-v2-learning.spec.ts`'s `node_mastery_events > 0` cannot pass in function
  mode until there are material-grounded fixture items and a `quiz_check` handler that verifies
  them; that belongs with the seed pack.
- `position` and `manip` do not count the slider's starting value as an answer: Check stays dark
  until the student moves it. Deliberate (a question that is answered by not touching it teaches
  nothing), and the driver moves it.
- A v1 `GET /api/quiz/attempts/<id>` answers 409 for the seeded student when the quiz route
  mounts. It is the old quiz's resume probe, not a v2 request; the spec lists it as known noise.

---

## 7. Screen sizes — a first-class requirement, not a final check

The design was drawn once, at 1440×900. **It has to look right on all eleven desktop sizes
below**, and "right" is defined precisely here rather than left to judgement. This is where the
port is most likely to be declared done while actually being broken, because a screen that is
pixel-perfect at 1440×900 can be clipped at 1366×768 and adrift at 2560×1440.

**Nothing in a slice is finished until it has been rendered and looked at across the whole
list.** Not inferred from one width — rendered. §8 requires the three screenshots; the
11-viewport Playwright assertion is what proves the rest.

Supported: 1280×720, 1280×800, 1366×768, **1440×900** (the design's size), 1512×982, 1536×864,
1600×900, 1680×1050, 1920×1080, 1920×1200, 2560×1440.

The two that catch people: **1366×768** (the narrowest and shortest in common use — things clip
here first) and **1536×864** (a 1080p laptop at 125% Windows scaling, which is extremely common
and is 36px shorter than the design's own height).

**The rule in one line: components never change size; only the space around them does.**

The real SideNav is a 64px rail that opens *over* content, so app-shell pages lay out in
(viewport − 64px). **The session has no SideNav.**

Width bands: compact <1366, base 1366–1599, wide 1600–1919, xwide ≥1920 (0.75× / 1× / 1.15× /
1.3× horizontal). Height bands: short <800, normal 800–999, tall ≥1000 (0.75× / 1× / 1.2×
vertical). Round to whole pixels.

- Grids keep the design's column count and tile width; extra width goes into `--grid-gap` up to
  its band value, then the grid centres. A compact screen may drop a column rather than shrink
  tiles — **say where that happens.**
- Side panels and asides keep their design width; the main column fills the rest.
- Content is centred; leftover width splits equally, never left on one side.
- Session: bands span full width with `--page-pad-x`, column centred, middle scrolls, bands
  never scroll away. **The Check button is always visible.**
- Short screens: nothing is cut off; dialogs use `max-height: 100vh − 2 × --page-pad-y` and
  scroll inside.
- Components on a 1000-unit canvas (Connect lines, Position track, Sketch, charts, diagram
  labels) keep their coordinates and scale with the column.
- **No `transform: scale`, no zoom, no viewport-based font or component sizes.** Browser zoom
  80–200% works. No horizontal page scroll at any size.

### What the 11-viewport test must assert

Write it once and run it per slice. For every screen in the slice, at every supported viewport:

- every component's **width and height equal its 1440×900 size** — the only exceptions being
  the question column below 1080px wide, and a grid that deliberately dropped a column;
- **nothing overflows, nothing overlaps, nothing is clipped**;
- **no horizontal page scroll**;
- **content is centred**, with leftover width split equally — never pooled on one side;
- in a session, **the Check button is visible** without scrolling.

Every grid that drops a column on a compact screen must be **named in the slice report.** That
is a deliberate design decision, and the owner wants to know where it was taken.

### ⚠️ The spacing tokens this depends on do not exist yet

The band system above is specified and **unimplemented**. `--page-pad-x`, `--page-pad-y`,
`--section-gap`, `--column-gap`, `--grid-gap` and `--stack-gap` are not in `tokens.css`; layout
spacing is currently written as literal Tailwind utilities, so there are no bands at all today.

**Build these first** (§5 "Do this first"). Every later slice is supposed to be written in them,
and retrofitting them screen by screen afterwards is far worse than doing it once up front.

---

## 7b. Running it locally

You need three things up: the app, the backend, and the simulator beside them.

```bash
# backend — from backend/, with .env populated from .env.example
python main.py                                  # uvicorn on PORT (default 5000)

# frontend — from frontend/
npm run dev                                     # Next dev server on :3000

# the simulator, to compare against — from docs/design/quiz-v2-reference/
python -m http.server 8080
```

**Use `--reload` if you run uvicorn directly.** A backend started without it serves stale code
and will silently ignore your edits — that cost an afternoon on this branch on 2026-12-05.

**Never boot E2E on :3000/:5000/:54321.** Those are the human dev stack, and Google sign-in can
only land on :5000. E2E runs in numbered slots (`scripts/e2e-cycle.sh`, or `make e2e`), which
claim a lock and use :310N/:510N. One cycle per checkout; parallel runs need separate worktrees.
Always `make e2e-down` afterwards, even after a failure.

To get a seeded student to walk as, use the test-login minter
(`POST /api/auth/test-login`, local/test only — it 404s elsewhere); `frontend/e2e/design/sizes.mjs`
shows the exact call. **Say in every report whether a screen was driven by the real model or by
test fixtures** — the owner has asked for this explicitly, and the two look identical on screen.

To see a quiz v2 screen at all, the per-user `quiz_v2` flag must be on for your account
(default off). XP additionally needs the **global** `mastery_xp` flag — it resolves globally,
not per user, so a per-user target will not light it up.

## 7c. Use Sonnet subagents

The owner's standing instruction: **run Sonnet subagents wherever work divides cleanly**, to
use tokens efficiently and keep separate concerns separate. This brief was itself produced that
way — the compatibility audit, the redundancy audit and the code inventory were each one Sonnet
agent, and each returned findings the main thread would have burned far more context to reach.

Good candidates here, each independent:

- **One agent per question type** for the end-to-end wire check in §6 — 26 near-identical,
  fully parallel tasks.
- **One agent per screen** for the computed-style diff against the simulator.
- **One agent per viewport band** for the 11-viewport responsive sweep.
- **An audit agent** before each slice report, asked specifically "what did I not check?"

Give each one a narrow, verifiable question and ask for evidence (`file:line`, measured numbers)
rather than impressions. Launch independent agents in a single message so they run concurrently.
Don't delegate the final judgement — a subagent misattributed a real test failure to "pre-existing
flakiness" on this branch once already, and that needed catching.

## 8. Per-slice procedure

1. Build it to match the design source exactly.
2. Add that slice's tests from handoff §11 and spec §21.
3. Verify, and put **every** result in the slice report:
   - **Screenshot diff at 1440×900** against the reference, every screen and state, with a
     pixel-diff tool. Fix every difference the handoff can't justify; report the rest with
     reasons.
   - **Computed-style check** — a Playwright script comparing `getComputedStyle` (font
     family/size/weight/line-height, colour, background, border, radius, padding, box-shadow,
     width, height) between the prototype and your build. List every mismatch.
   - **Screen-size check** — render every screen at all 11 viewports; assert each component's
     width and height equal its 1440×900 size (except the column below 1080 wide and any grid
     that dropped a column), nothing overflows or overlaps, no horizontal scroll, content
     centred, Check visible. Include shots at 1366×768, 1536×864, 1920×1080.
   - **Motion check** — record the same interactions as the reference videos, side by side;
     confirm each named constant matches.
4. Walk the slice in a browser as a student, **on the real model with a seeded account** (tests
   stay hermetic). One click sends one request; every wait shows a state.
5. Run the **full** backend, frontend and e2e suites — **not a subset**, and not just the files
   you touched. All three lanes:

   ```bash
   cd frontend && npx vitest run              # full suite, ~8 min
   cd frontend && npx tsc --noEmit
   cd frontend && node scripts/complexity_ratchet.mjs && node scripts/max_lines_ratchet.mjs
   cd backend  && python -m pytest tests/ -q \
       --deselect "tests/test_worker.py::test_sigterm_sets_the_stop_event"   # ~45 min
   make e2e                                   # whole cycle in a free slot; make e2e-down after
   ```

   Compare against the known-failing baseline in §10 and **state explicitly whether your
   numbers match it.** A new failure is yours; don't fold it into "pre-existing". Lint and the
   import-boundary contracts too: `ruff check .`, `python scripts/lint_ratchet.py`,
   `lint-imports`, `python scripts/type_ratchet.py`.

6. Commit in scoped pieces, push with the report (§8b), **and start the next slice.** Don't wait
   for approval between slices — keep moving. Jack will interrupt if he wants a change of
   direction.

   The one thing that does stop you: **a slice whose tests do not pass, or whose screenshots do
   not match the design, is not finished.** Fix it before moving on rather than leaving it for a
   later pass — an unfinished slice compounds into the next one. If something is genuinely
   blocked (see §5's blocked items), say so in the report, carry on with the rest, and come back
   to it.

### Keep moving

Work straight through the slices in order. **Don't pause for approval between them** — report
what you did, push it, and begin the next one. Jack will interrupt if he wants a change of
direction; silence means carry on.

What this is *not* licence for: shipping a slice that isn't actually done. "Keep going" and
"test every slice properly" are the same instruction, not competing ones. Before a slice counts
as finished:

- its tests pass — **all three lanes, full suites**, matched against the §10 baseline;
- its screens match the design at **every** supported viewport, measured not eyeballed;
- anything that differs is either fixed or written down in §4 with a reason.

A slice that fails any of those is not finished, and moving past it just moves the problem into
the next slice with interest. Fix it now.

If a slice is genuinely blocked — the embeddings key, the `mastery_xp` global flag, anything in
§5's blocked list — **don't stall on it.** Do everything in that slice that isn't blocked, say
plainly in the report what you left and why, and keep going. Come back when the block clears.

### What to send Jack, every time

He wants to *see* it, not read that it works. Send:

- **Screenshots of every screen and state in the slice**, each one **beside the reference**
  capture of the same frame. Not a description — the actual images, paired.
- The **three screen-size shots per screen** (1366×768, 1536×864, 1920×1080).
- **Side-by-side motion recordings** against the simulator for anything that animates.
- The **computed-style mismatch list**, in full, including the ones you decided were fine and
  why.
- The **local URL** so he can click through it himself.
- Your **test numbers for all three lanes**, against the §10 baseline.
- **What you did not check.** This one matters most. Every gap named up front is cheap; every
  gap discovered later is not.

Say in the report whether each screen was driven by **the real model or test fixtures.**

---

## 8b. Git — committing, pushing, and what is not yours to do

### Never yours

- **Do not mark PR #985 ready for review, and do not merge it.** Those are Jack's calls.
- **Do not merge or rebase onto the base branch** (`feat/learning-loop-reland`) without asking.
  It moves independently, and resolving conflicts in files other people own is a decision, not
  a chore. As of 2026-12-06 the base is 5 commits ahead and **6 files conflict** — `CLAUDE.md`,
  `backend/main.py`, `backend/services/account_bundle.py`,
  `backend/agents/function_handlers_e2e.py`, `backend/tests/test_account_wipe.py`,
  `frontend/e2e/a11y.spec.ts`. **None are quiz v2**, and none block your work.
- **Never force-push** this branch. Other people and other sessions read it.
- **Never skip hooks** (`--no-verify`) or bypass signing. If a hook fails, fix the cause.

### Staging — the one that has actually bitten us

**Stage explicit paths. Never `git add -A`, `git add .`, or a `diff --name-only` sweep.**
Concurrent sessions and agents work in this repo, and a sweep has more than once absorbed
somebody else's in-progress edits into an unrelated commit. If you are unsure what is yours,
`git status` first and name each path.

Related trap: `git checkout <ref> -- <paths>` **stages** what it restores. Run `git reset -q`
afterwards if you only meant to restore the working tree, or your next commit quietly swallows
those files.

Also: running the frontend suite rewrites some snapshot files with CRLF. The content is
identical — `git checkout --` them rather than committing the churn, and **never commit a
regenerated pinned flag-off snapshot.**

### Commits

- One commit per coherent change, scoped to its own files. A slice is usually several commits,
  not one.
- Conventional prefixes, matching the branch's history: `feat(quiz-v2):`, `fix(quiz-v2):`,
  `test(quiz-v2):`, `docs(quiz-v2):`, `chore(frontend):`.
- The subject says what changed; **the body says why**, especially when a value comes from the
  design — cite the section or the source file. Future readers cannot re-derive a measurement
  from the number alone.
- When you deviate from the handoff for any reason, say so in the commit body **and** add it to
  §4. An unrecorded deviation is indistinguishable from a bug six weeks later.

### Pushing

Push to `origin feat/quiz-v2` at the end of each slice, after the suites pass — **together with
the slice report** (§8), not silently. Pushing is how the work survives a lost machine; the
report is how Jack knows what landed.

If a push is rejected because the remote moved, **fetch and look before you reconcile.** Another
session may be working the same branch.

---

## 9. Hard rules

- The session is **full-screen focus mode**; every other quiz page uses the real SideNav and
  app shell (§3.2).
- **The server grades, scores XP, writes mastery evidence and schedules reviews.** The client
  only renders what the server returns. **Answer keys never reach the browser before the final
  verdict.**
- Quiz v2 stays its own system: `services/quiz_v2/`, `components/quizV2/`, its router, its
  tables, the `quiz_v2` flag. **The old quiz (`components/quiz/`, `services/quiz/`) is the
  flag-off path — never edit it to add v2 behaviour.** Reuse shared pieces
  (`apply_graph_update`, FSRS, `quiz_gates`, agents, `Dialog`, `ConceptNode`,
  `KnowledgeGraph2D`, tokens).
- With `quiz_v2` and `mastery_xp` off, the product behaves **exactly as today.** **Never edit or
  regenerate pinned flag-off tests, snapshots or test ids to make them pass** — if one fails,
  fix the code.
- Leave the temporary re-export shims and the modules teammates' open PRs touch alone.
- Don't delete anything the tutor, flashcards, study guide or learning loop still use — search
  callers first.
- New tables or columns must allow existing rows and go into the account wipe and seed lists.
- **Always tell Jack whether he is looking at the real model or test fixtures.**
- Don't stage with `git add -A` or a diff-name-only sweep — concurrent sessions have had each
  other's in-progress work swept into commits. Stage explicit paths.

---

## 10. Verification baseline — what "green" looks like today

```bash
cd frontend
npx vitest run src/components/quizV2   # 553 pass
npx tsc --noEmit                       # clean
node scripts/complexity_ratchet.mjs    # 0 over the limit of 25
node scripts/max_lines_ratchet.mjs     # 11 over — all pre-existing, none quizV2

# design measurement, against a running dev stack (:3000 app, :5050 api)
W=1440 H=900 SESSION_ID=<id> node e2e/design/sizes.mjs
```

`sizes.mjs` prints each element beside its target and marks which targets are the handoff's and
which are the 2026-12-06 app-scaled deviations.

### Known-failing baseline — don't chase these

- **Full frontend suite: 6702 pass, 18 fail** across 14 files. **None are quizV2** —
  flashcards, chat security, `dependencySecurity`, `licensedFonts`, `saplingSymbol`,
  `feedbackFlows`, `StudyViews`. The `dependencySecurity` ones are the documented Windows CRLF
  digest mismatch (normalise `patches/` to LF); `saplingSymbol` arrived with the logo merge
  from main.
- **Backend suite: 19,892 pass, 128 fail**, 643 skipped, ~45 min (measured 2026-12-06).
  **Zero are quiz_v2.** The causes are almost entirely platform:

  | Cause | Count | What it is |
  | --- | --- | --- |
  | `AttributeError: module 'signal' has no attribute 'SIGPROF'` | 74 | SIGPROF is POSIX-only; the linear-time perf guards cannot run on Windows |
  | `UnicodeDecodeError: 'charmap' codec` | ~40 | UTF-8 files read under the Windows ANSI codepage |
  | `ModuleNotFoundError: docling` / hermetic egress | 4 | `docling`/`torch` are in `requirements-worker.txt` and deliberately not installed |

  That leaves ~a dozen real assertion failures, all in the learning-loop suite the branch
  **inherits from its base (PR #866)**. Whether the base is itself clean has **not** been
  verified — assume inherited until shown otherwise.

- **Run the backend with the deselect, always, on Windows:**
  `python -m pytest tests/ -q --deselect "tests/test_worker.py::test_sigterm_sets_the_stop_event"`.
  That test does `os.kill(os.getpid(), SIGTERM)`, which on Windows maps to `TerminateProcess`
  and kills the pytest runner outright, so the suite "dies at ~98%" with no summary. **Do not
  read a truncated run as a pass.**
- **`make e2e` can't run in Git Bash** (needs `flock`); the "cycle already running" error there
  is a false positive.
- **`vitest.setup.ts` has no auto-cleanup** — a test file that re-renders needs a
  `// @vitest-environment jsdom` pragma and an explicit `afterEach(cleanup)`. jsdom applies no
  stylesheet, so assert styles with `twStyle(el)` / `toHaveTwStyle` from `@/test-utils/twStyle`.
- **Watch for line-ending churn.** Running the test suite rewrites some snapshot files with
  CRLF. The content is identical; `git checkout --` them rather than committing the noise, and
  never commit a regenerated pinned flag-off snapshot.

---

## 10b. Decisions already made — do not relitigate

- **XP display**: keep the design's three XP animations (float after Check, counting top-bar
  total, counting summary total), showing **mastery XP from spec §9.4** — gains green, losses
  neutral grey, `+0 XP` grey, **no float for hints**. A zero or negative summary still counts
  and shows.
- **Wager stakes text**: do **not** show it. `+10 / −5` and `+25 / −15` are gone from `WAGERS`
  (the `stake` field is deleted and a test pins its absence). The caption ("Set before you
  check") and the hint line ("Hints used: wager set to Unsure.") stay.
- **Exam Twin**: build no Exam Twin screens and delete no Exam Twin code in this PR (Phase 4).
- **Quick Reviews**: answers are evidence, so mastery XP moves both ways; "No wager, no XP lost"
  is dropped. **The wager IS shown** — this overrides §6.4. The retry round keeps no wager. A
  review still gets one attempt.
- **"No change"**: feedback shows `+0 XP · <Concept> stays at N%` plus the spec's reason
  ("Already counted today"); summary rows and the Hub update show a grey **"Steady"** chip.
  Exact strings go in the slice report for approval.
- **Stopwatch**: Setup owns the toggle; Session start shows it only when Setup was skipped.
- **Diagnostic**: deferred. Build Builder 7.10 with "Start diagnostic" **hidden**.
- **Routes**: every session has its own URL. New routes only when `quiz_v2` is on; with it on,
  old `/quiz?…` links redirect; with it off nothing changes.
- **"Due"**: `learning/learner_next.is_due` is canonical (not yet implemented — §5d).
- **Seed pack**: static, no-LLM, under `services/account_seed/packs/`, test and review accounts
  only.
- **Generation defaults**: serve if `passed >= max(3, 0.6 × requested)`, else regenerate once
  then fail; 20s grading timeout; 60s hidden-tab pause; 2,000-char written cap; 3× per-question
  time cap; no spinner >30s without a step change.

---

## 10c. Known conflicts between the handoff and the spec

Already resolved per the order of authority (§3). Recorded so nobody re-derives them.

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

## 10d. Test gaps and carried debt

### Where the tests aren't

31 quizV2 frontend test files, 48 `test_quiz_v2_*.py` on the backend, 8 quiz Playwright specs
(2 explicitly v2: `quiz-v2-learning.spec.ts`, `quiz-v2-types.spec.ts`). The **types** are well
covered. The **screen/composition layer is not** — these have no dedicated test:

`QuizV2Root` · `QuizV2Reviews` · `QuizV2Summary` · `SessionFooter` · `setup/TypePicker` ·
`setup/SettingsRail` · `setup/ConceptCard` · `builder/builderModel` · `practice/PracticePane` ·
`types/Chart` · `types/GeneratedDiagram` · `types/shared` · `types/useDragDrop`

Also unverified: whether `store.py` (the only DB writer) has store-level coverage, or only
incidental coverage through `test_quiz_v2_sessions/items/routes`.

### Carried debt

- **The band-scaled spacing tokens do not exist** — see §7. Build them first.
- **Two definitions of "due" still coexist.** `learner_next.is_due` is canonical and
  `rollups.is_due` goes (§5d) — not done yet.
- **11 files exceed the 800-line `max-lines` limit.** All pre-existing, none in quizV2:
  `notetaker/page.tsx`, `GradescopeSyncModal`, `KnowledgeGraph2D`, `LoopLearn`, `Admin`,
  `AdminAnalytics`, `Dashboard`, `Gradebook/Course`, `Social`, `lib/api.ts`,
  `graph/radialLayout.ts`.
- ~~The handoff's written document is not in the repo.~~ **Resolved 2026-12-06** — the bundle is
  committed at `docs/design/quiz-v2-reference/sapling-quiz-handoff.html`, so every `§` citation
  in the code and in this brief now points at something a reader can open. It costs 11.8 MB, most
  of it the design source duplicated as embedded base64; that was judged worth paying once.

---

## 11. Open questions — these need Jack, not a decision from you

- **Embeddings provider** (blocking the source chip).
- **Q3** — the "no change" state: §6.3 says a zero total "still counts and shows"; is that
  sufficient, or does he want wording?
- **Q10** — is the stuck ladder (`5-1-stuck` / `5-1-solution`) out for good?
- ~~**Q11**~~ — **answered by the audit, no decision needed.** `readiness_for` has no production callers, so deleting it changes nothing; just confirm before removal.
  it outright and point `readiness_for` at the canonical `learning/learner_next.is_due`?
- **Q12** — Quick Reviews get one attempt vs the session's two; still right now the wager is
  shown?
- **Pull Builder (slice 8) forward?** Largest missing surface; slices 2–7 don't depend on it.
- **The header's "ahead"/"on pace" word** is not in the design but has a test and a rationale —
  keep or cut?
