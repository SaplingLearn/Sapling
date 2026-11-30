"use client";
import React from "react";
import { useSearchParams } from "next/navigation";
import { TopBar } from "../TopBar";
import { Icon } from "../Icon";
import { useScrollLock } from "@/lib/useScrollLock";
import { FilterPills, SearchField } from "@/components/ui";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import { useGraphSize } from "../graph/useGraphSize";
import { FullHeightScreen } from "../FullHeightScreen";
import { GraphPanelSkeleton } from "../Skeleton";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import { useActiveSemester, courseInTerm } from "@/lib/useActiveSemester";
import { getGraph, getCourses, getSessions, type EnrolledCourse, type Session } from "@/lib/api";
import { CoursesKey, courseProgressFor } from "../graph/CoursesKey";
import type { GraphNode as ApiNode, GraphEdge as ApiEdge } from "@/lib/types";
import { apiToGraphNode, type GraphNode, type GraphEdge } from "@/lib/data";
import { highlightIdFor, selectedCourseIdOf } from "./treeHelpers";
import { filterGraph, TIER_OPTIONS, type Tier } from "../graph/concept/conceptModel";
import { NodeDetailPanel } from "../graph/concept/NodeDetailPanel";
import { AddConceptControl } from "../graph/concept/AddConceptControl";
import { useAddConcept, useConceptActions } from "../graph/concept/useConceptActions";

