# Graph Mode — handoff

Graph Mode is the knowledge graph as a full-screen map you can ask questions
of. It covers every course at once, and each tool uses the prerequisite links
between concepts, which no single course page can do.

- **Design source:** the Design canvas "Graph Mode" (its Play view). A frozen
  copy of the prototype is in [`graph-mode/prototype.dc.html`](graph-mode/prototype.dc.html).
  It is a Design-canvas template, kept for reference rather than to run.
- **Route:** `/dashboard/graph` (`frontend/src/app/(shell)/dashboard/graph/page.tsx`).
- **Flag:** `graph_mode` (`off` | `on`, client-visible, default off), declared in
  `backend/services/feature_flags.py`. The kill switch is
  `SAPLING_FLAG_GRAPH_MODE`, shared in `.railway/railway.ts`.
  - With the flag on, a **Graph Mode** button appears on the dashboard graph's
    bottom bar.
  - With the flag off, the button is hidden and the route redirects to `/dashboard`.
- **Unchanged:** the home-screen graph. Its design, simulation and zoom stay as
  they are. Graph Mode is a separate screen that you switch into, and it opens
  showing the whole map.

## Status icons: one system with Study

The map icons are not a new vocabulary. They are the Study page's concept
states, plus three that are derived from data the Study page already reads,
using the Study page's own rules. The code imports these from
`components/study/studyModel.ts`, so the two screens cannot drift apart.

