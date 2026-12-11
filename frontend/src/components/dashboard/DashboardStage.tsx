"use client";

import React from "react";
import { KnowledgeGraph, useGraphColorMode } from "../graph/KnowledgeGraph";
import { useGraphSize } from "../graph/useGraphSize";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { useStageConcepts } from "./useStageConcepts";
import { BAR_BUTTON, StageSearch } from "./StageSearch";
import { ConceptCard } from "./ConceptCard";
import { cardMastery } from "../graph/concept/conceptModel";
import { useConceptHistory, type ConceptHistory } from "../graph/concept/useConceptActions";
import { useCardFacts } from "./useCardFacts";
import { graphModeHref, rememberDashboardOrigin, takeExitFocus } from "@/lib/graphMode/href";
import { arriveOnDashboard, returnFrame, startCrossing } from "@/lib/graphMode/handoff";
import { rememberGraph } from "@/lib/graph/lastGraph";
import { useActiveSemester } from "@/lib/useActiveSemester";
import { cn } from "@/lib/cn";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFlag } from "@/context/FlagsContext";
import { MASTERY_PALETTE, TIER_OPACITY, type MasteryTier } from "@/lib/graph/nodeStyle";
import { graphUsesSkill, tierWord } from "@/lib/levels";
import { ConceptCapNote } from "../concepts/ConceptCapNote";

/** Whether the panels are showing, remembered on this device. */
export const PANELS_STORAGE_KEY = "sapling_dashboard_panels";

function readShown(): boolean {
  try {
    return window.localStorage.getItem(PANELS_STORAGE_KEY) !== "hidden";
  } catch {
    return true;
  }
}

/**
 * Shown by default (and always at first, `alwaysAtFirst`, for the landing
 * page's recording: StageRecording). The stage mounts only once the dashboard's data is in
 * (a skeleton comes first, also on the server), so the stored choice can be
 * read as the state starts, with no first frame in the wrong place.
 */
function usePanelsShown(alwaysAtFirst: boolean): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = React.useState(() => alwaysAtFirst || readShown());
  const set = (next: boolean) => {
    setShown(next);
    try {
      window.localStorage.setItem(PANELS_STORAGE_KEY, next ? "shown" : "hidden");
    } catch {
      // Private mode or storage off: the choice lasts this visit only.
    }
  };
  return [shown, set];
}

/** How long the cards take to leave: `--dur` (tokens.css). They stay in the
 *  page that long, fading and sliding right, then unmount. */
export const PANELS_EXIT_MS = 220;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * The cards' show/hide, animated both ways. `shown` is the choice (it moves
 * the graph at once); `mounted` keeps the cards in the page while they fade
 * out. `animateIn` is set only by a click, so a page that opens with the
 * cards showing does not play their entrance.
 */
function usePanels(alwaysAtFirst: boolean) {
  const [shown, setShown] = usePanelsShown(alwaysAtFirst);
  const [mounted, setMounted] = React.useState(shown);
  const [animateIn, setAnimateIn] = React.useState(false);
  const exitTimer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(exitTimer.current), []);

  const toggle = () => {
    window.clearTimeout(exitTimer.current);
    if (shown) {
      setShown(false);
      if (prefersReducedMotion()) setMounted(false);
      else exitTimer.current = window.setTimeout(() => setMounted(false), PANELS_EXIT_MS);
    } else {
      setShown(true);
      setMounted(true);
      setAnimateIn(true);
    }
  };
  return { shown, mounted, animateIn, toggle };
}

/** The dashboard's course focus (`./useCourseFocus`). */
export type StageFocus = {
  keyHoverCourse: string | null;
  setKeyHoverCourse: (id: string | null) => void;
  graphHoverCourse: string | null;
  setGraphHoverCourse: (id: string | null) => void;
  zoomRequest: { courseId: string | null; seq: number } | null;
  zoomedCourse: string | null;
  zoomToCourse: (id: string) => void;
};

const TIERS: MasteryTier[] = ["mastered", "learning", "struggling", "unexplored"];

