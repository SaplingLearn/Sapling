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
import { useGraphMode } from "./useGraphMode";
import { useGraphSize } from "../graph/useGraphSize";
import { GraphModeCanvas } from "./GraphModeCanvas";
import { ClovPanel, HoverCard, KeyPanel, LensDetail, LensPanel } from "./GraphModePanels";
import { GraphModeToolbar } from "./GraphModeToolbar";
import { centreOn, fitView, zoomAt, type View } from "./layout";

export const GRAPH_MODE_FLAG = "graph_mode";
/** Zoom a concept is brought to when found or picked from a lens. */
const FOCUS_SCALE = 1;

export function GraphModeMap({ data, width, height }: { data: GraphModeData; width: number; height: number }) {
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

  const hoverAt = React.useMemo(() => {
    const p = gm.hoverId ? gm.placed.pos.get(gm.hoverId) : null;
    return p ? { x: view.x + p.x * view.s, y: view.y + p.y * view.s } : null;
  }, [gm.hoverId, gm.placed, view]);

  return (
    <>
      <GraphModeCanvas gm={gm} nodes={data.nodes} view={view} setView={setView} width={width} height={height} />
      <LensPanel gm={gm} />
      <LensDetail gm={gm} onFocus={focusOn} />
      <KeyPanel gm={gm} />
      <ClovPanel gm={gm} onAction={onAction} canLearn={canLearn} />
      <HoverCard gm={gm} at={hoverAt} />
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

function GraphModeBody() {
  const { userId } = useUser();
  const [semester, , semesterReady] = useActiveSemester();
  const load = useGraphModeData(userId, semester, semesterReady);
  const [ref, size] = useGraphSize({ w: 1200, h: 800 });
  return (
    <div ref={ref} className="relative h-full min-h-120 w-full overflow-hidden bg-bg" data-testid="graph-mode">
      <h1 className="sr-only">Graph Mode</h1>
      {load.status === "loading" && <p className="grid h-full place-items-center text-md text-text-muted">Drawing your map…</p>}
      {load.status === "error" && (
        <div className="grid h-full place-items-center">
          <EmptyState title="Your map didn't load" action={<Button onClick={load.retry}>Try again</Button>} />
        </div>
      )}
      {load.status === "ready" && size && (
        load.data.nodes.some((n) => !n.is_subject_root)
          ? <GraphModeMap data={load.data} width={size.w} height={size.h} />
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
