"use client";

/**
 * Graph Mode (docs/design/graph-mode.md): the whole knowledge graph as a
 * full-screen map you can ask questions of. Behind the `graph_mode` flag; a
 * student without it is sent back to the dashboard, whose own graph (and its
 * zoom) Graph Mode never touches.
 */
import React from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useFlag, useFlagMap } from "@/context/FlagsContext";
import { useActiveSemester } from "@/lib/useActiveSemester";
import { learnHrefForNode } from "@/lib/data";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import type { Action } from "@/lib/graphMode/messages";
import { useGraphModeData, type GraphModeData } from "./useGraphModeData";
import { useGraphMode, type GraphModeState } from "./useGraphMode";
import { useGraphSize } from "../graph/useGraphSize";
import { GraphModeCanvas } from "./GraphModeCanvas";
import { CardMapTools, ClovPanel, KeyPanel, LensDetail, LensPanel } from "./GraphModePanels";
import { ConceptCard } from "../dashboard/ConceptCard";
import { PEEK_DELAY_MS } from "../dashboard/useStageConcepts";
import { useConceptHistory } from "../graph/concept/useConceptActions";
import { conceptFacts } from "@/lib/graphMode/facts";
import { graphModeHref } from "@/lib/graphMode/href";
import { GraphModeToolbar } from "./GraphModeToolbar";
import { centreOn, fitView, zoomAt, type View } from "./layout";

export const GRAPH_MODE_FLAG = "graph_mode";
/** Zoom a concept is brought to when found or picked from a lens. */
const FOCUS_SCALE = 1;
/** The card's id in the DOM: ConceptCard finds its node inside it. */
const SCOPE = "graph-mode";

/** Where a quiz from a Graph Mode card comes back to: this screen, with
 *  that concept's card open again. The dashboard's link spells the same URL
 *  through the same helper (`lib/graphMode/href.ts`). */
export function graphModeConceptHref(conceptId?: string): string {
  return graphModeHref({ node: conceptId });
}

/** The hovered id once the pointer has rested on it (as the home graph
 *  peeks), cleared at once when it leaves. */
function usePeek(hoverId: string | null): string | null {
  const [peek, setPeek] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!hoverId) {
      setPeek(null);
      return;
    }
    const t = window.setTimeout(() => setPeek(hoverId), PEEK_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hoverId]);
  return hoverId ? peek : null;
}

/**
 * A concept's card: the home graph's ConceptCard (Learn this, Quick quiz,
 * recent quizzes, add and delete), with Graph Mode's map tools added. Click
 * opens it, hover peeks it; while What-if is on a click picks instead.
 */
function GraphModeCard({ gm, data, reload }: { gm: GraphModeState; data: GraphModeData; reload: () => void }) {
  const { userId } = useUser();
  const history = useConceptHistory(userId);
  const peekId = usePeek(gm.hoverId);
  const openId = gm.whatIfOn ? null : gm.selectedId;
  const id = openId ?? peekId;
  const node = id ? data.nodes.find((n) => n.id === id && !n.is_subject_root) : undefined;
  if (!node) return null;
  const close = () => gm.selectConcept(null);
  return (
    <ConceptCard
      key={node.id}
      scope={SCOPE}
      node={node}
      state={openId === node.id ? "open" : "peek"}
      mastery={node.mastery_score}
      facts={conceptFacts(gm.model, node.id, gm.stages.get(node.id))}
      userId={userId}
      reload={reload}
      onClose={close}
      history={history}
      returnPath={graphModeConceptHref}
      tools={<CardMapTools gm={gm} id={node.id} onPick={close} />}
    />
  );
}

