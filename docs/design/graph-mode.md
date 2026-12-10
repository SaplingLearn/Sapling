# Graph Mode — what is built

Graph Mode is the knowledge graph as a full-screen map you can ask questions
of. It covers every course at once, and each tool uses the prerequisite links
between concepts, which no single course page can do.

- **Build spec (read first):** [`graph-mode-spec.html`](graph-mode-spec.html),
  one self-contained page with the target screens, icons, motion, rules,
  backend plan, connections and tests. Its screenshots are also image files in
  [`graph-mode-screens/`](graph-mode-screens/README.md), one per feature. It replaces the old handoff and the
  copied Design boards. Where this file and the spec differ on what to build
  next, the spec wins; this file records what is built today.
- **Playable prototype:** [`graph-mode-prototype/`](graph-mode-prototype/README.md),
  the Design canvas itself, offline. Play it (`node docs/design/graph-mode-prototype/shoot.cjs --serve`)
  and screenshot any state at any window size; it is exact for look and motion.
- **Built in:** [PR #995](https://github.com/SaplingLearn/Sapling/pull/995)
  (branch `graph-mode/pr1-transition`), following the spec's build order.
- **The dashboard at rest does not change.** The transition into Graph Mode (the
  dashboard's graph morphing into the map) and Graph Mode itself are what change.
- **Route:** `/dashboard/graph` (`frontend/src/app/(shell)/dashboard/graph/page.tsx`).
- **Flag:** `graph_mode` (`off` | `on`, client-visible, default off), declared in
  `backend/services/feature_flags.py`. The kill switch is
  `SAPLING_FLAG_GRAPH_MODE`, shared in `.railway/railway.ts`.
  - With the flag on, a **Graph Mode** button appears on the dashboard graph's
    bottom bar.
  - With the flag off, the button is hidden and the route redirects to `/dashboard`.
- **Unchanged:** the home-screen graph. Its design, simulation and zoom stay as
  they are. Graph Mode is a separate screen that you switch into: it fills the
  whole browser window (the side nav fades out with the dashboard's cards and
  comes back on Exit), and it opens showing the whole map.

## Status icons: one system with Study

The map icons are not a new vocabulary. They are the Study page's concept
states, plus three that are derived from data the Study page already reads,
using the Study page's own rules. The code imports these from
`components/study/studyModel.ts`, so the two screens cannot drift apart.

| Icon | Name on screen | Rule | Shared source | On the map |
|---|---|---|---|---|
| thorn | **Getting started** | Skill under 30% (tier `struggling`) | `TIER`, `stLabel("review", true)`, `TC.review` (`--state-struggle`) | yes |
| wilt | **Fading** | Studied, and last seen at least `REVIEW_AFTER_DAYS` (7) days ago. Also any concept that slips before the exam picked in the By exam day lens. | `REVIEW_AFTER_DAYS` and `daysSinceStudied`, the same stale rule as Quick Reviews and the topic checklist's *Needs review* | yes |
| grow | **Growing** | `week_delta` ≥ 0.08 | The Study band's "+N% this week" (`week_delta`) | yes |
| sprout | **Ready** | Not started, and every prerequisite is Proficient (the Study page's "no gap") | `gapFor` rule; coloured like Roadmap's *Unlocks* tag (`--info`) | yes |
| leaf | **Proficient** | Skill 80% and up (tier `mastered`) | `stLabel`/`TC` | key and hover only |
| bud | **Developing** | Skill 30% to 79% (tier `learning`) | `stLabel`/`TC` | key and hover only |
| seed | **Not started** | No graded answer yet (tier `unexplored`), with a gap | `stLabel`/`TC` | key and hover only |

- **One measure with the dashboard (owner, 2026-12-07).** The map is read on
  the learner model's `skill`, exactly as the dashboard draws it
  (`lib/levels.ts::applySkill`; the server's twin is
  `services/graph_mode/skill.py::apply_skill` over `aget_graph(skill=True)`):
  the same number, the same 30% / 80% cuts and the ladder's words. The spec's
  45% / 75% cut-offs and the names Struggling / Learning / Mastered are gone
  with the stored-score tiers main deleted; "Mastered" is main's badge
  (`skill_mastered`), never a level. `MASTERED` (routes, what-if, ready) is
  `BAND_DEVELOP_MAX` (0.8).
- **Priority:** the first match wins, in this order: Getting started > Fading >
  Growing > Proficient > Developing > Ready > Not started.
- **Why only four tiles:** Proficient, Developing and Not started already show in the
  node's fill. Only the four statuses that ask for something get a tile, so the
  map stays readable.
- **Sizes by name.** The prototype's sizes, times and shadows are not written
  into class names (main's hardcode ratchet, `docs/frontend-design-tokens.md`).
  A value on the app's scales uses the scale (`px-3.25`, `rounded-md`,
  `duration-400`, `ease-(--ease-out)`); one with no step there is a `--gm-*`
  token in `styles/tokens.css` (`--gm-fs-note`, `--gm-stroke`,
  `--gm-shadow-*`, `--gm-text-halo-*`); a pulse's own delay or period is set
  beside its use (`[--gm-wait:.9s] [animation-delay:var(--gm-wait)]`). Every
  rewrite computes to the same pixels as the prototype's number.
- **An empty Key row** (a status no concept has) is disabled the app's way:
  its words go to `--ink-400`. The prototype fades the whole row to 45%;
  main forbids fading a disabled control (`styles/disabled.test.ts`).
- **The Key is one column (owner, 2026-12-07).** The prototype lists its
  statuses two to a row; "Getting started" and "Developing" do not fit there
  beside their counts, so each status has its own line and the Map panel is
  about 84px taller on its Key tab.
- **Concept card:** hovering or clicking a concept shows the same card as the
  home graph (see [The concept card](#the-concept-card-both-graphs)). Its
  status line is the tile plus "{status} · Studied {when}", and under it the
  Roadmap's relation words and colours, **Needed first** (`--warn`) and
  **Unlocks** (`--info`).
- **Tests:** `lib/graphMode/graphMode.test.ts` checks that the four base
  statuses carry `ST_LABEL`/`TC` exactly.

**Signals.** Mix-up, Stuck and Resting (spec 7.4) are worked out per student
on the server (`services/graph_mode/signals.py`) and sent on each concept.
Their words, tile colours and glyphs are in Study's vocabulary
(`studyModel.ts`: `SIGNAL_LABEL`, `SIGNAL_COLOR`, `SIGNAL_GLYPH`). Today they
show as a concept's small label on the map and in Clov's lines; their own
tiles are "shown later" in the spec, and the Study page does not show them.
Mix-up fires on the same wrong option on the same question in two or more
attempts. The spec's other half ("the same common mistake recorded twice") is
not built: `quiz_context` keeps common mistakes as one free-text list the
model rewrites, which cannot be counted (owner decision, 2026-12-07).

## What is built

Every status, count, route, trace, what-if, slip and bridge comes from the
server: the screen makes ONE read, `GET /api/graph-mode/{user}/map`, and draws
it. The browser keeps layout, motion and copy.

| Feature | Where | Data |
|---|---|---|
| The map: tilted ground, course washes, hand-drawn blobs, far-zoom labels, pan, wheel zoom about the cursor, fly-to, minimap | `GraphModeCanvas.tsx`, `GraphModeBackdrop.tsx`, `useStage.ts`, `lib/graphMode/camera.ts`, `look.ts`, `shape.ts` | The house layout (`layout.ts`), fixed places |
| Four panels 20px from the window's corners, the same size at every screen size, leaning with the pointer (still under reduced motion), each compressing to one line | `Cockpit.tsx`, `LensPanels.tsx`, `MapPanel.tsx`, `ClovPanel.tsx` | — |
| Status tiles and their motion (rings, motes, halos), small labels, pulses along links at rest | `GraphModeCanvas.tsx` (`NodeMotion`), `GraphModeOverlay.tsx`, `scene.ts`, `pulses.ts` | `stage`, `signals` on each concept |
| **Lenses.** Ready now (opens lit), By exam day (pick an exam; now → then bars; slipping concepts drawn as Fading), Bridges (the same idea in two courses; hover draws the arc) | `LensPanels.tsx` | `lenses`, `exams`, `bridges` in the map |
| **Map and Key.** The minimap moves the view; the Key lights one status | `MapPanel.tsx` | `constants.key_order` |
| **Route here**, **What's under this?**, **What if I master this?** on the concept card and the toolbar's wand; the route and what-if bars | `useMapTools.ts`, `GraphModeToolbar.tsx`, `lines.ts` | `POST /route`, `/trace`, `/what-if` |
| **Plan these** stores what is pretended; Ready now then tags it "In your plan" | `useGraphMode.ts::planThese` | `POST /plan` → `study_plan_items` |
| **Circle to quiz** (lasso, 2 to 6 concepts, behind `quiz_multi_concept`): opens quiz v2 on the circled concepts, back to Graph Mode | `GraphModeOverlay.tsx`, the lasso bar, `lib/graphMode/href.ts::graphModeQuizHref` | `/quiz?concepts=…&start=1` (quiz v2's `POST /api/quiz/v2/sessions`) |
| **Clov** is the tutor: a fixed line per action (dots, then typed), chips, "Another tip", and a question box whose answer streams in. A typed question opens a "just ask" chat on the loop tutor (`origin: "just_ask"`), and every turn carries `graph_context`: the server checks the ids are the student's and adds the map as one context block (`services/tutor/map_context.py::map_block`). Read-only: the loop tutor's two read tools, no tool of Clov's own (owner, 2026-12-07), no artifact step, and a just-ask chat grades nothing. Voice controls under `voice_tutor`; no question box under `hide_tutor` | `ClovPanel.tsx`, `useClovChat.ts`, `messages.ts` | `/api/learn/loop/start-session/stream`, `/api/learn/loop/chat/stream` |
| Search with `/`, zoom, fit, hide panels, compress all, the Course / Mastery colour switch (shared with the dashboard), Exit | `GraphModeToolbar.tsx` | — |
| **The transition.** The dashboard's own drawing is carried over and morphs into the map: every concept travels from where the dashboard drew it, the two looks cross-fade, the cards and side nav fade. Exit plays it backwards. A direct link, a resized window or reduced motion fades instead | `lib/graphMode/transition.ts` (pure maths), `handoff.ts`, `useMorph.ts`, `DashboardStage.tsx` (`GraphModeLink`, `arriveOnDashboard`) | `lib/graph/lastGraph.ts` |

**Backend** (`backend/services/graph_mode/`, routes in `routes/graph_mode.py`,
all behind the flag and one per-student budget):

- `model`, `status`, `paths`, `forecast`, `exams`, `lenses`, `signals`: pure
  modules, pinned by `tests/test_graph_mode_*.py` and the shared fixtures in
  `tests/fixtures/graph_mode/`.
- `map`: the one assembled payload. A private conditional GET that
  revalidates on every read, because the screen re-reads it straight after
  the student's own change.
- `plan`: `study_plan_items`; an item is done once its concept is studied
  after it was added.
- `bridges` + `jobs`: stored rows in `concept_bridges` (🔒 `why`), written only
  by the `concept_bridges` agent through the `graph.bridges.refresh` job.
  Nothing matches concepts by name. With `jobs_queue` off nothing is found and
  the lens says "None found yet".
- `usage`: the `graph_mode.*` events. `POST /events` is how the browser
  reports the three that happen only there (opened, a lens picked, a lasso
  sent to a quiz): an enum and bounded counts, never a name, an id or text.

**Code map (frontend)**

- `frontend/src/lib/graphMode/`: `types` (the map's shape), `mapModel`,
  `scene` (what is lit), `look` (how each node is drawn), `lines`, `camera`,
  `shape`, `pulses`, `messages` (Clov's copy), `transition` + `handoff`,
  `api`, `href`. `model`, `status` and `facts` remain for one reader: the
  dashboard's concept card, which is drawn from `/api/graph`.
- `frontend/src/components/graphMode/`: `GraphModeScreen` (flag gate, load,
  the portal over the shell), `useGraphModeData`, `useGraphMode` (state),
  `useStage` (the one frame loop), `useLooks`, `useMapTools`, `useMorph`,
  `useClovChat`, and the panels above.
- **Edits outside Graph Mode:**
  - `studyModel.ts` exports `TIER`, `REVIEW_AFTER_DAYS`, `daysSinceStudied`
    and the signal vocabulary. The Study page is unchanged.
  - `ConceptCard.tsx` takes `facts`, `returnPath`, `tools` and `keepClear`,
    and hides Learn this under `hide_tutor` and Quick quiz under `hide_quiz`.
  - `DashboardStage.tsx`: the Graph Mode link starts the crossing, and the
    stage plays the return. At rest the dashboard is pixel-identical.
  - The quiz takes `concepts=` (one quiz over several concepts) and labels a
    return to `/dashboard/graph` "Graph Mode".
  - The tutor takes `graph_context` and answers it read-only
    (`services/tutor/map_context.py`).

## The concept card (both graphs)

The home graph and Graph Mode show one card, `components/dashboard/ConceptCard.tsx`.
It keeps the staging card's layout and adds the new design's status:

1. **Head** (the same on peek and open): course dot and name, close, title,
   mastery bar and %.
2. **Status line:** the status tile, then "{status} · Studied {when}", e.g.
   "Fading · Studied 25 days ago". The words are Study's (`STAGES`, built on
   `stLabel(st, true)`), so Getting started, Developing, Proficient and Not
   started read the same everywhere. Fading, Growing and Ready come from the rules in the table above.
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
**Not started** (or **Ready** when its prerequisites are proficient), and a
studied concept can read **Fading** or **Growing**, the same as Study.

## Connections checked

| Connection | Status |
|---|---|
| `/dashboard/graph` behind sign-in and onboarding | Covered by the middleware's `/dashboard` prefix (`SHELL_PREFIXES`), which also makes flags load there |
| Graph Mode button on the dashboard | Only with `graph_mode` on; the route sends everyone else to `/dashboard` |
| The map | `GET /api/graph-mode/{user}/map`: behind `graph_mode` only, no `hide_*` gate |
| Card history | `GET /api/quiz/attempts` is exempt under `hide_quiz`; `/api/learn/sessions` is not gated on the API |
| Card add / delete | `/api/graph` node add/delete; the map re-reads without losing the view |
| Learn this, Clov's Start/Review chips, Clov's question box | Left out under `hide_tutor` |
| Quick quiz, Circle to quiz | `buildQuizHref` with `return=/dashboard/graph…`; left out under `hide_quiz`; the quiz's back button reads "Graph Mode" |
| Flags | `graph_mode` and `quiz_multi_concept` in `REGISTRY`; `graph_mode`'s kill switch is shared in `.railway/railway.ts` |

## Caveats

- **Forecast** (`services/graph_mode/forecast.py`): a power-law forgetting
  estimate built from mastery and last-studied date. It drives only the By
  exam day lens. The copy says "slips" and never quotes a precise recall figure.
- **An exam covers the concepts the app links it to**: the checklist's
  `assessment_concepts` (`services/assessment_links.py`, the map the Study
  hub, the calendar and the Tutor read), or the whole course where that names
  none; the lens then says "Covers all of <course>."
- **Route minutes are a rough rule:** `(0.8 − mastery) × 40 + 5`, rounded to
  5-minute steps, at least 5.
- **Signal thresholds are starting points** (named constants in `signals.py`).
- **A lasso quiz's start card** reads "One quiz on N concepts" with the names
  under it; the in-quiz header and results still name the first concept
  (owner decision, 2026-12-07).

## Turning it on

Admin → Flags → `graph_mode`: set the default to `on`, or target users or roles
first. `quiz_multi_concept` adds the lasso. Bridges need `jobs_queue` on and a
worker running.

## Verified

- **Backend:** `tests/test_graph_mode_*.py` (model, status, paths, forecast,
  exams, lenses, signals, plan, bridges and their job, map, routes, tools),
  `test_tutor_graph_mode.py`,
  `test_concept_bridges_agent.py`.
- **Frontend unit:** `lib/graphMode/*.test.ts` (camera, drawing, shape,
  transition, href, the dashboard card's statuses),
  `components/graphMode/GraphModeScreen.test.tsx` and `NodeMotion.test.tsx`.
- **E2E:** `frontend/e2e/graph-mode.spec.ts`: the lenses, Route here,
  What if → Plan these → the stored plan item, the Key, Clov's streamed reply
  and Exit; the colour switch; the panels at six screen sizes; the transition
  stepped frame by frame on the stage's test clock
  (`window.__graphModeClock`, test builds only); reduced motion and a direct
  link.