/**
 * How far the graph draws past its lane, so it reaches every edge of the
 * stage, shown or hidden: the lane is 104px down (top-26), 80px up
 * (bottom-20) and 408px in from the right (right-102), and hiding the cards
 * moves it 204px right (translate-x-51). The stage clips what is past it.
 */
export const STAGE_BLEED = { top: 104, right: 408, bottom: 80, left: 204 };

/**
 * The stage as the landing page's recording plays it (landing-v5
 * reel/DashboardRecording), on a sample student: the cards' history is the
 * sample's own (nothing is fetched), each card is drawn inside the
 * recording's frame (`cardContainer`, so it scales with the picture and
 * stays out of reach), a card's study action goes where the recording says
 * (`navigate`), the words sit on the stage with no frosted glass behind
 * them, and this device's stored choices (the cards hidden,
 * the mastery colours) are not read, so every visitor sees the same page.
 */
export type StageRecording = {
  history: ConceptHistory;
  cardContainer: HTMLElement | null;
  /** Where a card's study action goes: the recording's own next screen,
   *  never the router. */
  navigate?: (href: string) => void;
};

/** The cards' quiz history and sessions: a recording's own sample, else the
 *  student's, fetched. */
function useStageHistory(userId: string | null | undefined, recording: StageRecording | undefined): ConceptHistory {
  const fetched = useConceptHistory(userId);
  return recording?.history ?? fetched;
}

/**
 * Frosted glass behind the text that sits on the graph: an oval of blur
 * round each line that builds up toward the words. Three layers stack: a
 * light blur over the whole oval, a stronger one over its middle, the
 * strongest just behind the words; each fades out softly, and each blurs
 * what the one before left, so the blur grows smoothly from nothing at the
 * rim to most at the centre (no plateau and drop, which reads as an edge).
 * Written out in full: Tailwind only builds classes it can read literally.
 */
const FROST_LAYERS = [
  "backdrop-blur-[3px] [mask-image:radial-gradient(closest-side,black_35%,transparent)]",
  "backdrop-blur-[7px] [mask-image:radial-gradient(closest-side,black_20%,transparent_78%)]",
  "backdrop-blur-[14px] [mask-image:radial-gradient(closest-side,black_10%,transparent_58%)]",
];

/** One oval, under all the text of its block (z -10 in the block's stacking
 *  context), so a blur never catches a word: the quote is its own layer while
 *  it slides in, so a blur hung on it would blur the greeting. `className`
 *  places it: centred on its line, 44px above and below it; it reaches 112px
 *  past the block's ends. */
function FrostOval({ className }: { className: string }) {
  return (
    <span aria-hidden="true" data-frost="" className={cn("pointer-events-none absolute -z-10 -inset-x-28", className)}>
      {FROST_LAYERS.map((layer) => (
        <span key={layer} className={cn("absolute inset-0", layer)} />
      ))}
    </span>
  );
}

/**
 * The dashboard as a graph stage (the desktop side-nav layout).
 *
 * The knowledge graph is the page, on a warm wash. The greeting sits at the
 * top-left; the actions and the streak, today's plan and courses cards stack
 * at the top-right; the concept count and the tier key sit at the
 * bottom-left. The key is also the switch for mastery colours: one press
 * colours the nodes (and the key's dots) by tier, shared with every graph.
 * A small bar in the bottom-right corner holds concept search, the
 * show/hide button for the three cards and the graph's zoom controls.
 *
 * Every concept has a card beside its node (ConceptCard): hovering peeks
 * it, clicking opens it in place, with the actions and history.
 *
 * The graph is laid out and fitted in its lane, but draws (and pans) past
 * it to every edge of the stage, behind the greeting, the key and the cards;
 * the greeting and the key sit on frosted glass so they stay legible.
 *
 * The graph keeps one size whatever the cards do: it is laid out in the lane
 * left of them, and when they hide, the lane glides right by half their
 * column (a translate, so nothing is laid out again), which puts the graph
 * in the middle of the page. The cards fade and slide out as it goes, and
 * back in when they return.
 */
