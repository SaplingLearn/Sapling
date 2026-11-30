"use client";

import React from "react";
import { Icon } from "../Icon";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import { useGraphSize } from "../graph/useGraphSize";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";
import { TIER_LABEL, TIER_OPACITY, type MasteryTier } from "@/lib/graph/nodeStyle";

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
 * Shown by default. The stage mounts only once the dashboard's data is in
 * (a skeleton comes first, also on the server), so the stored choice can be
 * read as the state starts, with no first frame in the wrong place.
 */
function usePanelsShown(): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = React.useState(readShown);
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

/** The dashboard's course focus (Dashboard.tsx `useCourseFocus`). */
export type StageFocus = {
  keyHoverCourse: string | null;
  setKeyHoverCourse: (id: string | null) => void;
  graphHoverCourse: string | null;
  setGraphHoverCourse: (id: string | null) => void;
  zoomRequest: { courseId: string | null; seq: number } | null;
  zoomedCourse: string | null;
  zoomToCourse: (id: string) => void;
};

const BAR_BUTTON = "w-7.5 h-6.5 rounded-xs grid place-items-center text-text bg-transparent border-0 cursor-pointer hover:bg-bg-subtle";
const TIERS: MasteryTier[] = ["mastered", "learning", "struggling", "unexplored"];

/**
 * The dashboard as a graph stage (the desktop side-nav layout).
 *
 * The knowledge graph is the page, on a warm wash. The greeting sits at the
 * top-left; the actions and the streak, today's plan and courses cards stack
 * at the top-right; what the graph is and its tier key sit at the
 * bottom-left. One button in the bottom-right corner shows or hides the
 * three cards, and the graph's zoom controls sit under it as a small bar.
 *
 * The graph keeps one size whatever the cards do: it is laid out in the lane
 * left of them, and when they hide, the lane glides right by half their
 * column (a transform, so nothing is laid out again), which puts the graph
 * in the middle of the page.
 */
export function DashboardStage({
  hero,
  actions,
  suggest,
  panels,
  nodes,
  edges,
  highlightId,
  onNodeClick,
  focus,
  conceptCount,
  courseCount,
  onFullscreen,
}: {
  hero: React.ReactNode;
  actions: React.ReactNode;
  suggest: React.ReactNode;
  /** The Today column, in its `stage` variant. */
  panels: React.ReactNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  highlightId: string | undefined;
  onNodeClick: (n: GraphNode) => void;
  focus: StageFocus;
  conceptCount: number;
  courseCount: number;
  onFullscreen: () => void;
}) {
  const [shown, setShown] = usePanelsShown();
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 720, h: 420 });
  // The bar the graph renders its zoom controls into (GraphZoomControls).
  const [bar, setBar] = React.useState<HTMLDivElement | null>(null);
  const { setGraphHoverCourse, zoomRequest, zoomedCourse } = focus;

  return (
    <div
      data-testid="dashboard-stage"
      className="relative flex-1 min-h-150 overflow-hidden [background:var(--surface-stage)]"
    >
      {/* The graph's lane: below the greeting, above the label, left of the
          cards' column (360px, 24px in from the edge, 24px apart: 408px).
          With the cards hidden it moves right by half of that, to the centre. */}
      <div
        ref={laneRef}
        data-testid="dashboard-stage-graph"
        data-centered={shown ? undefined : ""}
        className={cn(
          "absolute top-26 bottom-20 left-0 right-102 motion-safe:[transition:transform_var(--dur)_var(--ease)]",
          !shown && "translate-x-51",
        )}
      >
        {size && (
          <KnowledgeGraph
            legible
            bare
            nodes={nodes}
            edges={edges}
            width={size.w}
            height={size.h}
            highlightId={highlightId}
            onNodeClick={onNodeClick}
            focusCourseId={zoomedCourse}
            onHoverCourse={setGraphHoverCourse}
            zoomRequest={zoomRequest}
            zoomControlsSlot={bar}
            zoomControlsExtra={
              <button
                type="button"
                data-testid="dashboard-stage-fullscreen"
                className={BAR_BUTTON}
                onClick={onFullscreen}
                aria-label="Fullscreen graph"
                title="Fullscreen graph"
              >
                <Icon name="max" size={12} />
              </button>
            }
          />
        )}
      </div>

      <div className="absolute left-10 top-8.5 max-w-150">{hero}</div>

      {/* What the graph is, and how solid a node is for each tier. */}
      <section aria-label="Your knowledge graph" className="absolute left-10 bottom-7 flex flex-col gap-2.5 pointer-events-none">
        <p className="m-0 text-sm font-medium uppercase tracking-[0.06em] text-text-dim">Your knowledge graph</p>
        <p className="m-0 h-serif text-[20px] leading-[1.2]">
          {conceptCount} concepts across {courseCount} courses
        </p>
        <ul data-testid="dashboard-stage-tiers" className="m-0 p-0 list-none flex gap-4 text-sm font-medium text-text-dim">
          {TIERS.map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-[9px] h-[9px] rounded-full bg-text" style={{ opacity: TIER_OPACITY[t] }} />
              {TIER_LABEL[t]}
            </li>
          ))}
        </ul>
      </section>

      {/* Top-right: the actions, then the cards. The column ends above the
          corner button, and scrolls inside itself on a short screen. */}
      <div className="absolute top-7.5 right-6 bottom-36.5 w-90 flex flex-col gap-4">
        <div className="flex justify-end shrink-0">{actions}</div>
        {suggest}
        {shown && (
          <div
            id="dashboard-stage-panels"
            data-testid="dashboard-stage-panels"
            className="min-h-0 overflow-y-auto"
          >
            {panels}
          </div>
        )}
      </div>

      {/* Bottom-right corner: the one button for the cards, and the graph's
          controls. 58px up, so the shell's report button (pinned to the
          page's bottom-right corner) sits below the bar instead of over it. */}
      <div className="absolute right-6 bottom-14.5 flex flex-col items-end gap-3">
        <button
          type="button"
          data-testid="dashboard-panels-toggle"
          aria-pressed={shown}
          aria-controls="dashboard-stage-panels"
          onClick={() => setShown(!shown)}
          className={cn("btn btn--sm h-7.5 rounded-md shadow-md", shown && "btn--primary")}
        >
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M15 4v16" />
          </svg>
          {shown ? "Hide panels" : "Show panels"}
        </button>
        <div ref={setBar} className="bg-bg-panel border border-border rounded-md shadow-md p-0.75" />
      </div>
    </div>
  );
}
