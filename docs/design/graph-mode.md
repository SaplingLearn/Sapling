# Graph Mode — handoff

Graph Mode is the knowledge graph as a full-screen map you can ask questions
of. It covers every course at once, and each tool uses the prerequisite links
between concepts, which no single course page can do.

- **Design source:** the Design canvas "Sapling Graph Mode" (its Play view).
  A copy of all its boards is in [`graph-mode/`](graph-mode/README.md): the
  live prototype (`Main.dc.html`), Signals and Clov. They are Design-canvas
  templates, kept for reference rather than to run.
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
- **Concept card:** hovering or clicking a concept shows the same card as the
  home graph (see [The concept card](#the-concept-card-both-graphs)). Its
  status line is the tile plus "{status} · Studied {when}", and under it the
  Roadmap's relation words and colours, **Needed first** (`--warn`) and
  **Unlocks** (`--info`).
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
| Hover neighbourhood: Needed first in warn, Unlocks in info | Canvas | Prerequisite and builds_on edges |
| **Concept card** on hover (peek) and click (open): the home graph's card plus the map tools | `GraphModeCard` in `GraphModeScreen.tsx`, `CardMapTools` | `lib/graphMode/facts.ts` |
| **Lens panels** (top left: Lenses; top right: what the open lens found, with "in N days" for an exam and "same idea, two courses" for Bridges). Graph Mode opens on Ready now with both panels up and the map unfaded; picking a lens lights what it found. Each panel compresses to one line and opens again | `LensPanel`, `LensDetail`, `SizeButton` | — |
| **Lens: Ready now.** The top 3 unblocked concepts, ranked by how much they unlock | `LensDetail` | `model.ready` |
| **Lens: By exam day.** Pick an exam to see the 3 concepts that slip most before it (now → then bar, hatched loss) | `ExamRows` | Calendar `/api/calendar/all` (`/upcoming` stops at 20 items), read with the backend's `is_exam_strict` rule; forecast in `forecast.ts` |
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
- **Edits outside Graph Mode:**
  - `studyModel.ts` now exports `TIER`, `REVIEW_AFTER_DAYS` and
    `daysSinceStudied`. Quick Reviews uses them with unchanged behaviour.
  - `lib/data.ts` `apiToGraphNode` now carries `week_delta`.
  - `ConceptCard.tsx` takes `facts`, `returnPath` and `tools`, and hides
    Learn this under `hide_tutor` and Quick quiz under `hide_quiz`. `DashboardStage.tsx` and `ConceptGraph.tsx`
    pass `facts`.
  - `lib/quiz/exits.ts` labels a return to `/dashboard/graph` "Graph Mode".

## The concept card (both graphs)

The home graph and Graph Mode show one card, `components/dashboard/ConceptCard.tsx`.
It keeps the staging card's layout and adds the new design's status:

1. **Head** (the same on peek and open): course dot and name, close, title,
   mastery bar and %.
2. **Status line:** the status tile, then "{status} · Studied {when}", e.g.
   "Fading · Studied 25 days ago". The words are Study's (`STAGES`, built on
   `ST_LABEL`), so Struggling, Learning, Mastered and Not Started read the same
   everywhere. Fading, Growing and Ready come from the rules in the table above.
   Hovering the line shows the one-sentence reason.
3. **Needed first N · Unlocks N**, only the sides that are non-zero.
4. **Open only:** Learn this (primary) and Quick quiz. Each is left out while
   its page is hidden (`hide_tutor`, `hide_quiz`), as the Study hub leaves
   Quiz out; with Learn this gone, Quick quiz becomes the primary.
5. **Graph Mode only:** "On the map": Route here, What's under this?, What if
   I master this?, each shown only when it has an answer. Choosing one closes
   the card so the map shows it, and Clov explains.
6. Recent quizzes, sessions, + Add related concept, Delete. These are unchanged.

A quiz started from the card comes back to where it started, with the card
open: `/dashboard?node=` on the home graph, `/dashboard/graph?node=` in Graph
Mode (its back button reads "Graph Mode"). A delete or add in Graph Mode
re-reads the map without resetting the view.

### Updating the home knowledge graph

This is already done in this branch; follow the same steps for any new
surface that draws concepts with cards.

1. **Draw nodes the card can find.** Each concept's element needs
   `data-testid="graph-node"` and `data-node-id={id}`, and its dot
   `data-testid="graph-node-circle"`, inside a container whose `data-testid`
   is passed to the card as `scope`. The home graphs already do this
   (`dashboard-stage`, and each `ConceptGraph` scope). Graph Mode uses
   `graph-mode`.
2. **Build the facts once per graph and pass them in:**
   ```tsx
   const factsFor = React.useMemo(() => factsReader(nodes, edges), [nodes, edges]);
   <ConceptCard ... facts={factsFor(card.node.id)} />
   ```
   `DashboardStage.tsx` and `ConceptGraph.tsx` do this. A course root gets
   `null` and reads "Course · Average mastery" as before. Leaving `facts` out
   falls back to the server tier word, with no tile and no counts.
3. **Optional props:** `returnPath` (where a quiz comes back to; defaults to
   the dashboard) and `tools` (extra actions under Learn this and Quick quiz).
4. **Check it:** `ConceptCard.test.tsx` covers the status line and counts, and
   `GraphModeScreen.test.tsx` covers the Graph Mode card. Existing E2E
   journeys keep their testids (`stage-concept-card`,
   `stage-concept-card-quizzes`, `stage-concept-delete`, `graph-add-concept`).
   They now also see `stage-concept-card-status` and `stage-concept-card-links`.

The home card's status changed in one visible way: "Unexplored" now reads
**Not Started** (or **Ready** when its prerequisites are mastered), and a
studied concept can read **Fading** or **Growing**, the same as Study.

## Connections checked

| Connection | Status |
|---|---|
| `/dashboard/graph` behind sign-in and onboarding | Covered by the middleware's `/dashboard` prefix (`SHELL_PREFIXES`), which also makes flags load there |
| Graph Mode button on the dashboard | Only with `graph_mode` on; the route sends everyone else to `/dashboard` |
| Graph, courses | `/api/graph`, `/api/courses`: no `hide_*` gate |
| Calendar for By exam day | `GET /api/calendar/all/{id}` stays callable under `hide_calendar` (`NAV_FEATURE_API` exempts it); a failure only empties that lens |
| Card history | `GET /api/quiz/attempts` is exempt under `hide_quiz`; `/api/learn/sessions` is not gated on the API |
| Card add / delete | `/api/graph` node add/delete; the map re-reads without losing the view |
| Learn this, Clov's Start/Review chips | `learnHrefForNode`; left out under `hide_tutor` |
| Quick quiz | `buildQuizHref` with `return=/dashboard/graph?node=…`; left out under `hide_quiz`; the quiz's back button reads "Graph Mode" and lands with the card open |
| Flag | `graph_mode` in `REGISTRY`, kill switch shared in `.railway/railway.ts` |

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

The build plan for all of this, and for the dashboard ↔ Graph Mode hand-off, is
[`graph-mode-handoff.md`](graph-mode-handoff.md).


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
