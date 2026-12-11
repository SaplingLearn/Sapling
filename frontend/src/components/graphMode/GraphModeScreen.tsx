"use client";

/**
 * Graph Mode (docs/design/graph-mode-spec.html): the whole knowledge graph as
 * a map that fills the browser window, with four panels leaning in round it
 * and a toolbar along the bottom. Behind the `graph_mode` flag; a student
 * without it is sent back to the dashboard, whose own graph Graph Mode never
 * touches.
 *
 * The screen is a layer over the app shell (the side nav included), so the
 * world is the same 1440×900 stage at every window size: a bigger window
 * shows more map round it, never a bigger map.
 */
import React from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useFlag, useFlagMap } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";
import { learnHrefForNode } from "@/lib/data";
import { inPoly, rOf, type Pt } from "@/lib/graphMode/camera";
import type { HandOff } from "@/lib/graph/lastGraph";
import { dashboardLayer, enteredGraphMode, freshHandOff, handBack, leftGraphMode, moveDrawing } from "@/lib/graphMode/handoff";
import { fadeMs } from "@/lib/graphMode/transition";
import { reportEvent, type GraphContext } from "@/lib/graphMode/api";
import { graphModeHref, graphModeQuizHref } from "@/lib/graphMode/href";
import type { Action, Chip } from "@/lib/graphMode/messages";
import type { MapTool } from "@/lib/graphMode/types";
import { useActiveSemester } from "@/lib/useActiveSemester";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { ConceptCard } from "../dashboard/ConceptCard";
import { PEEK_DELAY_MS } from "../dashboard/useStageConcepts";
import { useConceptHistory } from "../graph/concept/useConceptActions";
import { ClovPanel } from "./ClovPanel";
import { GraphModeBackdrop } from "./GraphModeBackdrop";
import { GraphModeCanvas } from "./GraphModeCanvas";
import { GraphModeOverlay, GraphModePointer } from "./GraphModeOverlay";
import { GraphModeToolbar, Toast } from "./GraphModeToolbar";
import { LensPanel, LensResult } from "./LensPanels";
import { MapPanel } from "./MapPanel";
import type { ClovAbout } from "./useClovChat";
import { useGraphMode, type CameraCtx, type GraphModeState } from "./useGraphMode";
import { useGraphModeData, type GraphModeData } from "./useGraphModeData";
import { useLooks } from "./useLooks";
import { useMorph, type OnTravel } from "./useMorph";
import { inWorld, onScreen, useStage, type Stage } from "./useStage";

export const GRAPH_MODE_FLAG = "graph_mode";
/** The card's scope in the DOM: ConceptCard finds its node inside it. */
const SCOPE = "graph-mode";
/** What a pretend-mastered concept counts as until the server's constant arrives. */
const PRETEND = 0.8;
/** `graph_context` carries at most this many ids. */
const CONTEXT_MAX_IDS = 25;

/** Where a quiz from a Graph Mode card comes back to: this screen, with that
 *  concept's card open again (`lib/graphMode/href.ts`). */
export function graphModeConceptHref(conceptId?: string): string {
  return graphModeHref({ node: conceptId });
}

/** The hovered id once the pointer has rested on it (as the home graph peeks). */
function usePeek(hoverId: string | null): string | null {
  const [peek, setPeek] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!hoverId) return;
    const t = window.setTimeout(() => setPeek(hoverId), PEEK_DELAY_MS);
    return () => {
      window.clearTimeout(t);
      setPeek(null);
    };
  }, [hoverId]);
  return hoverId ? peek : null;
}

const CARD_TOOLS: { tool: MapTool; kind: "route" | "trace" | "whatif"; label: string }[] = [
  { tool: "route", kind: "route", label: "Route here" },
  { tool: "trace", kind: "trace", label: "What's under this?" },
  { tool: "what_if", kind: "whatif", label: "What if I master this?" },
];

/**
 * Graph Mode's own actions on a concept's card: each tool the server says
 * has an answer for this concept. Choosing one closes the card so the map
 * shows the answer, and Clov says it.
 */