export function GraphModeMap({ data, width, height, reload = () => {}, pending = false }: {
  data: GraphModeData;
  width: number;
  height: number;
  /** Re-read the map after a card adds or deletes a concept. */
  reload?: () => void;
  /** Drawing the dashboard's last graph while this screen's own load runs.
   *  The shape of the map is real; the lenses, the tiles and the card wait
   *  for data this preview does not carry. */
  pending?: boolean;
}) {
  const router = useRouter();
  const gm = useGraphMode(data);
  // Clov's Start/Review chips open the tutor; with Tutor hidden (hide_tutor)
  // /learn redirects to the dashboard, so the chips are left out.
  const canLearn = useFlag("hide_tutor") !== "on";
  // Graph Mode opens on the whole map; the home screen's graph keeps its own zoom.
  const [view, setView] = React.useState<View>(() => fitView(gm.placed.bounds, width, height));

  const focusOn = React.useCallback((id: string) => {
    const p = gm.placed.pos.get(id);
    if (p) setView((v) => centreOn(p, width, height, Math.max(v.s, FOCUS_SCALE)));
    gm.selectConcept(id);
  }, [gm, width, height]);

  const onAction = React.useCallback((a: Action) => {
    const out = gm.act(a);
    if (out.learn) {
      router.push(learnHrefForNode({ name: out.learn.name, course_id: out.learn.courseId, is_subject_root: false }));
    }
  }, [gm, router]);

  // `?node=<id>` (a quiz from a card coming back): centre on it with its
  // card open, once. Read off the location, not useSearchParams, so the
  // page needs no Suspense boundary.
  const landed = React.useRef(false);
  React.useEffect(() => {
    if (landed.current) return;
    landed.current = true;
    const id = new URLSearchParams(window.location.search).get("node");
    if (id && gm.model.concepts.has(id)) focusOn(id);
  }, [gm.model, focusOn]);

  return (
    <>
      <GraphModeCanvas gm={gm} nodes={data.nodes} view={view} setView={setView} width={width} height={height} showTiles={!pending} />
      {!pending && (
        <>
          <LensPanel gm={gm} />
          <LensDetail gm={gm} onFocus={focusOn} />
          <KeyPanel gm={gm} />
          <ClovPanel gm={gm} onAction={onAction} canLearn={canLearn} />
          <GraphModeCard gm={gm} data={data} reload={reload} />
        </>
      )}
      {pending && (
        <p
          data-testid="graph-mode-pending"
          aria-live="polite"
          className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 rounded-md bg-bg-panel px-3 py-1.5 text-sm text-text-muted shadow-md"
        >
          Drawing your map…
        </p>
      )}
      <GraphModeToolbar
        gm={gm}
        scale={view.s}
        onZoom={(f) => setView((v) => zoomAt(v, f, { x: width / 2, y: height / 2 }))}
        onFit={() => setView(fitView(gm.placed.bounds, width, height))}
        onFind={focusOn}
      />
    </>
  );
}

/**
 * The term this map is drawn for. `?semester=` is the dashboard handing its
 * selected term over, and it is ready at once; without it, fall back to this
 * device's stored term and wait for that read, as the dashboard does.
 *
 * Both render `["", false]` on the first pass, server and client alike, so
 * nothing here can cause a hydration mismatch.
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

function GraphModeBody() {
  const { userId } = useUser();
  const [semester, semesterReady] = useHandedOverSemester();
  const load = useGraphModeData(userId, semester, semesterReady);
  const [ref, size] = useGraphSize({ w: 1200, h: 800 });
  // The dashboard's last graph, drawn while this screen's own load runs. The
  // same element stays mounted when the real data lands, so the map does not
  // flash or lose the view the student has panned to.
  const preview = load.status === "loading" ? load.preview : null;
  const data = load.status === "ready" ? load.data : preview;
  return (
    <div ref={ref} className="relative h-full min-h-120 w-full overflow-hidden bg-bg" data-testid={SCOPE}>
      <h1 className="sr-only">Graph Mode</h1>
      {load.status === "loading" && !preview && (
        <p className="grid h-full place-items-center text-md text-text-muted">Drawing your map…</p>
      )}
      {load.status === "error" && (
        <div className="grid h-full place-items-center">
          <EmptyState title="Your map didn't load" action={<Button onClick={load.retry}>Try again</Button>} />
        </div>
      )}
      {data && size && (
        data.nodes.some((n) => !n.is_subject_root)
          ? <GraphModeMap data={data} width={size.w} height={size.h} reload={load.refresh} pending={!!preview} />
          : <div className="grid h-full place-items-center"><EmptyState title="Nothing on your map yet" body="Upload a lecture or add a course and its concepts appear here." /></div>
      )}
    </div>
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
