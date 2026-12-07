# Design diff scripts

Node scripts (ESM, Playwright library API, no test runner) that put numbers and
pictures next to the quiz v2 prototype so the real app can be compared with it.
Run them from `frontend/`.

| Script | What it is for | Needs |
| --- | --- | --- |
| `capture-prototype.mjs` | Captures the PROTOTYPE (`docs/design/quiz-v2-reference/Quiz Simulation.dc.html`) as reference screenshots plus measured styles, one pair per state. | Nothing running: it serves the reference folder itself. |
| `pair.mjs` | Puts the app's screenshot of a state beside the prototype's, as one picture per state in `out/pairs/`. | `capture-prototype.mjs` and `e2e/quiz-v2-design.spec.ts` to have run. |
| `record-motion.mjs` | Records one fixed sequence in the PROTOTYPE with its own timers running (a right answer, Continue, a wrong answer, Try again, the three things that open over a question), and writes `out/motion/index.html`, which plays it beside the app's recording of the same sequence. | Nothing running for the prototype half. The app half is the video `QUIZ_V2_REPORT=1 npx playwright test e2e/quiz-v2-report.spec.ts` leaves behind; that spec also writes every session state at 1366x768, 1536x864 and 1920x1080 to `out/sizes/`. |
| `measure.mjs` | Reads named boxes in the design and in the app and prints the differences. | The design served on `DESIGN_URL` (default `:4173`) and the app. |
| `sizes.mjs` | "How big is this, really?" for the question screen of the app, printed beside the design's own target. | The app. |
| `shot.mjs` | One screenshot of the app's question screen at 1440x900. | The app. |

## Capturing the prototype

```
node e2e/design/capture-prototype.mjs                      # every state, ~10 min
node e2e/design/capture-prototype.mjs --only session-mc    # ids that start with this
node e2e/design/capture-prototype.mjs --only session-sort-wrong --out /tmp/proto
```

It starts a static server on an ephemeral `127.0.0.1` port, drives the simulator,
and shuts the server down. The only external requests the prototype makes are
React and ReactDOM 18.3.1 from unpkg; the first run saves them in
`<out>/_cache/` and every later run answers them from there.

Output, default `e2e/design/out/prototype/` (git-ignored through the `out` rule in
`frontend/.gitignore`):

- `<id>.png`: the 1440x900 stage only, not the reviewer panel.
- `<id>.json`: for named parts (header, leave button, progress bar, chip row,
  prompt, every answer control of the type, hint/skip/check keys, wager pill
  and buttons, verdict banner, footer ...) the box relative to the stage and
  the computed font, colour, background, border (per side), radius, padding,
  margin, gap, shadow, opacity, width, height. Parts the state does not show
  are listed under `absent`.
- `manifest.json`: every state with how it was reached and the source lines it
  comes from, the states the simulator cannot show (with the reason), the
  external requests seen, and any flow that failed (with a `_failed-*.png`).

State ids are stable kebab-case: `session-<type>-<default|answered|correct|wrong-try-again|wrong|hint-1>`
for the 28 questions (26 types plus the multi-select `mc-multi` and the ranking
`order-rank`), `start-*`, `loading-step-0..4`, `retry-*`, `summary-*`, `frame-*`,
and overlays such as `session-leave-dialog`, `session-shortcuts`,
`session-study-guide-drawer`, `session-time-up-notification`.

### The 1708x924 rule

The prototype draws its 1440x900 stage scaled by
`min((innerWidth - 244 - 24) / 1440, (innerHeight - 24) / 900)`; the 244px is the
reviewer panel. The scale is exactly 1 only in a 1708x924 window, at any other
size every pixel in the stage is off by that factor. The script opens 1708x924 at
device scale factor 1 and stops if the stage's computed scale is not 1. Open the
prototype by hand at the same size if you want to compare with it.

### Determinism

Math.random is seeded. The stopwatch (a 1 s interval) and the generation steps
(1.4 s) do not tick on their own: the harness ticks them, so every state reads
0:00 unless a flow ticks it. The simulator's one-shot timers for Check latency,
the dialogue reply, the predict lock-in and toast auto-close are held until the
flow releases them. Finite CSS animations are awaited, looping ones are parked at
t=0. The XP counters run in real time and are waited out. Each flow starts with
the panel's Restart, so a state does not depend on the one captured before it.

### Known wrinkle

In a full run a question's `default` state can still carry the previous
question's hint float (the "−2 XP" beside the Hint key, and a `floatXp` part):
the simulator clears it on a 1.2 s timer the harness is holding. Capturing that
one id with `--only` does not have it. It changes the footer's text and adds one
part; no measured style of any other part differs.
