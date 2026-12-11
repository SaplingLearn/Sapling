# Quiz v2 — the design source

**This is the design source of truth for quiz v2's UI.** It is the design half of
`sapling-quiz-handoff.html` (the owner's handoff, 2026-12-05), unpacked by that file's
§1.2 command. The document half of the handoff — the rules the prototype cannot show —
is not vendored here; the owner holds it, and the working copy during implementation
lives in the gitignored `design-handoff/`.

Everything that was in this folder before 2026-12-05 was an **earlier, superseded
export** and has been deleted. The handoff's §1.3 names them explicitly:

> Deliberately left out (do not look for them): `Quiz Shell.dc.html`,
> `Quiz Components 7.1–7.18*.dc.html`, `quiz-kit.js`, `quiz-data-4.js`,
> `quiz-data-5.js`, `Quiz Component Library.dc.html`, `Quiz Session.dc.html`,
> `Quiz Prototype 2.dc.html`, `Quiz Start Compare.dc.html`, `Quiz Retry Round.dc.html`,
> `Sapling Quiz - All Screens*`, the standalone exports, `Study Hub.dc.html` /
> `Study Guide.dc.html` / `Settings.dc.html` (v1), Quiz Launcher 1–6, the old
> `HANDOFF.md`, and the original `sapling_quiz_spec.md`. Everything still valid from
> them is already in the Simulation and in this document.

If you meet one of those names in an old doc or an old commit, it is superseded.

## What is here

| File | What it is |
| --- | --- |
| `Quiz Simulation.dc.html` | **The single source of truth for the session.** Session start, generating, the question shell, all 26 types, hints, skip, wager, try-again, feedback, drawer, shortcuts, stopwatch, notifications, retry round, summary, leave dialog. It embeds the Hub, Builder and Setup frames for the whole journey. |
| `Quiz Setup.dc.html` | Setup and the question-type picker dialog. |
| `Quiz Launcher 7.dc.html` | The Quiz Builder, including the 8.x practice-from-past-exams flow. |
| `Quick Reviews.dc.html`, `Study Hub v3.dc.html`, `Study Guide v2.dc.html`, `Knowledge Tree.dc.html`, `Settings v2.dc.html` | The pages around the session. |
| `SideNav.dc.html` | A **stand-in** so the frames looked like the app. **Not to be built** — use the repo's real `SideNav` / `ShellFrame` / `TopNav`. |
| `qtype-previews.js` | The animated previews in the type picker. |
| `assets/` | Fonts (Aleo, SUSE, IBM Plex Mono), 347 icons, illustrations, logo. |
| `reference/screenshots/` | 88 screenshots at 1440×900 with `index.json` (label + source per file), for visual diffing. |

**No Gummi font is in here**, and none may ever be added (`CLAUDE.md`: it is licensed to
saplinglearn.com only). The three families above are the app's own.

## Running it

These are DC documents: one HTML file holding many 1440×900 frames, fully interactive.

```bash
cd docs/design/quiz-v2-reference && python -m http.server 4173
# http://localhost:4173/Quiz%20Simulation.dc.html
# ?screen=start   — Session start
# ?screen=resume  — mid-session at question 5, 4:12 elapsed
# Page files: add #<frame-id>, e.g. Quiz%20Setup.dc.html#s-types
```

The dark panel on the right of the Simulation is a **reviewer simulator**: it forces
outcomes, jumps between questions and screens, and fast-forwards the stopwatch. Along
with the coach-mark pills and the stand-in sidebar, it is **never built**.

## Which document wins

- **Screens, layout, copy, motion, question-type UI** — this folder. Where a screenshot
  and the source disagree, the source wins, and motion only shows in the running
  prototype.
- **Product, backend and learning decisions** — `docs/design/quiz-v2.md` (owner-approved
  2026-12-03) and the hard rules in `docs/design/quiz-v2-handoff.md`: XP, mastery,
  evidence, the data model, models, dictation, flags, commits.

Sample content is sample content. BIO 201, Meiosis, Maya Ellis, "Lecture 7, slide 9",
Midterm 2 and every question in the prototype are fixtures. In production all of it
comes from the student's own courses, documents and learner model. Never hard-code a
fixture into production code; use them for tests, Storybook and visual comparison.