| Icon | Name on screen | Rule | Shared source | On the map |
|---|---|---|---|---|
| thorn | **Struggling** | Server tier `struggling` | `TIER`, `ST_LABEL.review`, `TC.review` (`--state-struggle`) | yes |
| wilt | **Fading** | Studied, and last seen at least `REVIEW_AFTER_DAYS` (7) days ago. Also any concept that slips before the exam picked in the By exam day lens. | `REVIEW_AFTER_DAYS` and `daysSinceStudied`, the same stale rule as Quick Reviews and the topic checklist's *Needs review* | yes |
| grow | **Growing** | `week_delta` ≥ 0.08 | The Study band's "+N% this week" (`week_delta`) | yes |
| sprout | **Ready** | Not Started, and every prerequisite is Mastered (the Study page's "no gap") | `gapFor` rule; coloured like Roadmap's *Unlocks* tag (`--info`) | yes |
| leaf | **Mastered** | Server tier `mastered` | `ST_LABEL`/`TC` | key and hover only |
| bud | **Learning** | Server tier `learning` | `ST_LABEL`/`TC` | key and hover only |
| seed | **Not Started** | Server tier `unexplored`, with a gap | `ST_LABEL`/`TC` | key and hover only |

- **Priority:** the first match wins, in this order: Struggling > Fading >
  Growing > Mastered > Learning > Ready > Not Started.
- **Why only four tiles:** Mastered, Learning and Not Started already show in the
  node's fill. Only the four statuses that ask for something get a tile, so the
  map stays readable.
- **Hover card:** it uses the Roadmap's relation words and colours,
  **Needed First** (`--warn`) and **Unlocks** (`--info`). The status line reads
  "{status} · N%", the same as a Roadmap tile.
- **Tests:** `lib/graphMode/graphMode.test.ts` checks that the four base
  statuses carry `ST_LABEL`/`TC` exactly.

Three statuses from the prototype are **not built**, because no per-student
data exists for them:

- **Mix-up:** the same wrong idea twice.
- **Stuck:** many tries and no run of three.
- **Resting:** a plateau.

Misconceptions currently exist only as class-level aggregates for quiz prompts
(`course_context_service`). See Phase 2.

## What is built (Phase 1, frontend only)

| Feature | Where | Data |
|---|---|---|
| Full-screen map, pan (drag), wheel zoom, zoom ±, whole-map fit | `GraphModeCanvas.tsx`, `layout.ts` | The house layout (`planRadial`), read once as fixed positions |
| Status tiles on the rim of each concept, in screen pixels | `GraphModeCanvas.tsx` `Overlay`, `StatusTile.tsx` | `lib/graphMode/status.ts` |
| Key: pick a status to light up every concept wearing it, and Clov lists them | `GraphModePanels.tsx` `KeyPanel` | — |
| Hover neighbourhood: Needed First in warn, Unlocks in info, plus the hover card | Canvas + `HoverCard` | Prerequisite and builds_on edges |
| **Lens: Ready now.** The top 3 unblocked concepts, ranked by how much they unlock | `LensDetail` | `model.ready` |
| **Lens: By exam day.** Pick an exam to see the 3 concepts that slip most before it (now → then bar, hatched loss) | `ExamRows` | Calendar `/api/calendar/upcoming`, read with the backend's `is_exam_strict` rule; forecast in `forecast.ts` |
| **Lens: Bridges.** The same idea in two courses, strong side to weak side; hover draws the arc | `BridgeRows`, `BridgeArc` | Name match across courses (`bridges.ts`) |
| **Trace** ("What's under this?"): the weakest prerequisite chain down | `paths.ts::traceChain` | — |
| **Route** ("Route here"): numbered stops in build order, rough minutes, a road on the map | `paths.ts::routeTo`, route card | — |
| **What-if** (wand): pretend concepts are mastered and see what opens and how course averages move | `paths.ts::whatIf`, what-if card | — |
| Search with `/` | `GraphModeToolbar.tsx` | — |
| **Clov:** one short answer per action, with chips. A *Start/Review* chip opens Learn on that concept | `ClovPanel`, `lib/graphMode/messages.ts` | Fixed copy; the live tutor is one chip away |

**Code map**

- `frontend/src/lib/graphMode/` holds the pure logic, all unit-tested:
  - `model`: what a concept rests on and leads to, plus ready, down and the
    Study status
  - `status`, `forecast`, `paths`, `bridges`, `exams`, `messages`
- `frontend/src/components/graphMode/` holds the screen:
  - `GraphModeScreen` (flag gate + load), `useGraphModeData` (one load: graph,
    courses, calendar)
  - `useGraphMode` (state), `GraphModeCanvas`, `GraphModePanels`,
    `GraphModeToolbar`, `StatusTile`, `layout`
- **Edits outside Graph Mode:** `studyModel.ts` now exports `TIER`,
  `REVIEW_AFTER_DAYS` and `daysSinceStudied`. Quick Reviews uses them with
  unchanged behaviour. `lib/data.ts` `apiToGraphNode` now carries `week_delta`.

## Caveats

- **Forecast** (`forecast.ts`): a client-side power-law forgetting estimate built
  from mastery and last-studied date. It drives only the By exam day lens. The
  copy says "slips" and never quotes a precise recall figure.
- **Exams cover the whole course.** The calendar does not say which concepts a
  midterm covers.
- **Bridges match by name only.** "Binary" will not match "Two's Complement".
- **Route minutes are a rough rule:** `(0.8 − mastery) × 40 + 5`, rounded to
  5-minute steps, at least 5.

## Phase 2 (needs backend or more design)

1. **Stored bridges.** Add a `concept_bridges` table, or have the
   concept-edges agent emit cross-course `related` links with a one-line "why".
   `bridges.ts` already has a `why` field, and `bridgeSentence` prints it when
   present.
2. **Per-student signals** for Mix-up / Stuck / Resting. One option is
   `GET /api/graph/{user_id}/signals`, built from `node_mastery_events` and quiz
   responses: same wrong option twice, many attempts with no streak of three,
   many answers with little movement. Each needs a Study-page counterpart first
   so the vocabulary stays shared.
3. **Exam coverage:** link calendar exams to concepts. The topic checklist
   already links topics to `assessment_ids`, so reuse that.
4. **Server-side forecast** once review history (FSRS columns) is read. At that
   point Fading becomes "due" rather than "7 days".
5. **Lasso quiz:** circle concepts on the map to start a mixed quiz. This needs
   quiz generation to accept several concept ids.
6. **Live Clov:** stream the tutor into the Clov pane instead of fixed copy.
7. **What-if "Plan these":** add the picked concepts to the Study plan.
8. **Minimap, mobile layout, and an E2E journey** in `frontend/e2e/`.
   - The journey covers: open from dashboard, click a concept, route, what-if,
     key filter.

## Turning it on

Admin → Flags → `graph_mode`: set the default to `on`, or target users or roles
first. Nothing else is needed. Graph Mode reads the same graph, courses and
calendar endpoints the dashboard already calls, so it adds no API or migration.

## Verified

- **Frontend:**
  - unit and component tests: `lib/graphMode/graphMode.test.ts` and
    `components/graphMode/GraphModeScreen.test.tsx`, plus the study, dashboard
    and flashcards suites
  - typecheck, ESLint, and the complexity and max-lines ratchets
- **Backend:** `tests/test_railway_worker_env.py` and the flag tests.
- **Visual check:** rendered with sample data in Storybook (base map, hover
  card, Key → Fading, By exam day, Bridges hover, Ready now).