export function DashboardStage({
  hero,
  actions,
  suggest,
  panels,
  nodes,
  edges,
  highlightId,
  focus,
  conceptCount,
  courseCount,
  userId,
  reload,
  focusNodeId,
  recording,
}: {
  hero: React.ReactNode;
  actions: React.ReactNode;
  suggest: React.ReactNode;
  /** The Today column, in its `stage` variant. */
  panels: React.ReactNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  highlightId: string | undefined;
  focus: StageFocus;
  conceptCount: number;
  courseCount: number;
  userId: string | null | undefined;
  /** Re-read the dashboard (a concept added or deleted from a card). */
  reload: () => Promise<unknown> | void;
  /** `?node=<id>`: open that concept's card. */
  focusNodeId: string | null;
  recording?: StageRecording;
}) {
  const { shown, mounted, animateIn, toggle } = usePanels(!!recording);
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 720, h: 420 });
  // Where the graph renders its zoom controls (GraphZoomControls).
  const [zoomSlot, setZoomSlot] = React.useState<HTMLDivElement | null>(null);
  const { setGraphHoverCourse, zoomRequest, zoomedCourse } = focus;
  // On a skill graph (the learning loop on) the key names the ladder's levels.
  const skillWords = graphUsesSkill(nodes);
  // Hovering a node peeks its card beside it; a click opens that card (not
  // straight to /learn: Learn this is one press away there).
  const concepts = useStageConcepts({ nodes, edges, focusNodeId });
  const history = useStageHistory(userId, recording);
  // Status, Needed first and Unlocks on the card, as Graph Mode reads them
  // (graph_mode on only: off, the card is as it was).
  const factsFor = useCardFacts(nodes, edges);
  const toggleLabel = shown ? "Hide panels" : "Show panels";
  const [storedMode, setColorMode] = useGraphColorMode();
  const colorMode = recording ? "course" : storedMode;
  // A recording has no frosted glass: its frame leans in 3D as it arrives,
  // and there Chrome draws a masked backdrop blur as a hard-edged box that
  // also picks up the sidebar's green. The sample's graph never runs under
  // the words, so nothing is lost.
  const frost = !recording;
  const mastery = colorMode === "mastery";
  // Back from Graph Mode's Exit, the cards return as they left (build spec
  // "The transition"). Any other arrival: nothing happens here.
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => (stageRef.current ? arriveOnDashboard(stageRef.current) : undefined), []);
  // Back from that Exit, the graph opens where the morph lands: as it was
  // drawn at the click, not reframed. Read once, at mount (null otherwise).
  const [openOn] = React.useState(returnFrame);

  return (
    <div
      ref={stageRef}
      data-testid="dashboard-stage"
      className="relative flex-1 min-h-150 overflow-hidden [background:var(--surface-stage)]"
    >
      {/* The graph's lane: below the greeting, above the label, left of the
          cards' column (360px, 24px in from the edge, 24px apart: 408px).
          With the cards hidden it moves right by half of that, to the centre.
          Tailwind v4's translate-x-* sets `translate`, not `transform`, so
          that is the property the transition names. */}
      <div
        ref={laneRef}
        data-testid="dashboard-stage-graph"
        data-centered={shown ? undefined : ""}
        className={cn(
          "absolute top-26 bottom-20 left-0 right-102 motion-safe:[transition:translate_var(--dur-slow)_var(--ease)]",
          !shown && "translate-x-51",
        )}
      >
        {size && (
          <KnowledgeGraph
            legible
            bare
            nodes={concepts.graph.nodes}
            edges={concepts.graph.edges}
            width={size.w}
            height={size.h}
            highlightId={concepts.selected?.id ?? highlightId}
            onNodeClick={concepts.setSelected}
            onNodeHover={concepts.hover}
            tooltip={false}
            focusCourseId={zoomedCourse}
            onHoverCourse={setGraphHoverCourse}
            zoomRequest={zoomRequest}
            zoomControlsSlot={zoomSlot}
            colorMode={colorMode}
            bleed={STAGE_BLEED}
            openOn={openOn}
          />
        )}
      </div>

      {/* The lines' places come from renderHeroBlock: the greeting 6–54px,
          the quote 62–84px. */}
      <div data-testid="dashboard-stage-hero" className="absolute left-10 top-8.5 max-w-150 isolate">
        {frost && <FrostOval className="-top-9.5 h-34" />}
        {frost && <FrostOval className="top-4.5 h-27.5" />}
        {hero}
      </div>


      {concepts.card && (
        <ConceptCard
          key={concepts.card.node.id}
          node={concepts.card.node}
          state={concepts.card.state}
          mastery={cardMastery(concepts.card.node, nodes)}
          facts={factsFor(concepts.card.node.id)}
          userId={userId}
          reload={reload}
          onClose={() => concepts.setSelected(null)}
          history={history}
          container={recording?.cardContainer}
          navigate={recording?.navigate}
        />
      )}

      {/* How much the graph holds, and the tier key: how solid a node is per
          tier, or, pressed, each tier's mastery colour. The key is the
          switch: at rest it reads as a plain key; hovered or focused it
          becomes a pill, so it reads as something to press. */}
      <section aria-label="Your knowledge graph" className="absolute left-10 bottom-7 isolate flex flex-col gap-2.5 pointer-events-none">
        {/* The size line is 0–24px, the key 34–62px. */}
        {frost && <FrostOval className="-top-11 h-28" />}
        {frost && <FrostOval className="-top-2.5 h-29" />}
        <p className="m-0 h-serif text-[20px] leading-[1.2]">
          {`${conceptCount} ${conceptCount === 1 ? "concept" : "concepts"} across ${courseCount} ${courseCount === 1 ? "course" : "courses"}`}
        </p>
        <button
          type="button"
          data-testid="dashboard-stage-key"
          aria-pressed={mastery}
          aria-label="Mastery colors"
          title={mastery ? "Back to course colors" : "Color nodes by mastery"}
          onClick={() => setColorMode(mastery ? "course" : "mastery")}
          className="pointer-events-auto self-start -ml-2 flex items-center py-1 px-2 rounded-md border border-transparent bg-transparent cursor-pointer text-sm font-medium text-text-dim hover:bg-bg-panel hover:border-border focus-visible:bg-bg-panel focus-visible:border-border motion-safe:[transition:background-color_var(--dur-fast)_var(--ease),border-color_var(--dur-fast)_var(--ease)]"
        >
          <span data-testid="dashboard-stage-tiers" className="flex gap-4">
            {TIERS.map((t) => (
              <span key={t} data-tier={t} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-[9px] h-[9px] rounded-full bg-text motion-safe:[transition:background-color_var(--dur)_var(--ease),opacity_var(--dur)_var(--ease)]"
                  style={mastery ? { background: MASTERY_PALETTE[t] } : { opacity: TIER_OPACITY[t] }}
                />
                {tierWord(t, skillWords)}
              </span>
            ))}
          </span>
        </button>
        {/* Under the key, so the frosted ovals keep their places over the
            two lines above. A course over the cap draws only some of its
            concepts (./stageCap): this says so, and Show all draws the rest. */}
        <ConceptCapNote {...concepts.cap} className="pointer-events-auto" testId="dashboard-stage-cap" />
      </section>

      {/* Top-right: the actions, then the cards. The column ends above the
          bottom bar, and scrolls inside itself on a
          short screen. Leaving, the cards stay in the page (inert) while they
          fade and slide right; returning, they slide back in. */}
      <div className="absolute top-7.5 right-6 bottom-16 w-90 flex flex-col gap-4">
        <div className="flex justify-end shrink-0">{actions}</div>
        {suggest}
        {mounted && (
          <div
            id="dashboard-stage-panels"
            data-testid="dashboard-stage-panels"
            data-state={shown ? "open" : "closing"}
            inert={!shown}
            className={cn(
              "min-h-0 overflow-y-auto motion-safe:[transition:opacity_var(--dur)_var(--ease),translate_var(--dur)_var(--ease)]",
              animateIn && "motion-safe:starting:opacity-0 motion-safe:starting:translate-x-6",
              !shown && "opacity-0 translate-x-6 pointer-events-none",
            )}
          >
            {panels}
          </div>
        )}
      </div>

      {/* Bottom-right: one bar, its right edge on the cards column's:
          search (it grows leftward), the cards' button, then the graph's
          zoom controls. */}
      <div
        data-testid="dashboard-stage-bar"
        className="absolute right-6 bottom-4.5 flex items-center gap-0.5 bg-bg-panel border border-border rounded-md shadow-md p-0.75"
      >
        <StageSearch nodes={nodes} query={concepts.query} onQuery={concepts.setQuery} onOpen={concepts.setSelected} />
        <span aria-hidden="true" className="w-px h-4 mx-0.5 bg-border" />
        <button
          type="button"
          data-testid="dashboard-panels-toggle"
          aria-pressed={shown}
          aria-controls="dashboard-stage-panels"
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={toggle}
          className={cn(BAR_BUTTON, "aria-pressed:bg-bg-subtle")}
        >
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M15 4v16" />
          </svg>
        </button>
        {/* The landing page's recording plays a sample student: no crossing
            over, and its graph is not remembered for Graph Mode. */}
        <GraphModeLink node={concepts.selected?.id ?? null} q={concepts.query} nodes={nodes} edges={edges} colorMode={colorMode} off={!!recording} />
        <span aria-hidden="true" className="w-px h-4 mx-0.5 bg-border" />
        <div ref={setZoomSlot} />
      </div>
    </div>
  );
}

