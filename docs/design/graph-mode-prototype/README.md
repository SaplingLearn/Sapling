# Graph Mode prototype (playable)

The Claude Design canvas for Graph Mode, as published on 2026-12-05, so you can **play it** while
building. It runs offline: React, ReactDOM, Babel and both fonts are in `_runtime/`.

What to build, and every rule, is in `../graph-mode-spec.html`. That one file also carries this whole
folder: open it in a browser and press **Play** in its "The prototype" section (it plays offline,
straight from the file), or download this folder as a .zip from there. This folder is the exact source for
**look and motion**: sizes, spacing, colours, icons, timings, easing and what moves when (spec Rule 2
and Rule 4). It never decides words, status names, rules, data, or anything on the dashboard.

## Play it

The pages don't work over `file://`. `shoot.cjs` serves the folder itself:

```bash
node docs/design/graph-mode-prototype/shoot.cjs --serve
# open http://127.0.0.1:8931/Main-any-size.dc.html (a browser, or Playwright)
```

To screenshot 14 states, reached with real mouse and keyboard input, at any window size:

```bash
node docs/design/graph-mode-prototype/shoot.cjs --size 1440x900 --size 1920x1080 --out /tmp/proto
```

The states are: opening (Ready now), a Ready now row hovered, By exam day, Bridges, a bridge arc,
back to Ready now, a concept hovered, a concept clicked (Clov talks about it), far zoom, Fit, the
Key tab, search, search closed, and a lasso. Take the same states in your build at the same size,
and compare them.

Playwright comes from the environment or from `frontend/node_modules` (`@playwright/test`).

## Files

| File | What it is |
|---|---|
| `Main-any-size.dc.html` | **Use this one.** Graph Mode filling the browser window at any size, and opening straight into Graph Mode. At 1440×900 it is identical to `Main.dc.html`. At other sizes it shows the spec's "Screen sizes" layout. |
| `Main.dc.html` | The original board, fixed at 1440×900. It opens on a stand-in dashboard (don't build that). Press **Hide panels** (bottom right) to play the transition into Graph Mode, and **Show panels** to play it back. |
| `Signals.dc.html` | The signals board: each signal's rule, motion and data (spec 7.4). |
| `Voice.dc.html` | Clov's board: its states, its five kinds of note and its rules (spec 7.5). "Voice" means Clov's tone, not speech. |
| `canvas.json` | Where the boards sit on the canvas. |
| `support.js` | The Design runtime that renders `.dc.html` files. Unchanged. |
| `shoot.cjs` | Serves the folder and screenshots the states (above). |
| `bundle_into_spec.py` | Puts this folder, every screenshot and both fonts into `../graph-mode-spec.html`, so the spec is one self-contained file. |
| `_runtime/` | React 18.3.1, ReactDOM and Babel standalone 7.29.0 (with their licence notices); `offline.js`, which points the runtime at them; and `fonts/`: Aleo and SUSE (SIL Open Font License, `OFL-*.txt`), latin and latin-ext. |

## How these files differ from the published canvas

`Main.dc.html`, `Signals.dc.html` and `Voice.dc.html` each differ from the canvas in two lines:

- They load `./_runtime/offline.js` before `support.js`, so React and Babel come from `_runtime/` instead of unpkg.
- They load the fonts from `./_runtime/fonts/fonts.css` instead of Google Fonts.

`Main-any-size.dc.html` is `Main.dc.html` plus the changes below. They are the spec's "Screen sizes" rule, and the same changes your build needs:

1. The root fills the window (`100vw × 100vh`) instead of 1440×900.
2. The world layer, the map overlay, Clov's ring layer and the screen-space SVG stay 1440×900 and are centred in the window, at `left: ox; top: oy`. Here `off()` returns `ox = (window width − 1440) / 2` and `oy = (window height − 900) / 2`.
3. `local(e)` (pointer → stage) subtracts that offset. This covers zoom about the cursor, pan, drag, lasso and clicks.
4. The line from a panel row to the map subtracts the offset.
5. The minimap's rectangle outlines the whole window: corners `(−ox, −oy)` and `(1440 + ox, 900 + oy)`.
6. The pointer tilt is normalised to half the window, not to 720×450.
7. The background specks are placed as fractions of the window, and land on the same spots at 1440×900.
8. The cockpit has a box for each corner (top left, top right, bottom left, bottom right, bottom centre). Each box is 1440×900 and pinned to its corner, with `perspective: 1500px` and its origin at `720px 450px`. So every panel leans, and looks, exactly as at 1440×900. A single shared vanishing point would make panels up to 5% wider on wide screens.
9. `opensIn` defaults to "Graph Mode".

At 1440×900 every offset is 0, so it draws exactly what `Main.dc.html` draws.

## Driving it

- Concepts are buttons named after the concept, for example `[aria-label^="Mathematical Induction"]`.
- Lens rows carry `data-row`. The toolbar is `[aria-label="Map tools"]`, and its buttons have labels: `Zoom out`, `Zoom in`, `See the whole map`, `Search concepts`, `Circle concepts to quiz together`, `What if I mastered…`.
- Lens names are text: `Ready now`, `By exam day`, `Bridges`.
- Real mouse moves, clicks, drags and the wheel all work.
- While the page boots, the console shows a few `<path> attribute d: … "{{…}}"` errors. The browser reads the template before the runtime fills it in; they are harmless.

## Don't build from here

These things are in the prototype but are not part of the build (spec section 3):

- The stand-in dashboard (greeting, Today column, the "Hide the panels" pill).
- The flying clover (`bud`).
- The `sheen`, `edge` and `spot` effects.
- The week replay and the Dusk theme.
- The prototype's own hover card. The app uses the shared ConceptCard.
- The prototype's status names and sample data.

Words, statuses and numbers come from Study and the server.

## Refreshing this copy

1. Publish the canvas, then copy its `project/` files here.
2. Apply the two-line offline change to each board again.
3. Apply the any-size changes above to `Main-any-size.dc.html` again.
4. Re-run `shoot.cjs` at 1440×900 and check it still matches the `target-*` shots in `../graph-mode-screens/`.
5. Run `python3 docs/design/graph-mode-prototype/bundle_into_spec.py` so the spec carries the new files.
