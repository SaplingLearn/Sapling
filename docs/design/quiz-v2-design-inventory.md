# Quiz v2 — the design handoff, surface by surface

**The UI of quiz v2 is specified by `docs/design/quiz-v2-reference/`, not by the spec prose.**
`docs/design/quiz-v2.md` says what the quiz *does*; the reference folder — the exported
"Sapling Quiz Design Handoff" artifact — says what it *looks like and how it behaves under the
hand*. Where they disagree about a layout, a word on a button or a motion, the reference wins.

This file exists because the first pass at Phase 3 was built from the spec alone. Every behaviour
worked and nothing looked like the design: flat rows where the handoff has raised keys, a hairline
progress bar where it has a 16px pill, and five panels (the study-guide drawer, the shortcut card,
the toasts, the how-to popover, why-this-question) that were simply absent. The spec never
mentioned them, so nothing in a spec-driven checklist could notice they were missing. This is that
checklist.

## How to read a reference file

They are DC (design-canvas) documents: one HTML file holding many 1440×900 frames. The useful part
is machine-readable — each file declares its frames as an enum prop:

```bash
python - <<'EOF'
import glob, html, json, re
for f in sorted(glob.glob("docs/design/quiz-v2-reference/*.dc.html")):
    src = open(f, encoding="utf-8", errors="replace").read()
    for m in re.finditer(r'data-props="([^"]*)"', src):
        props = json.loads(html.unescape(m.group(1)))
        for key, spec in props.items():
            opts = [o for o in (spec.get("options") or []) if o]
            if opts: print(f, key, opts)
EOF
```

Inside a frame, the styling is inline and literal — `box-shadow:0 4px 0 #2f4016`,
`height:36px`, `animation:qs-sq .35s` — so the file is read as a spec, not run. `quiz-kit.js`
holds the shared `TONE`/`FLAT` maps the component files build from, and `qtype-previews.js` holds
the 20 how-to-answer animations. `support.js` is the DC runtime: never read it for design, never
copy it.

`notes/repo-findings.md` (30 KB) is the handoff author's own reading of this repo's tokens and
components — worth checking before inventing a token.

## The design language (`Quiz Simulation.dc.html`, and every component file)

Six rules carry the whole look. Missing any one of them is what made the first build read as a
wireframe of the design rather than the design:

1. **Raised surfaces.** Every interactive surface has a 1.5px border and a SOLID offset shadow,
   no blur: `box-shadow: 0 4px 0 <a darker sibling>`. Pressing moves it down onto its own shadow
   (`translateY(3px)`, shadow to `0 1px 0`). Neutral raises on `#e3ddd0`, primary green on
   `#2f4016`. In the repo: `quizV2.module.css`'s `.raised`/`.raisedSm` and the `--raise-*`
   tokens.
2. **Chosen lifts, pressed sinks.** A selected option moves UP (`translateY(-2px)`, deeper
   shadow) so "picked" and "being clicked" never look alike (`.lifted`).
3. **Raised text inputs too.** `HANDOFF.md` says text inputs stay flat, but the simulation
   raises them (`isExplain`, `isPredict`, the calc boxes) and the simulation wins — flat text in
   a design made of keys reads as disabled. The one deliberately recessed surface is the stem:
   it is the only thing on the screen the student cannot act on.
4. **36px pills.** Chips are 36px tall, fully round, 1.5px border, `white-space: nowrap`.
5. **Twenty `qs-*` keyframes** (`up`, `pop`, `shake`, `float`, `sq`, `fade`, `dialog`, `drawer`,
   `note`, `spin`, `burst`, `fall`, `drop`, …). Each has a job; they are not decoration. In the
   repo: `quizV2.module.css`.
6. **Icons are the repo's**, painted with `currentColor`. The handoff ships its artwork
   recoloured into twelve tone folders (`assets/icons/{white,muted,dim,ink,forest,accent,plum,
   warn,info,err,positive,gold}/`) because DC cannot recolour an SVG; `components/Icon.tsx` can,
   so the colour is a token and the file is not copied twice. **Never copy `assets/fonts/`** —
   the Gummi face is licensed to saplinglearn.com only (repo rule).

## The screens

Each row is one frame in the reference. **Status** is as of the current branch.

### Session chrome — `Quiz Shell.dc.html` (20 frames)