/**
 * Switches to Graph Mode (flag `graph_mode`); this graph keeps its own view.
 *
 * The link carries what the student is looking at — the open card, the term
 * and the search — so the map opens on it rather than on nothing
 * (docs/design/graph-mode-spec.html, "The transition"). The colour mode needs no param:
 * both graphs read it from `GRAPH_COLOR_STORAGE_KEY`.
 */
function GraphModeLink({ node, q, nodes, edges, colorMode, off }: {
  node: string | null;
  q: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  colorMode: string;
  /** The landing page's recording: no link, and nothing remembered. */
  off: boolean;
}) {
  const [semester] = useActiveSemester();
  const router = useRouter();
  // Graph Mode draws this graph while its own load is in flight, so crossing
  // over never shows an empty map. Kept beside the link that crosses over.
  React.useEffect(() => {
    if (!off) rememberGraph({ nodes, edges, semester });
  }, [nodes, edges, semester, off]);
  const href = graphModeHref({ node, semester, q });
  const on = useFlag("graph_mode") === "on";
  // Back from Graph Mode's Exit, focus returns to this link: going in, the
  // shell turned inert under the map and the link lost it.
  const linkRef = React.useRef<HTMLAnchorElement | null>(null);
  React.useEffect(() => {
    if (on && !off && takeExitFocus()) linkRef.current?.focus({ preventScroll: true });
  }, [on, off]);
  /** The cards leave and the graph stays (build spec "The transition"); the
   *  page changes once they are gone. A new-tab click is the browser's. */
  // The page change waiting on the cards' leave; dropped if the link unmounts first.
  const crossTimer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(crossTimer.current), []);
  const cross = (e: React.MouseEvent<HTMLAnchorElement>) => {
    rememberDashboardOrigin(window.location.pathname + window.location.search);
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    const wait = startCrossing(e.currentTarget, { semester, node, q, colorMode });
    window.clearTimeout(crossTimer.current);
    crossTimer.current = window.setTimeout(() => router.push(href), wait);
  };
  if (!on || off) return null;
  return (
    <Link
      ref={linkRef}
      href={href}
      // Fetched ahead, so the page changes mid-transition with no loading screen.
      prefetch
      // Exit can then go back to this entry instead of pushing a new one.
      // It must be the URL we are actually on, which is what `router.back()`
      // would return to — NOT `dashboardHref(node)`: the open card lives in
      // component state, not in the dashboard's URL, so the entry behind us
      // usually carries no `?node=` at all.
      onClick={cross}
      data-testid="dashboard-graph-mode"
      aria-label="Open Graph Mode"
      title="Graph Mode"
      className={cn(BAR_BUTTON, "inline-flex items-center w-auto gap-1 px-1.5 text-xs font-medium no-underline")}
    >
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
      </svg>
      Graph Mode
    </Link>
  );
}
