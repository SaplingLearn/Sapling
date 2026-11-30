"use client";

import React from "react";
import { Icon } from "../Icon";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import { useGraphSize } from "../graph/useGraphSize";
import { CoursesKey, type CourseProgressEntry } from "../graph/CoursesKey";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";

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

/**
 * The dashboard as a graph stage (`dashboard_stage`; desktop side-nav layout).
 *
 * The knowledge graph is the page. The streak, today's plan and courses cards
 * float at its right; one button in the bottom-right corner shows or hides
 * all three, and the graph's zoom controls sit under it as a small bar.
 *
 * The graph keeps one size whatever the panels do: it is laid out in the lane
 * left of the panels, and when they hide, the lane glides right by half the
 * panels' width (a transform, so nothing is laid out again), which puts the
 * graph in the middle of the page.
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
  courseProgress,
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
  courseProgress: CourseProgressEntry[];
  conceptCount: number;
  courseCount: number;
  onFullscreen: () => void;
}) {
  const [shown, setShown] = usePanelsShown();
  const [laneRef, size] = useGraphSize<HTMLDivElement>({ w: 720, h: 420 });
  // The bar the graph renders its zoom controls into (GraphZoomControls).
  const [bar, setBar] = React.useState<HTMLDivElement | null>(null);
  const {
    keyHoverCourse, setKeyHoverCourse, graphHoverCourse, setGraphHoverCourse,
    zoomRequest, zoomedCourse, zoomToCourse,
  } = focus;

  return (
    <div data-testid="dashboard-stage" className="pt-4.5 px-8 pb-6 flex flex-col gap-3.5 flex-1 min-h-0">
      <div className="flex items-stretch justify-between gap-4">
        <div className="min-w-0">{hero}</div>
        {/* Bottom-aligned with the quote, as on the classic dashboard. */}
        <div className="pb-4.5 flex items-end shrink-0">{actions}</div>
      </div>
      {suggest}
      <div className="relative flex-1 min-h-105">
        {/* The graph's lane: left of the panels (360px wide, 24px apart). With
            the panels hidden it moves right by half of that, to the centre. */}
        <div
          ref={laneRef}
          data-testid="dashboard-stage-graph"
          data-centered={shown ? undefined : ""}
          className={cn(
            "absolute inset-y-0 left-0 right-96 motion-safe:[transition:transform_var(--dur)_var(--ease)]",
            !shown && "translate-x-48",
          )}
        >
          {size && (
            <KnowledgeGraph
              legible
              nodes={nodes}
              edges={edges}
              width={size.w}
              height={size.h}
              highlightId={highlightId}
              onNodeClick={onNodeClick}
              focusCourseId={keyHoverCourse ?? zoomedCourse}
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
          <CoursesKey
            courseProgress={courseProgress}
            activeCourseId={keyHoverCourse ?? graphHoverCourse}
            onHoverCourse={setKeyHoverCourse}
            selectedCourseId={zoomedCourse}
            onSelectCourse={zoomToCourse}
            selectHint="Click to zoom to this course, again to zoom out"
          />
          {/* What the graph is, above its tier key (bottom-left). */}
          <div className="absolute left-3 bottom-13 pointer-events-none">
            <div className="label-micro">Your knowledge graph</div>
            <div className="h-serif text-[20px] mt-0.5">
              {conceptCount} concepts across {courseCount} courses
            </div>
          </div>
        </div>

        {shown && (
          <div
            id="dashboard-stage-panels"
            data-testid="dashboard-stage-panels"
            className="absolute top-0 right-0 w-90 max-h-[calc(100%-120px)] overflow-y-auto"
          >
            {panels}
          </div>
        )}

        {/* Bottom-right corner, below where the panels end: the one button for
            the panels, and the graph's controls. Lifted 32px so the shell's
            report button (pinned to the page's bottom-right corner) sits below
            the bar instead of over it. */}
        <div className="absolute right-0 bottom-8 flex flex-col items-end gap-2">
          <button
            type="button"
            data-testid="dashboard-panels-toggle"
            aria-pressed={shown}
            aria-controls="dashboard-stage-panels"
            onClick={() => setShown(!shown)}
            className={cn("btn btn--sm h-7.5 shadow-sm", shown && "btn--primary")}
          >
            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M15 4v16" />
            </svg>
            {shown ? "Hide panels" : "Show panels"}
          </button>
          <div ref={setBar} className="bg-bg-panel border border-border rounded-md shadow-sm p-0.75" />
        </div>
      </div>
    </div>
  );
}