| Frame | What it is | Status |
| --- | --- | --- |
| `4-default` | 76px header (leave ×, 16px progress pill, stopwatch cluster, XP star, shortcuts button), 52px meta row, 1000px body | built — `SessionLayout.tsx` |
| `4-progress` | the pill part-filled, with "4 of 12" beside it | built — `SessionChrome.tsx::QuizProgress` |
| `4-2-returning` | the "Skipped earlier" chip on a re-served item | built — `SessionLayout.tsx::MetaRow` |
| `2-7-shortcuts` | the keyboard-shortcut card, anchored under its header button | built — `panels.tsx::ShortcutsPanel` |
| `4-5-checking` | Check in its pending state | built — `SessionFooter.tsx::CheckButton` |
| `4-5-error` | the answer failed to send | built — beside Check, which stays pressable |
| `5-2-wager` | the three wager keys, with their stakes printed on | built — `SessionChrome.tsx::QuizWagerBar` |
| `5-1-hint-1/2/3` | the hint stack, one card per hint taken | built — stacked cards, numbered; pips on the Hint key |
| `5-1-skip-locked` | Skip dark, with "Use all 3 hints to unlock Skip." | built — padlock + toast on press |
| `5-1-skip-anytime` | Skip live (the `skip_anytime` setting) | built — the shackle swings open |
| `5-1-stuck` | "What got you stuck? Pick one and you'll see the full worked solution." | **superseded — will not be built** (see below) |
| `5-1-solution` | the worked solution, with a note per step | **superseded — will not be built** (see below) |
| `5-5-correct` / `-partial` / `-incorrect` | the three feedback banners, each with its own ground, verdict badge, XP line, misconception line and coloured Continue | built — `Feedback.tsx` |
| `5-5-explain` | the self-explanation prompt after feedback | **open** — A139's prompt exists in the learning loop behind `self_explanation_prompts`; the quiz has no equivalent yet |
| `6-1-drawer` | the 420px study-guide drawer | built — `panels.tsx::StudyGuideDrawer`, on `G`, over `GET /items/{id}/source` |
| `6-2-banner` | the prerequisite banner above a warm-up question | built |

**`5-1-stuck` and `5-1-solution` are superseded, and building them would be a bug.**
Spec §19.4 Q4 limits the quiz's hint ladder to H1–H3 — in `services/quiz_v2/hints.py`'s own
words, "exactly the rungs that do not show a solution". `Quiz Shell.dc.html` is the earlier
shell design; `Quiz Simulation.dc.html`, which supersedes it and which the owner said to
follow, has no stuck path either — three hints unlock Skip, and §9.3 brings the question back
as an isomorph. The spec, the code and the simulation agree; only the older file does not.

### The 26 types — `Quiz Components 7.1-7.3 … 7.16-7.18.dc.html`

Six files, ~30–37 frames each: every type in **both** its examples (A and B) and **every** state
(empty, chosen, checked-correct, checked-wrong, partial, revealed, disabled). `quiz-kit.js` holds
the shared styling the frames build from.

The renderers all exist and are tested. The shared surfaces are now the design's —
`types/OptionRow.tsx` is the 60px raised answer row and `types/shared.tsx`'s `TextAnswer` and
`Stem` follow it. **Open: the per-type surfaces that are still flat** — drag cards, diagram
labels, sequence rows, "Lock in", the toolbars and the slider thumbs — and the per-type states
the component files show that React has no equivalent for (`revealed`, `disabled`).

### Choosing and starting

| File | Frames | Status |
| --- | --- | --- |
| `Quiz Launcher 7.dc.html` | 19: `7-default`, `7-from-concept`, `7-big`, `7-tray`, `7-search-name`, `7-search-build`, `7-build-added`, `7-map-detail`, `7-detail`, `7-new-course`, `7-course-menu`, `7-exam-only`, `7-focus-menu`, and the Practice-from-your-files set `pe-upload`, `pe-uploaded`, `pe-reading`, `pe-blueprint`, `pe-settings`, `pe-library` | partial — `builder/` covers units, search, tray, detail; `practice/` covers `pe-upload`, `pe-uploaded`, `pe-reading`, `pe-blueprint` over real twin generation. **Open: Map view, the course and focus menus, `pe-settings` and `pe-library`** |
| `Quiz Setup.dc.html` | 6: `s-concept`, `s-added`, `s-basket`, `s-launcher`, `s-types`, `s-noexam` | built — `setup/`; `s-noexam` **open** |
| `Quiz Session.dc.html` | session start (Practice / Exam Twin), leave dialog, the four-step generating status, session summary (both modes) | built — preview, loading, leave dialog, summary. **Open: Exam Twin's own summary band** |
| `Quiz Start Compare.dc.html` | the two start treatments, side by side — the decision record for which one shipped | reference only |
| `Quick Reviews.dc.html` | 2: `16-review-card`, `16-review-done` | **open** — and see the owner decision below, which overrides the frames' own rules |
| `Quiz Retry Round.dc.html` | 5: `rr-intro`, `rr-calc`, `rr-calc-right`, `rr-mc-wrong`, `rr-done` | built — `rr-intro` is its own screen; the rest are the session's own frames, now that §9.3's spares exist and the round is non-empty |

