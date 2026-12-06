# Graph Mode screenshots

Used by `../graph-mode-spec.html` (section 1, "Every state, step by step"). `00a` is the real dashboard: it does not change at rest, and it is frame 0 of the transition into Graph Mode. `00b` is Graph Mode as built today. The `target-*` shots are the design prototype played through each feature: build to these. Words, statuses and rules come from the spec, not from the pictures.

| File | Shows | Build | Ignore |
|---|---|---|---|
| `00a-dashboard-unchanged.jpg` | The real dashboard. Unchanged at rest (Rule 1). Its Graph Mode button starts the transition: this graph morphs into Graph Mode's map. | U20, M37 (frame 0) |  |
| `00b-graph-mode-today.jpg` | Graph Mode as built today: the starting point. | U1–U19 change it to the target shots below |  |
| `target-01-open-ready-now.jpg` | Opening state: 55% zoom, Ready now open, lens result top right, Map with Map/Key tabs bottom left, Clov bottom right, toolbar bottom centre, hub badges, dotted ground and ring. | U1–U4, U6–U8, U12, U13, M1, M2, M12 |  |
| `target-02-ready-row-points-at-map.jpg` | Pointing at a Ready now row: Clov's dashed ring lands on that concept and the dotted line runs from the row to it. | M31, M32, M36 |  |
| `target-03-clov-typing.jpg` | Just after picking a lens: Clov's typing dots, the camera flying to the exam course. | M10, M33 |  |
| `target-04-by-exam-day.jpg` | By exam day: exam chips, "in 12 days", the three concepts that slip most with now → then bars, the exam course lit and the rest faded, concepts shrunk to their exam-day size with "36% → 26% by Dec 15" labels. | U9, M22, M24 |  |
| `target-05-bridges.jpg` | Bridges: the list, both ends of the strongest bridge lit with the arc, "same idea" pill and end pills. | U10, M26 |  |
| `target-06-bridge-arc.jpg` | Pointing at a bridge row draws that bridge's arc. | U10, M26 |  |
| `target-07-no-lens-signals-and-pulses.jpg` | No lens open: every concept at full strength, status tiles on the map, signal labels beside concepts. | U5, U17, M24, M25 |  |
| `target-08-zoomed-in-labels.jpg` | Zoomed in (about 95%): full blobs, concept names, status tiles and on-map labels. | U5, M16, M17, M24 |  |
| `target-09-hover-needs-and-unlocks.jpg` | Hovering a concept: the links down to what it needs and up to what it unlocks are coloured, the rest dims. | M18, M19 | The prototype's hover card: build the shared ConceptCard instead (U19). |
| `target-10-concept-clov-message.jpg` | Clicking a concept: Clov circles it and says its line, with chips (Study this, Why am I stuck?, What if I master this?). | U11, M31–M33, 7.5 | The hover card. |
| `target-11-trace.jpg` | "Why am I stuck?": the trace from where you're stuck down to where the gap starts, with on-map labels. | M28, M24, 7.3 | The hover card. |
| `target-12-route.jpg` | Route here: the road, numbered pins and the route bar above the toolbar (stops and minutes, Start, Clear the route). | M27, U18, 7.3 |  |
| `target-13-what-if-bar.jpg` | What if (wand): the bar "What if you mastered… Nothing is saved." and Clov's instructions. | U18, M29 |  |
| `target-14-what-if-opens.jpg` | Two concepts pretend-mastered: ringed, picks listed in the bar, Plan these and Done, course averages in Clov. | U18, M23, M29, 7.7 |  |
| `target-15-key-tab.jpg` | Map panel on its Key tab: each status tile, name and count. | U12 |  |
| `target-16-key-filter-fading.jpg` | Key → Fading: only Fading concepts lit; Clov explains. | U12, M18 |  |
| `target-17-mastery-colours.jpg` | Colour switch on Mastery: concepts in mastery colours, legend changes. | U14, M13 |  |
| `target-18-far-zoom-dots.jpg` | Far zoom (about 38%): concepts are dots, only course names show. | U5, M16 |  |
| `target-19-lasso-on.jpg` | Circle to quiz on: the toast "Draw a loop around the concepts you want to quiz together". | U16, M6, M30 |  |
| `target-20-circled-quiz-bar.jpg` | After circling: the circled concepts ringed, the quiz bar ("10 concepts circled · Mixed quiz") and Clov's line. | U16, M23, M30, 7.8 | The hover card. The quiz is 2–6 concepts in the app (7.8). |
| `target-21-all-compressed.jpg` | Compress all: every panel in its one-line form, Clov tucked away. | U1, M4 | The hover card. |
| `target-22-search.jpg` | Search (/): the field in the toolbar with matching concepts above it. | U13, 7.3 |  |

## `sizes/`: other desktop sizes

The prototype's any-size copy (`../graph-mode-prototype/Main-any-size.dc.html`) at other window sizes. Panels keep their size and stay pinned to their corners; the map fills the window (spec "Screen sizes"). Make more with `shoot.cjs --size WxH`.

| File | Shows |
|---|---|
| `sizes/1280x720-a-open.jpg` | The smallest supported size, opening state. |
| `sizes/1280x720-b-by-exam-day.jpg` | 1280×720 with the tallest lens result: 6px above Clov. |
| `sizes/1280x720-c-bridge-arc.jpg` | 1280×720, a bridge arc. |
| `sizes/1280x720-d-concept-clov.jpg` | 1280×720, a concept clicked, Clov talking about it. |
| `sizes/1366x768-a-open.jpg` | 1366×768, opening state. |
| `sizes/1536x864-a-open.jpg` | 1536×864, opening state. |
| `sizes/1920x1080-a-open.jpg` | 1920×1080, opening state: more map around the clusters, same panels. |
| `sizes/1920x1080-b-by-exam-day.jpg` | 1920×1080, By exam day. |
| `sizes/1920x1080-c-bridge-arc.jpg` | 1920×1080, a bridge arc. |
| `sizes/1920x1080-d-concept-clov.jpg` | 1920×1080, a concept clicked. |
| `sizes/2560x1440-a-open.jpg` | 2560×1440, opening state. |

## `transition/`: dashboard ↔ Graph Mode

The prototype's transition at 1440×900, frame by frame (spec "The transition", M37). `in-before` is just before the click, `in-NNNNms` is that many milliseconds after pressing the Graph Mode switch, and `out-NNNNms` is after pressing it again to go back. **Build:** the motion. **Ignore:** the stand-in dashboard's cards and graph. In the app the transition starts from the real dashboard (`00a`) and its own graph.


## `boards/`: the other boards, whole

| File | What it shows |
|---|---|
| `boards/board-main-dashboard-standin.jpg` | `Main.dc.html` as it opens: the prototype's stand-in dashboard. Don't build it (spec section 3); the real dashboard is `00a`. |
| `boards/board-signals.jpg` | The Signals board (spec 7.4). Its "What the build needs" box is older than the spec: the week digest and replay are not built. |
| `boards/board-clov-voice.jpg` | Clov's board (spec 7.5): states, five kinds of note, rules. |

All of these, every file in this folder, are also inside `../graph-mode-spec.html` (Appendix C).
