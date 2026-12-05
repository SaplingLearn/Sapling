# Graph Mode design files

These are the Claude Design canvas for Graph Mode, copied as published on
2026-12-05. The live canvas is the Design artifact "Sapling Graph Mode".

| File | Board | Use it for |
|---|---|---|
| `Main.dc.html` | Graph Mode, live prototype | The source of truth for Graph Mode's look and behaviour: the map, status tiles, lens panels, concept card, route, trace, what-if, Clov and the toolbar. Its dashboard view only stands in for the real dashboard; build that from the app (`components/dashboard/`), never from this file |
| `Signals.dc.html` | Signals | What each status means and the data behind it. The handoff's signals section (4.2) builds on it |
| `Voice.dc.html` | Clov in Graph Mode | Clov's states (speaking, tucked away, answering), its five kinds of note and its rules. The handoff's Clov section (4.3) builds on it. "Voice" means Clov's tone, not speech |
| `canvas.json` | — | Where the boards sit on the canvas |

Things to know:

- **They don't run on their own.** These are Design-canvas templates: `{{…}}`
  placeholders and `sc-for`/`sc-if` tags, filled in by the Design runtime,
  which is not in the repo. Read them for layout, sizes, colours, copy and
  rules. Each board's logic is in the `<script type="text/x-dc">` block at
  the end.
- **The app wins where they differ.** The status vocabulary comes from Study
  (see `../graph-mode.md`). Some prototype statuses (Mix-up, Stuck, Resting)
  wait on backend data, as the handoff explains.
- **Clov's rules come with the design.** Section 4.3 of the handoff builds
  Clov as the live tutor; keep `Voice.dc.html`'s rules. In particular, in
  Graph Mode Clov's tools only read, and only answers the student submits
  change mastery.
- **Fonts:** Aleo and SUSE, from Google Fonts. No licensed font is used.
- **To refresh this copy:** publish the canvas, then copy its `project/`
  files here unchanged.
