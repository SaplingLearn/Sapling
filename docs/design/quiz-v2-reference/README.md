# Quiz v2 visual reference

The exported "Sapling Quiz Design Handoff" project. The new quiz must look exactly like these pages;
where this export and `docs/design/quiz-v2.md` disagree on **look**, the export wins, and where they
disagree on **behaviour**, the spec wins (spec header, "Reference UI").

## Viewing

Serve this folder and open a page; the files are plain HTML and do not work over `file://`:

```bash
cd docs/design/quiz-v2-reference && npx http-server -p 8899 -c-1 .
# then open http://127.0.0.1:8899/Quiz%20Simulation.dc.html
```

Build every screen against the reference at **1440×900** (spec §10.2).

## The pages

| File | What it is |
|---|---|
| `Quiz Simulation.dc.html` | The full clickable flow: Study hub → Builder → Setup → preview → loading → all 28 question frames → retry → summary. **Primary reference.** Its right-hand simulator panel jumps to any question or screen and forces a Check outcome. |
| `Quiz Setup.dc.html` | Setup screen, and the three ways into a quiz (hub, study guide, "add to quiz" pill). |
| `Quiz Launcher 7.dc.html` | Quiz Builder: shelves, the selection tray's "Set up quiz", Practice from your files. |
| `Quiz Session.dc.html` | Session preview, loading with rotating tips, summary frames. |
| `Quiz Shell.dc.html` | The question chrome on its own: progress, stopwatch, XP chip, wager bar, hints, skip. |
| `Quiz Retry Round.dc.html` | Retry intro (reasons, the review-queue line) and the retry round. |
| `Quiz Components 7.1-7.3` … `7.16-7.18` | Each question type in every state (empty, in progress, correct, partial, wrong, couldn't check). The per-type source of truth. |
| `Quiz Component Library.dc.html` | Shared parts: chips, meters, buttons, cards. |
| `Sapling Quiz - All Screens.dc.html` | Every frame on one page, for scanning. |
| `Quiz Prototype 2.dc.html`, `Quiz Start Compare.dc.html` | Earlier explorations kept for the reasoning; not the target. |
| `Study Hub v3.dc.html` | Study hub including the "Resume quiz" card and Up next. |
| `Knowledge Tree.dc.html`, `Quick Reviews.dc.html`, `Study Guide v2.dc.html`, `SideNav.dc.html`, `Settings v2.dc.html` | The surrounding surfaces a quiz hands off to. |
| `DESIGN-HANDOFF.md` | The designer's own notes for the export. |

## The scripts

| File | What it is |
|---|---|
| `support.js` | The runtime that renders the `.dc.html` files. |
| `qtype-previews.js` | Animated "how to answer" previews for every type — ported to React in `components/quizV2/previews/` (plan Phase 3 step 4). |
| `quiz-kit.js` | Shared UI primitives the pages build on. |
| `quiz-data-4.js`, `quiz-data-5.js` | The 28 simulation questions. They are the fixtures the function-mode handlers return (spec §6.6). |
| `sapling-graph.js`, `sapling-path.js` | The concept blob shapes used on the tiles. |
| `_runtime/` | React, ReactDOM and Babel for offline viewing. The export's precompiled `_runtime/files/` (19 MB) is left out: every page renders without it. |

## What was left out of the export

`uploads/` (pasted screenshots), `archive/` (superseded iterations), `reference/repo-gallery/` and the
`frontend/` snapshot of repo code — none of them is the design target, and together they are ~18 MB.
The originals are in the owner's export of the artifact.
