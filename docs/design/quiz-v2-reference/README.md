# Quiz v2 visual reference

The new quiz must look exactly like the "Sapling Quiz Design Handoff" artifact on claude.ai.
Put its exported files in this folder so Claude Code (and reviewers) can open them locally.

## How to export

1. Open the artifact: https://claude.ai/artifact/AapmXuMtvxfgkpDSSpfhiR
2. Use the artifact's download/export option and save the whole project.
3. Copy these files from its `project/` folder into this folder, keeping the names:

| File | What it is |
|---|---|
| `Quiz Simulation.dc.html` | The full clickable flow: Study hub → Builder → Setup → preview → loading → all question types → retry → summary. **Primary reference.** |
| `Quiz Setup.dc.html` | Setup screen: concept tiles, presets, question-type picker with hover previews. |
| `Quiz Launcher 7.dc.html` | Quiz Builder: shelves, selection tray ("Set up quiz"), Practice from your files. |
| `Quiz Session.dc.html` | Session preview, loading (with tips), summary frames. |
| `Study Hub v3.dc.html` | Study hub incl. the "Resume quiz" card. |
| `qtype-previews.js` | Animated "how to answer" previews for every type (port to React). |
| `sapling-graph.js` | Concept blob shapes used on the tiles. |
| `support.js` | Runtime that renders the `.dc.html` files (needed to open them in a browser). |
| `assets/` | Icons and fonts the pages load. |

To view a page locally, serve the folder (e.g. `npx serve .`) and open the `.dc.html` file.
The simulator panel on the right of `Quiz Simulation.dc.html` jumps to any question or screen.