**Quick reviews behave exactly like any other question** (owner decision, 2026-12-05). The
frames say *"No wager, no XP lost"*; that is overridden. A quick review asks for a wager like
any question, and XP moves both ways.

This is the simpler build as well as the owner's preference. §9.4 makes XP a VIEW of mastery —
`round(1000 × Σ shown_mastery)` over the whole graph — not a per-answer ledger. A quick-review
answer is graded evidence like any other, so it moves mastery, and XP moves with it. "No XP
lost" would mean suppressing the mastery write (which breaks the rule that graded answers are
evidence) or special-casing the XP sync to hide a real change; either way the number on screen
would stop matching the graph.

Two consequences for the screens:

- the session needs no quick-review mode — the wager track, the XP star and the feedback card
  are the ones already built;
- `16-review-done`'s "Quick review complete · +40 XP" shows the REAL signed change, neutral
  grey when negative, the same rule §9.2 sets for the session header. A summary and a header
  that disagree about one number is worse than a number a student did not want to see.

### The app around the quiz

| File | What it changes | Status |
| --- | --- | --- |
| `Study Hub v3.dc.html` | "Up next" starts a session directly (`?from=hub`); header "Quiz Builder"; "5 Quick Reviews"; the roadmap tile's ⋯ menu ("Quiz this concept", "Make flashcards") | partial — resume rail built; **the rest open** |
| `Study Guide v2.dc.html` | "Quiz this concept" / "Quiz this section" → Setup with the scope chosen | **open** |
| `Knowledge Tree.dc.html` | the concept panel's "Quiz this concept" | **open** |
| `Settings v2.dc.html` | "Hints before skip" / "Skip anytime" switches | **open** |
| `SideNav.dc.html` | the existing nav, recreated — reference only, the repo's own nav ships | n/a |
| `Quiz Prototype 2.dc.html` | the clickable flows (guide → setup → session; hub → builder → setup → session) | reference only |
| `Sapling Quiz - All Screens.dc.html` | the index of the final set | reference only |

### `Quiz Simulation.dc.html` — the one that runs

The most valuable file: seven screens (`hub`, `builder`, `setup`, `start`, `loading`, `quiz`,
`summary`) wired together with real state, so it shows the **transitions** the static frames
cannot — the slide between questions, the XP float, the verdict pop, the wrong-answer shake, the
confetti on the summary, the burst on a streak. 29 question types appear in its `QS` list.

Panels it has that the static frames do not spell out: the toasts ("Use all 3 hints to unlock
Skip.", "Skipped. It comes back at the end.", "Set how sure you are first."), the how-to-answer
popover anchored to the prompt's 32px `?`, the time-up notice, and the leave dialog's copy.

## What is left, as work

Ordered by what a student meets first.

1. **Raised pass over the remaining renderers** — the answer row, the written-answer box and the
   stem are done (`types/OptionRow.tsx`, `types/shared.tsx`); still flat are the drag cards,
   diagram labels, sequence rows, "Lock in", the toolbars and the slider thumbs.
2. **The per-type states the component files show and React has no equivalent for** —
   `revealed` and `disabled` on each of the twenty-six.
3. **The self-explanation prompt** (`5-5-explain`) — A139's junctures exist in the learning
   loop behind `self_explanation_prompts`; the quiz has no equivalent. (`Why this question` and
   Check's error state are built; the stuck/solution path is superseded, above.)
4. **The summary's remaining pieces** — the streak burst and Exam Twin's own band. (Confetti is
   built, over 80% only.)
5. **Quick Reviews** (`16-review-card`, `16-review-done`).
6. **Practice from your files' last two screens** — `pe-settings` ("Set up practice") and
   `pe-library` ("Your practice", past sets with their scores). The upload → reading → blueprint
   path and twin generation are built.
7. **The launcher's Map view** and its two menus.
8. **The app hooks** — Study Hub v3's up-next and ⋯ menu, Study Guide v2, the Tree panel,
   Settings v2's two switches.
9. **Visual specs at 1440×900** against the reference frames, per plan step 19.