function CardMapTools({ gm, id, onPick }: { gm: GraphModeState; id: string; onPick: () => void }) {
  const tools = gm.model.concepts.get(id)?.tools ?? [];
  const items = CARD_TOOLS.filter((t) => tools.includes(t.tool));
  if (!items.length) return null;
  return (
    <section aria-label="On the map" data-testid="graph-mode-card-tools">
      <h4 className="m-0 mb-1 label-micro">On the map</h4>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((it) => (
          <li key={it.kind}>
            <button data-testid={`graph-mode-card-tool-${it.tool}`}
              type="button"
              onClick={() => {
                onPick();
                gm.act({ kind: it.kind, id });
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-0 py-1 text-left text-sm hover:text-accent"
            >
              {it.label}
              <span className="text-text-muted"><Icon name="chev" size={12} /></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A concept's card: the home graph's ConceptCard (Learn this, Quick quiz,
 * recent quizzes, add and delete), with Graph Mode's map tools added. Click
 * opens it, hover peeks it; while What-if or the lasso is on, neither does.
 */
/** The card stays 20px in from the window, and above the toolbar (20 + 39 + 12). */
const CARD_CLEAR = { top: 20, right: 20, bottom: 71, left: 20 };

function GraphModeCard({ gm, data, reload }: { gm: GraphModeState; data: GraphModeData; reload: () => void }) {
  const { userId } = useUser();
  const history = useConceptHistory(userId);
  const peekId = usePeek(gm.hoverId);
  const quiet = gm.whatIfOn || gm.lassoOn;
  const openId = quiet ? null : gm.selectedId;
  const id = openId ?? (quiet ? null : peekId);
  const node = id ? data.nodes.find((n) => n.id === id && !n.is_subject_root) : undefined;
  const c = node && gm.model.concepts.get(node.id);
  if (!node || !c) return null;
  const close = () => gm.selectConcept(null);
  return (
    <ConceptCard
      key={node.id}
      scope={SCOPE}
      node={node}
      state={openId === node.id ? "open" : "peek"}
      mastery={node.mastery_score}
      facts={{ stage: gm.stages.get(c.id) ?? c.stage, needs: c.pre.length, unlocks: c.post.length }}
      userId={userId}
      reload={reload}
      onClose={close}
      history={history}
      returnPath={graphModeConceptHref}
      tools={<CardMapTools gm={gm} id={node.id} onPick={close} />}
      keepClear={CARD_CLEAR}
    />
  );
}

/** What Clov's next live turn is about, as ids the server can check (7.5). */
function clovAbout(gm: GraphModeState): ClovAbout | null {
  const first = (ids: readonly string[]) => gm.model.concepts.get(ids[0] ?? "");
  const cap = (ids: readonly string[]) => ids.slice(0, CONTEXT_MAX_IDS);
  const about = (context: GraphContext, c = first(context.target_id ? [context.target_id] : context.node_ids)): ClovAbout | null =>
    c ? { topic: c.name, courseId: c.courseId || undefined, context } : null;
  if (gm.tool.kind === "route") return about({ kind: "route", node_ids: cap(gm.tool.route.stops.map((c) => c.id)), target_id: gm.tool.route.to.id });
  if (gm.tool.kind === "trace") return about({ kind: "trace", node_ids: cap(gm.tool.chain.map((c) => c.id)), target_id: gm.tool.chain[0].id });
  if (gm.whatIf?.picked.length) return about({ kind: "what_if", node_ids: cap(gm.whatIf.picked.map((c) => c.id)) });
  if (gm.circled?.length) return about({ kind: "lasso", node_ids: cap(gm.circled) });
  const talk = (gm.clov.message.focus ?? []).filter((id) => gm.model.concepts.has(id));
  if (talk.length === 1) return about({ kind: "concept", node_ids: talk, target_id: talk[0] });
  if (talk.length) return about({ kind: "lens", node_ids: cap(talk) });
  if (gm.selectedId) return about({ kind: "concept", node_ids: [gm.selectedId], target_id: gm.selectedId });
  const lit = gm.ready.length ? gm.ready.map((c) => c.id) : [...gm.model.concepts.keys()];
  return about({ kind: "lens", node_ids: cap(lit) });
}

type MapProps = {
  data: GraphModeData;
  semester?: string;
  /** Re-read the map after a card adds or deletes a concept, or the plan changes. */
  reload?: () => void;
  /** Drawing the dashboard's last graph while this screen's own load runs.
   *  The shape of the map is real; the lenses, the tiles and the card wait
   *  for data this preview does not carry. */
  pending?: boolean;
  /** Arrived from the dashboard's button: its graph as drawn, to morph from. */
  handed?: HandOff | null;
  /** Where the dashboard's drawing is shown during the morph. */
  getMorphHost?: () => HTMLElement | null;
};

const noHost = () => null;

/** The camera, as the state hook asks for it: frame some concepts, or the whole map. */
function useCamera(gm: GraphModeState, stage: Stage, cameraRef: React.RefObject<CameraCtx | null>) {
  const { placed, model } = gm;
  const { frameOn, fit, getLive } = stage;
  React.useEffect(() => {
    cameraRef.current = {
      overview: fit,
      frame: (ids) => {
        const s = getLive().view.s;
        const items = ids.flatMap((id) => {
          const at = placed.pos.get(id);
          const c = model.concepts.get(id);
          return at ? [{ ...at, r: rOf(!c, c?.p ?? 0, s) }] : [];
        });
        frameOn(items);
      },
    };
  }, [cameraRef, placed, model, frameOn, fit, getLive]);
}

/** What a tool still being answered shows: the card closed, the answer on its way. */
const ASKING: Record<NonNullable<GraphModeState["asking"]>, string> = {
  route: "Finding your route…",
  trace: "Tracing what's under it…",
  whatif: "Working out what it opens…",
};

/**
 * Escape leaves Graph Mode when nothing is open. An open card, the search
 * and a field being typed in answer Escape themselves (the card closes); the
 * lasso or a tool on the map is put away first. A hover's peek is not open:
 * Escape leaves past it. Heard before the card's own listener, so a peek
 * cannot swallow it.
 */
const ESCAPE_OWNERS = '[data-testid="graph-mode-search"], [data-testid="stage-concept-card"], form, input, textarea, select, [contenteditable="true"]';

function useEscapeToExit(gm: GraphModeState, exit: () => void) {
  const latest = React.useRef({ gm, exit });
  React.useEffect(() => {
    latest.current = { gm, exit };
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.(ESCAPE_OWNERS)) return;
      if (document.querySelector('[data-testid="stage-concept-card"][data-card-state="open"]')) return;
      const { gm: g, exit: leave } = latest.current;
      e.preventDefault();
      if (g.lassoOn) return g.toggleLasso();
      if (g.tool.kind !== "none" || g.whatIfOn || g.circled?.length) return g.endTools();
      leave();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/** The map layers' fade during the morph, written each frame (never through React). */
function useLayerFade(onTravel: OnTravel) {
  const layers = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => onTravel((frame) => {
    const el = layers.current;
    if (!el) return;
    if (frame) el.style.opacity = frame.p.toFixed(3);
    else el.style.removeProperty("opacity");
  }), [onTravel]);
  return layers;
}

export function GraphModeMap({ data, semester = "", reload = () => {}, pending = false, handed = null, getMorphHost = noHost }: MapProps) {
  const router = useRouter();
  const { userId } = useUser();
  const reduced = usePrefersReducedMotion();
  const camera = React.useRef<CameraCtx | null>(null);
  const gm = useGraphMode(data, { userId, semester, pending, camera, reload });
  // Clov's Start/Review chips open the tutor; with Tutor hidden (hide_tutor)
  // /learn redirects to the dashboard, so the chips and the input are left out.
  const tutorOff = useFlag("hide_tutor") === "on";
  const multiQuiz = useFlag("quiz_multi_concept") === "on";
  const quizOff = useFlag("hide_quiz") === "on";
  const lasso = multiQuiz && !quizOff;

  // The stage's pointer handlers need the state, and the state needs the
  // stage's camera: each reaches the other through a ref, read on an event.
  const reach = React.useRef<{ gm: GraphModeState; stage: Stage | null }>({ gm, stage: null });
  const onTap = React.useCallback((local: Pt) => {
    const { gm: g, stage: st } = reach.current;
    if (st) g.tapAt(inWorld(st.getLive(), local), st.getLive().view.s);
  }, []);
  const onLasso = React.useCallback((pts: Pt[]) => {
    const { gm: g, stage: st } = reach.current;
    if (!st) return;
    const inside = [...g.model.concepts.keys()].filter((id) => {
      const at = g.placed.pos.get(id);
      return !!at && inPoly(onScreen(st.getLive(), at), pts);
    });
    g.finishLasso(inside, pts.length);
  }, []);
  const [leaving, setLeaving] = React.useState(false);
  const stage = useStage({ bounds: gm.placed.bounds, reduced, lasso: gm.lassoOn, onTap, onLasso, startFlat: !!handed, flat: leaving });
  React.useEffect(() => {
    reach.current = { gm, stage };
  });
  useCamera(gm, stage, camera);

  // Crossing from (or back to) the dashboard, the morph moves each concept
  // frame by frame straight on the DOM; React draws the map as it will be.
  const morph = useMorph({ stage, pos: gm.placed.pos, handed, getHost: getMorphHost, setLeaving });
  const { moving, onTravel, sizes } = morph;
  const layers = useLayerFade(onTravel);
  const { looks, facts } = useLooks(gm, stage, data.nodes, reduced, data.server?.constants.pretend ?? PRETEND);
  React.useEffect(() => sizes(looks), [sizes, looks]);

  // Exit: the morph back when the dashboard's drawing is still good, a plain
  // fade otherwise (opened from a link, a resized window, reduced motion).
  // Once only: a second click or Enter must not change the page twice.
  const { getRoot } = stage;
  const { leave } = morph;
  const left = React.useRef(false);
  const onExit = React.useCallback((go: () => void) => {
    if (left.current) return;
    left.current = true;
    if (leave(go)) return;
    const mode = reduced ? "reduced" : "fade";
    const screen = getRoot()?.closest<HTMLElement>(`[data-testid="${SCOPE}"]`);
    screen?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: fadeMs(mode), fill: "forwards" });
    window.setTimeout(() => {
      handBack(mode, null);
      go();
    }, fadeMs(mode));
  }, [leave, reduced, getRoot]);
  // Escape goes the way the Exit button does (its link knows where to).
  const exitByKey = React.useCallback(() => {
    getRoot()?.querySelector<HTMLElement>('[data-testid="graph-mode-exit"]')?.click();
  }, [getRoot]);
  useEscapeToExit(gm, exitByKey);

  const { selectConcept } = gm;
  const focusOn = React.useCallback((id: string) => {
    camera.current?.frame([id]);
    selectConcept(id);
  }, [selectConcept]);

  // One quiz v2 over the circled concepts (7.8), started on arrival. It
  // comes back here, so its back link reads "Graph Mode".
  const onQuiz = React.useCallback((ids: string[]) => {
    reportEvent(userId, { event: "lasso", count: ids.length });
    router.push(graphModeQuizHref(ids));
  }, [router, userId]);

  const { act } = gm;
  const onChip = React.useCallback((chip: Chip) => {
    const out = act(chip.action as Action);
    if (out.learn) router.push(learnHrefForNode({ id: out.learn.id, name: out.learn.name, course_id: out.learn.courseId, is_subject_root: false }));
    if (out.quiz) onQuiz(out.quiz);
  }, [act, router, onQuiz]);

  /** What Clov's next live turn is about; asking stops Clov's own notes. */
  const aboutNow = React.useCallback(() => {
    const g = reach.current.gm;
    g.clov.hold();
    return clovAbout(g);
  }, []);

  // `?node=<id>` (a quiz from a card coming back): frame it with its card
  // open, once. Read off the location, not useSearchParams, so the page
  // needs no Suspense boundary.
  const landed = React.useRef(false);
  React.useEffect(() => {
    if (landed.current || pending) return;
    landed.current = true;
    const id = new URLSearchParams(window.location.search).get("node");
    if (id && gm.model.concepts.has(id)) focusOn(id);
  }, [gm.model, focusOn, pending]);

  // The panels enter a frame after the map does (M1), and leave with Hide panels.
  const [entered, setEntered] = React.useState(false);
  React.useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  const on = entered && gm.panelsShown && !pending && !leaving;
  const chips = React.useMemo(
    () => (tutorOff ? { ...gm, clov: { ...gm.clov, message: { ...gm.clov.message, chips: gm.clov.message.chips.filter((c) => c.action.kind !== "learn") } } } : gm),
    [gm, tutorOff],
  );

  // The panels and the toolbar come first in the DOM, so Tab reaches them
  // (Exit first among the tools) before the map's one stop; the map is drawn
  // under them all the same, as a layer below (`-z-1` in an isolated root).
  return (
    <div
      ref={(el) => stage.bind.root(el)}
      data-color-mode={gm.colorMode}
      onPointerMove={stage.onMove}
      onPointerUp={stage.onUp}
      onPointerCancel={stage.onUp}
      className={cn("absolute left-0 top-0 isolate size-full select-none overflow-clip leading-[normal]", leaving && "pointer-events-none")}
    >
      <LensPanel gm={gm} on={on} onHover={stage.hoverPane} />
      <LensResult gm={gm} on={on} onHover={stage.hoverPane} onOpen={focusOn} />
      <MapPanel gm={gm} stage={stage} nodes={data.nodes} looks={looks} on={on} onHover={stage.hoverPane} />
      <ClovPanel gm={chips} userId={userId} on={on} reduced={reduced} tutorOff={tutorOff} onHover={stage.hoverPane} onChip={onChip} aboutNow={aboutNow} />
      {!pending && !leaving && <GraphModeCard gm={gm} data={data} reload={reload} />}
      {pending && !moving && (
        <p data-testid="graph-mode-pending" aria-live="polite" className="pointer-events-none absolute left-1/2 top-5 -translate-x-1/2 rounded-md bg-bg-panel px-3 py-1.5 text-sm text-text-muted shadow-md">
          Drawing your map…
        </p>
      )}
      {/* A route, a trace or a what-if on its way: the card has closed and
          the answer is not drawn yet. Always mounted, so it is announced. */}
      <p data-testid="graph-mode-asking" role="status" aria-live="polite" className="pointer-events-none absolute left-1/2 top-5 m-0 -translate-x-1/2">
        {gm.asking && (
          <span className="flex items-center gap-2 rounded-md bg-bg-panel px-3 py-1.5 text-sm text-text-muted shadow-md">
            <span aria-hidden="true" className="size-3 rounded-full border-2 border-gm-line border-t-brand-forest-bright animate-gm-spin motion-reduce:animate-none" />
            {ASKING[gm.asking]}
          </span>
        )}
      </p>
      <Toast text={gm.toast} />
      <GraphModeToolbar gm={gm} stage={stage} on={entered && !leaving} onHover={stage.hoverPane} onFind={focusOn} lasso={lasso} onQuiz={onQuiz} onExit={onExit} />
      <div className="absolute left-0 top-0 -z-1 size-full">
        <GraphModeBackdrop on={entered && !leaving} />
        <div ref={layers} data-testid="graph-mode-map-layers" aria-busy={!!gm.asking || undefined} style={{ opacity: moving === "in" ? 0 : undefined }} className="absolute left-0 top-0 size-full">
          {/* The map fills the window: a drag, a loop or a click that starts
              outside the 1440×900 stage box is still on the map. */}
          <div
            data-testid="graph-mode-ground"
            onPointerDown={stage.onWorldDown}
            className={cn("absolute left-0 top-0 size-full touch-none", gm.lassoOn ? "cursor-crosshair" : stage.panning ? "cursor-grabbing" : "cursor-grab")}
          />
          <GraphModeCanvas gm={gm} stage={stage} nodes={data.nodes} looks={looks} reduced={reduced} moving={!!moving} onTravel={onTravel} />
          {/* What rides on the map without its places (labels, pins, rings)
              waits out the morph, which moves only the concepts and links. */}
          <div className={cn(moving && "invisible")}>
            <GraphModeOverlay gm={gm} stage={stage} looks={looks} facts={facts} />
            <GraphModePointer gm={gm} stage={stage} looks={looks} cardOpen={!!gm.selectedId} />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The term this map is drawn for. `?semester=` is the dashboard handing its
 * selected term over, and it is ready at once; without it, fall back to this
 * device's stored term and wait for that read, as the dashboard does.
 */
function useHandedOverSemester(): [string, boolean] {
  const [stored, , storedReady] = useActiveSemester();
  const [fromUrl, setFromUrl] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    setFromUrl(new URLSearchParams(window.location.search).get("semester"));
  }, []);
  if (fromUrl === undefined) return ["", false];
  if (fromUrl !== null) return [fromUrl, true];
  return [stored, storedReady];
}

/** Graph Mode's own ground. Arriving from the dashboard it fades in over the
 *  dashboard's (.6s); a plain .15s fade under reduced motion. */
const GROUND =
  "absolute left-0 top-0 size-full bg-bg opacity-0 transition-opacity duration-600 ease-(--ease-out) [background-image:var(--gm-stage)] data-[on=true]:opacity-100 motion-reduce:duration-150";

/** While Graph Mode covers the window, the app shell under it takes no focus or clicks. */
function useInertShell(marker: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const main = marker.current?.closest("main");
    const shell = main?.closest<HTMLElement>("[data-shell-frame]") ?? main?.parentElement;
    if (!shell) return;
    shell.setAttribute("inert", "");
    return () => shell.removeAttribute("inert");
  }, [marker]);
}

/**
 * The dashboard's drawing, shown in Graph Mode's first frame exactly as the
 * dashboard drew it; the map's morph moves and fades it from there.
 */
function useDashboardDrawing(handed: HandOff | null) {
  const host = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    const el = host.current;
    if (!handed || !el) return;
    const layer = dashboardLayer(handed);
    moveDrawing(handed, null);
    layer.style.opacity = "1";
    el.appendChild(layer);
    return () => {
      // Exit hands the drawing on to the dashboard; only take down our own.
      if (layer.parentElement === el) layer.remove();
    };
  }, [handed]);
  const bind = React.useCallback((el: HTMLDivElement | null) => {
    host.current = el;
  }, []);
  const getHost = React.useCallback(() => host.current, []);
  return [bind, getHost] as const;
}

function GraphModeBody() {
  const { userId } = useUser();
  const [semester, semesterReady] = useHandedOverSemester();
  const load = useGraphModeData(userId, semester, semesterReady);
  const marker = React.useRef<HTMLSpanElement | null>(null);
  useInertShell(marker);
  // The shell just went inert under the map, taking focus from the link that
  // opened it: the screen's heading holds it until the student moves on,
  // unless something on the map already took it (a handed-over search).
  const heading = React.useRef<HTMLHeadingElement | null>(null);
  React.useEffect(() => {
    const el = heading.current;
    if (el && !el.parentElement?.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, []);
  // Read once: the hand-off of the click that brought the student here.
  const [handed] = React.useState(freshHandOff);
  const [bindDrawing, getDrawingHost] = useDashboardDrawing(handed);
  React.useEffect(() => {
    enteredGraphMode();
    return leftGraphMode;
  }, []);
  // The ground fades in over the dashboard's; without a hand-off it is there at once.
  const [grounded, setGrounded] = React.useState(!handed);
  React.useEffect(() => {
    const raf = window.requestAnimationFrame(() => setGrounded(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  // The dashboard's last graph, drawn while this screen's own load runs. The
  // same element stays mounted when the real data lands, so the map does not
  // flash or lose the view the student has panned to.
  const preview = load.status === "loading" ? load.preview : null;
  const data = load.status === "ready" ? load.data : preview;
  const centred = "relative grid size-full place-items-center";
  const mapped = !!data && data.nodes.some((n) => !n.is_subject_root);
  return (
    <>
      <span ref={marker} hidden />
      {createPortal(
        <div data-testid={SCOPE} className="fixed left-0 top-0 z-50 h-dvh w-dvw overflow-clip text-text">
          <div aria-hidden="true" data-on={grounded} className={GROUND} />
          <div ref={bindDrawing} data-testid="graph-mode-morph" className={cn("pointer-events-none absolute left-0 top-0 size-full transition-opacity duration-250", (load.status === "error" || (!!data && !mapped)) && "opacity-0")} />
          <h1 ref={heading} tabIndex={-1} data-testid="graph-mode-heading" className="sr-only outline-none">Graph Mode</h1>
          {load.status === "loading" && !preview && !handed && <p className={cn(centred, "text-md text-text-muted")}>Drawing your map…</p>}
          {load.status === "error" && (
            <div className={centred}>
              <EmptyState
                title="Your map didn't load"
                action={
                  <span className="flex items-center gap-2">
                    <Button onClick={load.retry}>Try again</Button>
                    <a className="btn btn--ghost" href="/dashboard" data-testid="graph-mode-back">Back to the dashboard</a>
                  </span>
                }
              />
            </div>
          )}
          {data && (mapped ? (
            <GraphModeMap data={data} semester={semester} reload={load.refresh} pending={!!preview} handed={handed} getMorphHost={getDrawingHost} />
          ) : (
            <div className={centred}>
              <EmptyState
                title="Nothing on your map yet"
                body="Upload a lecture or add a course and its concepts appear here."
                action={{ label: "Back to the dashboard", href: "/dashboard" }}
              />
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

export function GraphModeScreen() {
  const router = useRouter();
  const { flags, ready } = useFlagMap();
  const on = flags[GRAPH_MODE_FLAG] === "on";
  React.useEffect(() => {
    if (ready && !on) router.replace("/dashboard");
  }, [ready, on, router]);
  if (!ready || !on) return null;
  return <GraphModeBody />;
}