export function Tree() {
  const search = useSearchParams();
  const { userId, userReady } = useUser();
  const [activeSemester, , semesterHydrated] = useActiveSemester();
  const isMobile = useIsMobile();
  const suggest = search.get("suggest");
  // `?node=<id>` — the quiz's return path (#537 R-10). `?suggest=` is the older,
  // fuzzier twin (a concept NAME) and is untouched by this; they are written by
  // different callers and are not expected together.
  const focusNodeId = search.get("node");

  const [courseFilter, setCourseFilter] = React.useState<string>("all");
  // The "My courses" key and the graph, wired together: hovering a course row
  // fades the other courses; hovering a concept lights its course's row;
  // clicking a row filters to that course (the same state as the dropdown).
  const [keyHoverCourse, setKeyHoverCourse] = React.useState<string | null>(null);
  const [graphHoverCourse, setGraphHoverCourse] = React.useState<string | null>(null);
  const [tier, setTier] = React.useState<Tier>("all");
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<GraphNode | null>(null);
  const [fullscreen, setFullscreen] = React.useState(false);

  // Measured before the first paint; the graph waits for it (`useGraphSize`).
  const [ref, size] = useGraphSize<HTMLDivElement>({ w: 900, h: 600 });

  const [nodes, setNodes] = React.useState<GraphNode[]>([]);
  const [edges, setEdges] = React.useState<GraphEdge[]>([]);
  const [courses, setCourses] = React.useState<EnrolledCourse[]>([]);
  const [sessions, setSessions] = React.useState<Session[]>([]);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    if (!userId) return;
    try {
      const [graphRes, coursesRes, sessionsRes] = await Promise.all([
        getGraph(userId, activeSemester || undefined),
        getCourses(userId),
        getSessions(userId, 50).catch(() => ({ sessions: [] })),
      ]);
      const cs = coursesRes.courses || [];
      setCourses(cs);
      setNodes((graphRes.nodes || []).map((n: ApiNode) => apiToGraphNode(n, cs)));
      setEdges(
        (graphRes.edges || []).map((e: ApiEdge) => ({
          source: e.source as string,
          target: e.target as string,
          strength: e.strength,
          relationship_type: e.relationship_type,
        })),
      );
      setSessions(sessionsRes.sessions || []);
    } catch (err) {
      console.error("tree load failed", err);
    } finally {
      setLoading(false);
    }
  }, [userId, activeSemester]);

  React.useEffect(() => {
    // Wait for the active-semester read from localStorage before the first load,
    // so returning users fetch scoped once instead of unscoped-then-scoped.
    if (userReady && userId && semesterHydrated) load();
  }, [userReady, userId, semesterHydrated, load]);

  // Auto-select node matching ?suggest= once data loads.
  React.useEffect(() => {
    if (!suggest || !nodes.length) return;
    const target = nodes.find(n => n.name.toLowerCase() === suggest.toLowerCase());
    if (target) setSelected(target);
  }, [suggest, nodes]);

  // `?node=<id>` focus (#537 §6): select that node exactly as a tap would, so
  // the detail panel opens on desktop and the bottom sheet slides up on mobile
  // off the same `selected` state. That IS the whole focus gesture — neither
  // graph renderer exposes a camera, only `highlightId` (a paint), so there is
  // nothing here to centre on. An unknown id is ignored in silence: a student
  // returning from a quiz on a concept they have since deleted should land on
  // an ordinary tree, not an error.
  // Applied once per param VALUE, unlike `?suggest=`: a graph reload (add or
  // delete a concept) rebuilds `nodes`, and re-opening a panel the student
  // deliberately closed would be a haunting.
  const focusApplied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusNodeId || !nodes.length) return;
    if (focusApplied.current === focusNodeId) return;
    const target = nodes.find(n => n.id === focusNodeId);
    if (!target) return;
    focusApplied.current = focusNodeId;
    setSelected(target);
  }, [focusNodeId, nodes]);

  useScrollLock(fullscreen);

  React.useEffect(() => {
    if (!fullscreen) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") setFullscreen(false); };
    document.addEventListener("keydown", h);
    return () => {
      document.removeEventListener("keydown", h);
    };
  }, [fullscreen]);

  const scopedCourses = React.useMemo(
    () => (activeSemester ? courses.filter((c) => courseInTerm(c, activeSemester)) : courses),
    [courses, activeSemester],
  );

  const courseProgress = React.useMemo(
    () => courseProgressFor(scopedCourses, nodes),
    [scopedCourses, nodes],
  );
  // Picking a course in the key centres the graph on it and fades the other
  // courses behind it (they stay on the map); picking it again zooms back out.
  const [zoomRequest, setZoomRequest] = React.useState<{ courseId: string | null; seq: number } | null>(null);
  const pickCourse = (courseId: string) => {
    const next = courseFilter === courseId ? "all" : courseId;
    setCourseFilter(next);
    setZoomRequest((r) => ({ courseId: next === "all" ? null : next, seq: (r?.seq ?? 0) + 1 }));
    addConcept.cancel();
  };

  const { nodes: filteredNodes, edges: filteredEdges } = React.useMemo(
    () => filterGraph(nodes, edges, { query, tier }),
    [nodes, edges, query, tier],
  );

  const suggestId = React.useMemo(() => {
    if (!suggest) return undefined;
    const n = nodes.find(x => x.name.toLowerCase() === suggest.toLowerCase());
    return n?.id;
  }, [suggest, nodes]);

  const { attempts, recentQuizzes, sessionsForSelected, onLearn, onQuiz, onOpenSession, del } = useConceptActions({
    userId, selected, setSelected, reload: load, sessions,
    source: "tree",
    returnPath: (conceptId) => (conceptId ? `/tree?node=${encodeURIComponent(conceptId)}` : "/tree"),
  });
  const addConcept = useAddConcept({ userId, courseId: selectedCourseIdOf(courseFilter), selected, reload: load });

  const detailPanel = selected && (
    <NodeDetailPanel
      node={selected}
      del={del}
      attempts={attempts}
      recentQuizzes={recentQuizzes}
      sessions={sessionsForSelected}
      onClose={() => setSelected(null)}
      onLearn={onLearn}
      onQuiz={onQuiz}
      onOpenSession={onOpenSession}
    />
  );

  const selectedCourseId = selectedCourseIdOf(courseFilter);
  const highlightId = highlightIdFor(suggestId, selected);

  return (
    <FullHeightScreen>
      <TopBar
        title="Your Knowledge Tree"
        subtitle="The living map of what you've learned, organized by course."
      />

      {/* One toolbar. Left: search, course, and Add concept (it needs a single
          course). Right: the mastery-status pills, kept as pills because their
          colours double as the graph's legend. Course is a dropdown so the row
          never wraps however many courses a student has. */}
      <div
        data-testid="tree-toolbar"
        className="py-3.5 px-8 flex gap-2.5 border-b border-b-border flex-wrap items-center shrink-0"
      >
        <SearchField
          testid="tree-search"
          size="sm"
          value={query}
          onChange={setQuery}
          label="Search concepts"
          placeholder="Search concepts…"
          className="flex-[0_1_220px]"
        />
        {courseFilter !== "all" && (
          <AddConceptControl
            adding={addConcept.adding}
            name={addConcept.name}
            saving={addConcept.saving}
            onNameChange={addConcept.setName}
            onSubmit={addConcept.submit}
            onOpen={addConcept.open}
            onCancel={addConcept.cancel}
          />
        )}
        {/* Right side: the mastery-status filter (its colours are the legend). */}
        <div className="ml-auto">
          <FilterPills
            options={TIER_OPTIONS}
            value={tier}
            onChange={setTier}
          />
        </div>
      </div>


      {/* The graph row absorbs whatever `<main>` has left after the TopBar and
          the filter row. `flex: 1` + `minHeight: 0` rather than a viewport
          subtraction: this row's child is the ResizeObserver target whose
          contentRect becomes <KnowledgeGraph width height>, so a hardcoded
          `calc(100vh - …)` mis-sized the CANVAS in whichever shell layout the
          constant wasn't calibrated for (#341). */}
      <div className="flex flex-1 min-h-0">
        <div ref={ref} className="flex-1 min-w-0 relative">
          {loading || !size ? (
            <GraphPanelSkeleton />
          ) : (
            <>
              <KnowledgeGraph
                nodes={filteredNodes}
                edges={filteredEdges}
                width={size.w}
                height={size.h}
                highlightId={highlightId}
                onNodeClick={(n) => setSelected(n)}
                zoomControlsTop={FULLSCREEN_BTN.top + FULLSCREEN_BTN.h + 6}
                legible
                focusCourseId={keyHoverCourse ?? selectedCourseId}
                onHoverCourse={setGraphHoverCourse}
                zoomRequest={zoomRequest}
              />
              {/* The course key picks the Tree's course: click one to centre it
                  (others fade behind) and add concepts to it; again for all. */}
              {scopedCourses.length > 0 && (
                <CoursesKey
                  courseProgress={courseProgress}
                  placement="top-left"
                  testIdPrefix="tree"
                  rowTestId={(id) => `graph-course-filter-${id}`}
                  activeCourseId={keyHoverCourse ?? graphHoverCourse}
                  selectedCourseId={selectedCourseId}
                  onHoverCourse={setKeyHoverCourse}
                  onSelectCourse={pickCourse}
                  selectHint="Click to center this course, again to zoom out"
                />
              )}
              {/* The graph's own top-right corner: a Fullscreen icon the
                  width of the zoom stack, which sits directly below it. */}
              <button
                type="button"
                data-testid="graph-fullscreen"
                aria-label="Fullscreen"
                title="Fullscreen"
                className="btn btn--ghost btn--sm absolute right-3 z-5 p-0 inline-flex items-center justify-center bg-bg-panel border border-border rounded-sm shadow-sm"
                onClick={() => setFullscreen(true)}
                style={{ top: FULLSCREEN_BTN.top, width: FULLSCREEN_BTN.w, height: FULLSCREEN_BTN.h }}
              >
                <Icon name="max" size={13} />
              </button>
            </>
          )}
        </div>
        {selected && !isMobile && (
          <aside
            className="w-80 border-l border-l-border p-5 bg-bg-subtle overflow-y-auto"
          >
            {detailPanel}
          </aside>
        )}
      </div>

      {selected && isMobile && (
        <div
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-90 bg-[rgba(25,_37,_11,0.35)] flex flex-col justify-end"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="slide-up [background:var(--bg-panel)] [border-top-left-radius:var(--r-lg)] [border-top-right-radius:var(--r-lg)] p-5 max-h-[80vh] overflow-y-auto"
          >
            {detailPanel}
          </div>
        </div>
      )}

      {fullscreen && (
        <div className="fixed inset-0 z-150 bg-bg flex flex-col">
          <div className="flex justify-between items-center py-3.5 px-5 border-b border-b-border">
            <div>
              <div className="label-micro">Knowledge tree — fullscreen</div>
              <div className="h-serif text-xl">Press Esc to exit</div>
            </div>
            <button className="btn btn--ghost btn--sm" onClick={() => setFullscreen(false)}>
              <Icon name="x" size={14} />
            </button>
          </div>
          <FullscreenGraph
            nodes={filteredNodes}
            edges={filteredEdges}
            highlightId={highlightId}
            onNodeClick={(n) => { setSelected(n); setFullscreen(false); }}
          />
        </div>
      )}
    </FullHeightScreen>
  );
}

function FullscreenGraph({
  nodes, edges, highlightId, onNodeClick,
}: {
  nodes: GraphNode[]; edges: GraphEdge[];
  highlightId?: string;
  onNodeClick: (n: GraphNode) => void;
}) {
  const [ref, size] = useGraphSize<HTMLDivElement>({ w: 1200, h: 700 });
  return (
    <div ref={ref} className="flex-1 relative">
      {size && (
        <KnowledgeGraph
          nodes={nodes}
          edges={edges}
          width={size.w}
          height={size.h}
          highlightId={highlightId}
          onNodeClick={onNodeClick}
          legible
        />
      )}
    </div>
  );
}

/** The graph-corner Fullscreen icon: as wide as the 2D zoom stack (36px:
 *  4px padding + 26px buttons + 1px borders) so the two read as one column. */
const FULLSCREEN_BTN = { top: 12, w: 36, h: 32 };

