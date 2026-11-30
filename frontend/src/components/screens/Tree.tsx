"use client";
import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TopBar } from "../TopBar";
import { Icon } from "../Icon";
import { useScrollLock } from "@/lib/useScrollLock";
import { FilterPills, SegmentedControl } from "@/components/ui";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import { newMasteryPulses, progressCursor, type MasteryPulses } from "../graph/masteryPulses";
import { GraphRecentProgress } from "../graph/GraphRecentProgress";
import { masteryChangeLabel, recentConceptChanges, type ConceptChange, type ProgressRange } from "../graph/recentProgress";
import { useGraphSize } from "../graph/useGraphSize";
import { FullHeightScreen } from "../FullHeightScreen";
import { GraphPanelSkeleton } from "../Skeleton";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import { useActiveSemester, courseInTerm } from "@/lib/useActiveSemester";
import { getGraph, getCourses, getSessions, addGraphNode, deleteGraphNode, type EnrolledCourse, type Session } from "@/lib/api";
import { CoursesKey, courseProgressFor } from "../graph/CoursesKey";
import { useToast } from "../ToastProvider";
import { useConfirm, type ConfirmHandle } from "@/lib/useConfirm";
import type { GraphNode as ApiNode, GraphEdge as ApiEdge, GraphMasteryEvent } from "@/lib/types";
import { apiToGraphNode, learnHrefForNode, type GraphNode, type GraphEdge } from "@/lib/data";
import { buildQuizHref } from "@/lib/quiz/source";
import { listAttempts } from "@/lib/quiz/api";
import { relativeStudied } from "@/lib/quiz/relativeTime";
import type { AttemptSummary } from "@/lib/quiz/types";
import { connectedConcepts, defaultGraphMode, deleteButtonStyle, highlightIdFor, selectedCourseIdOf } from "./treeHelpers";
import { TIER_COLOR } from "@/lib/mastery";

type Tier = "all" | "mastered" | "learning" | "struggling" | "unexplored";

/** One page of history is enough to find a single concept's attempts: the
 *  endpoint has no concept filter (gap G2), so the page is filtered client-side
 *  and 100 rows covers far more than the five we show. */
const ATTEMPT_HISTORY_LIMIT = 100;
/** Rows in the node panel's "Recent quizzes" block. */
const RECENT_QUIZ_ROWS = 5;

/** `mastery_delta` is a 0–1 fraction (`routes/quiz.py:1780`,
 *  `mastery_after - mastery_before`); the panel speaks in whole percent, the
 *  same unit as the Mastery tile above it. `null` is "the attempt recorded no
 *  move", not zero — say so with an em dash rather than inventing a number. */
function formatMasteryDelta(delta: number | null | undefined): string {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return "—";
  const pct = Math.round(delta * 100);
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct)}%`;
}

/** Completed attempts sort by when they FINISHED; `created_at` is the fallback
 *  for a row whose `completed_at` never landed. */
function attemptTime(a: AttemptSummary): number {
  const t = new Date(a.completed_at || a.created_at).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// The legend's own words; the colours are lib/mastery's one set.
const TIER_META: Record<Exclude<Tier, "all">, { label: string; color: string }> = {
  mastered: { label: "Mastered", color: TIER_COLOR.mastered },
  learning: { label: "Learning", color: TIER_COLOR.learning },
  struggling: { label: "Struggling", color: TIER_COLOR.struggling },
  unexplored: { label: "Unexplored", color: TIER_COLOR.unexplored },
};

export function Tree() {
  const router = useRouter();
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
  const [progressMode, setProgressMode] = React.useState<"recent" | "map" | null>(null);
  const [range, setRange] = React.useState<ProgressRange>("week");
  const progressVisit = React.useRef(new Map<string, number>());
  const [pulses, setPulses] = React.useState<MasteryPulses>(() => new Map());
  const [progressEvents, setProgressEvents] = React.useState<GraphMasteryEvent[] | null>(null);
  const [fullscreen, setFullscreen] = React.useState(false);

  // Measured before the first paint; the graph waits for it (`useGraphSize`).
  const [ref, size] = useGraphSize<HTMLDivElement>({ w: 900, h: 600 });

  const [nodes, setNodes] = React.useState<GraphNode[]>([]);
  const [edges, setEdges] = React.useState<GraphEdge[]>([]);
  const [courses, setCourses] = React.useState<EnrolledCourse[]>([]);
  const [sessions, setSessions] = React.useState<Session[]>([]);
  const [loading, setLoading] = React.useState(true);

  // Quiz history for the node panel's "Recent quizzes" block. `null` = not
  // fetched yet (the block says "Loading…", never the lie "No quizzes yet");
  // the ref records which user the cached page belongs to.
  const [attempts, setAttempts] = React.useState<AttemptSummary[] | null>(null);
  const attemptsFor = React.useRef<string | null>(null);

  // Manual add-concept composer (#330) — only offered when a course is picked
  // in the key: "all" gives no course to attribute the new node to.
  const [addingConcept, setAddingConcept] = React.useState(false);
  const [newConceptName, setNewConceptName] = React.useState("");
  const [savingConcept, setSavingConcept] = React.useState(false);

  const toast = useToast();


  const load = React.useCallback(async () => {
    if (!userId) return;
    const requestedAt = new Date();
    try {
      const [graphRes, coursesRes, sessionsRes] = await Promise.all([
        getGraph(userId, activeSemester || undefined, true),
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
      const { key, since } = progressCursor(userId, activeSemester, requestedAt);
      if (!progressVisit.current.has(key)) progressVisit.current.set(key, since);
      setProgressEvents(graphRes.recent_progress ?? null);
      setPulses(newMasteryPulses(graphRes.recent_progress ?? [], progressVisit.current.get(key) ?? since, Date.now()));
      if (graphRes.recent_progress) {
        try {
          window.localStorage.setItem(key, String(requestedAt.getTime()));
        } catch {
          // A blocked browser store leaves this visit's cues intact.
        }
      }
      setSessions(sessionsRes.sessions || []);
    } catch (err) {
      console.error("tree load failed", err);
    } finally {
      setLoading(false);
    }
  }, [userId, activeSemester]);

  const loadAttempts = React.useCallback(async () => {
    if (!userId) return;
    attemptsFor.current = userId;
    try {
      const page = await listAttempts(userId, { limit: ATTEMPT_HISTORY_LIMIT });
      setAttempts(page.attempts || []);
    } catch (err) {
      // History is decoration on a panel that already works; a failed read
      // must never blank the panel. Keep whatever we hold, and settle `null`
      // to `[]` so the block stops claiming it is still loading.
      console.error("tree attempt history load failed", err);
      setAttempts((prev) => prev ?? []);
    }
  }, [userId]);

  // Fetched LAZILY, on the first concept-node selection: a student who only
  // pans the graph never pays for a history page. Once per user for the
  // screen's lifetime — the panel opens and closes constantly.
  React.useEffect(() => {
    if (!userId || !selected || selected.is_subject_root) return;
    if (attemptsFor.current === userId) return;
    setAttempts(null);
    loadAttempts();
  }, [userId, selected, loadAttempts]);

  // A quiz submit announces itself (`lib/quiz/useQuizSession.ts`), which is the
  // one moment this page's history goes stale while it is on screen. Only
  // refresh a page we already hold; the lazy path above still owns the first
  // fetch.
  React.useEffect(() => {
    const onGraphChanged = () => {
      if (attemptsFor.current) loadAttempts();
    };
    window.addEventListener("sapling:graph-changed", onGraphChanged);
    return () => window.removeEventListener("sapling:graph-changed", onGraphChanged);
  }, [loadAttempts]);

  // Manual add-concept (#330): create-or-merge server-side (the backend
  // dedups case/whitespace-insensitively), then reload so the canonical row
  // and its anchor edge render from DB truth. The selected node anchors the
  // edge when it belongs to the chosen course; otherwise the course root
  // does, server-side.
  const submitAddConcept = async () => {
    const name = newConceptName.trim();
    if (!name || courseFilter === "all" || !userId || savingConcept) return;
    setSavingConcept(true);
    try {
      const res = await addGraphNode(userId, {
        concept_name: name,
        course_id: courseFilter,
        anchor_node_id: selected && selected.course_id === courseFilter ? selected.id : undefined,
      });
      toast.success(res.already_existed ? `Merged into your existing “${name}” node.` : `Added “${name}”.`);
      setNewConceptName("");
      setAddingConcept(false);
      await load();
    } catch {
      toast.error("Couldn't add the concept.");
    } finally {
      setSavingConcept(false);
    }
  };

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

  // Apply a quiz return link once so later graph reloads don't reopen the panel.
  const focusApplied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusNodeId || !nodes.length) return;
    if (focusApplied.current === focusNodeId) return;
    const target = nodes.find(n => n.id === focusNodeId);
    if (!target) return;
    focusApplied.current = focusNodeId;
    setSelected(target);
    setZoomRequest(previous => ({ courseId: target.course_id, nodeId: target.id, seq: (previous?.seq ?? 0) + 1 }));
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
  const [zoomRequest, setZoomRequest] = React.useState<{ courseId: string | null; nodeId?: string; seq: number } | null>(null);
  const pickCourse = (courseId: string) => {
    const next = courseFilter === courseId ? "all" : courseId;
    setCourseFilter(next);
    setZoomRequest((r) => ({ courseId: next === "all" ? null : next, seq: (r?.seq ?? 0) + 1 }));
    setAddingConcept(false);
    setNewConceptName("");
  };

  const filteredNodes = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes.filter(n => {
      if (tier !== "all" && !n.is_subject_root && n.mastery_tier !== tier) return false;
      if (q && !n.name.toLowerCase().includes(q) && !n.subject.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [nodes, tier, query]);

  const filteredEdges = React.useMemo(() => {
    const ids = new Set(filteredNodes.map(n => n.id));
    return edges.filter(e => ids.has(typeof e.source === "string" ? e.source : "") && ids.has(typeof e.target === "string" ? e.target : ""));
  }, [edges, filteredNodes]);


  const sessionsForSelected = React.useMemo(() => {
    if (!selected) return [];
    const name = selected.name.toLowerCase();
    return sessions.filter(s => (s.topic || "").toLowerCase() === name);
  }, [selected, sessions]);

  // `GET /api/quiz/attempts` is user-scoped and unfiltered (gaps G2/G3), so the
  // concept and the completed-status filter both happen here. Subject roots
  // have no attempts of their own — a course is never a `concept_node_id`.
  const recentQuizzes = React.useMemo(() => {
    if (!attempts || !selected || selected.is_subject_root) return [];
    return attempts
      .filter(a => a.concept_node_id === selected.id && a.status === "completed")
      .sort((a, b) => attemptTime(b) - attemptTime(a))
      .slice(0, RECENT_QUIZ_ROWS);
  }, [attempts, selected]);

  const suggestId = React.useMemo(() => {
    if (!suggest) return undefined;
    const n = nodes.find(x => x.name.toLowerCase() === suggest.toLowerCase());
    return n?.id;
  }, [suggest, nodes]);

  const onLearn = (n: GraphNode) => router.push(learnHrefForNode(n));

  // Quick quiz (#537 §6). Two things changed from the `?topic=<name>` link this
  // replaces. First, a concept is addressed by ID: a name is only unique within
  // a course, so the fuzzy link could seed the wrong node. Second, the link now
  // carries where it came from, which is what lets every quiz exit come BACK
  // here — to this node's open panel — instead of the hardcoded `/learn` that
  // #537 found on every exit.
  //
  // Subject-root (course) nodes still have no single topic (the #319 fix), but
  // "open the bare picker" is no longer the only honest answer: the quiz home
  // takes an abstract `course` and proposes within it. The root carries that id
  // directly (`graph_service.py` synthesizes `subject_root__{course_id}` with
  // `course_id` set); the id is only unpicked as a belt-and-braces fallback.
  const onQuiz = (n: GraphNode) => {
    if (n.is_subject_root) {
      const courseId = n.course_id || n.id.replace(/^subject_root__/, "");
      router.push(buildQuizHref({ course: courseId }, { kind: "tree", returnTo: "/tree" }));
      return;
    }
    router.push(
      buildQuizHref(
        { concept: n.id },
        { kind: "tree", returnTo: `/tree?node=${encodeURIComponent(n.id)}`, conceptId: n.id },
      ),
    );
  };

  const del = useConfirm(async () => {
    if (!userId || !selected) return;
    try {
      await deleteGraphNode(userId, selected.id);
      toast.success(`Deleted "${selected.name}".`);
      setSelected(null);
      await load();
    } catch (err: any) {
      toast.error(`Delete failed: ${String(err?.message || err)}`);
    }
  });

  const { recent, inRange } = React.useMemo(() => {
    const today = new Date();
    const events = progressEvents ?? [];
    const recent = recentConceptChanges(events, nodes, "week", today);
    return { recent, inRange: range === "week" ? recent : recentConceptChanges(events, nodes, range, today) };
  }, [nodes, progressEvents, range]);
  const mode = progressMode ?? defaultGraphMode(recent.length, focusNodeId, suggest);
  const visibleNodesById = new Map(filteredNodes.map(node => [node.id, node]));
  const progress = inRange.filter(({ node }) => (
    visibleNodesById.has(node.id) && (courseFilter === "all" || node.course_id === courseFilter)
  ));
  const connected = connectedConcepts(selected?.id, filteredEdges, visibleNodesById);
  const selectedChange = (mode === "recent" ? inRange : recent).find(change => change.node.id === selected?.id);

  const closeDetails = () => {
    setSelected(null);
    if (zoomRequest?.nodeId) setZoomRequest(null);
  };
  const focusConcept = (node: GraphNode) => {
    setSelected(node);
    setZoomRequest(previous => ({ courseId: node.course_id, nodeId: node.id, seq: (previous?.seq ?? 0) + 1 }));
  };
  const changeMode = (next: "recent" | "map") => {
    setProgressMode(next);
    if (next === "map" && zoomRequest?.nodeId) {
      setSelected(null);
      setZoomRequest({ courseId: selectedCourseIdOf(courseFilter), seq: zoomRequest.seq + 1 });
    }
  };

  const detailPanel = selected && (
    <NodeDetailPanel
      node={selected}
      del={del}
      change={selectedChange ?? null}
      connected={connected}
      onFocusConcept={focusConcept}
      attempts={attempts}
      recentQuizzes={recentQuizzes}
      sessions={sessionsForSelected}
      onClose={closeDetails}
      onLearn={onLearn}
      onQuiz={onQuiz}
      onOpenSession={(id) => router.push(`/learn?resume=${encodeURIComponent(id)}`)}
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
        <SegmentedControl
          options={[{ value: "recent", label: "Recent progress" }, { value: "map", label: "Full map" }]}
          value={mode}
          onChange={changeMode}
          ariaLabel="Knowledge graph view"
        />
        <div className="relative flex-[0_1_220px]">
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search concepts…"
            aria-label="Search concepts"
            className="w-full pt-[5px] pr-2.5 pb-[5px] pl-7 text-sm border border-border rounded-[var(--r-full)] bg-bg-panel"
          />
          <span className="absolute left-2.5 top-1/2 [transform:translateY(-50%)] text-text-muted pointer-events-none">
            <Icon name="search" size={12} />
          </span>
        </div>
        {courseFilter !== "all" && (
          <AddConceptControl
            adding={addingConcept}
            name={newConceptName}
            saving={savingConcept}
            onNameChange={setNewConceptName}
            onSubmit={submitAddConcept}
            onOpen={() => setAddingConcept(true)}
            onCancel={() => { setAddingConcept(false); setNewConceptName(""); }}
          />
        )}
        {/* Right side: the mastery-status filter (its colours are the legend). */}
        <div className="ml-auto">
          <FilterPills
            options={[
              { value: "all" as Tier, label: "All" },
              ...(Object.keys(TIER_META) as Array<Exclude<Tier, "all">>).map((t) => ({
                value: t as Tier,
                label: TIER_META[t].label,
                color: TIER_META[t].color,
              })),
            ]}
            value={tier}
            onChange={setTier}
          />
        </div>
      </div>


      {mode === "recent" && !loading && (
        <GraphRecentProgress
          key={range}
          changes={progress}
          courses={courses}
          pulses={pulses}
          range={range}
          selectedId={selectedChange?.node.id}
          unavailable={progressEvents === null}
          onRange={setRange}
          onSelect={change => focusConcept(change.node)}
          onReview={onLearn}
          onPractice={onQuiz}
        />
      )}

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
                masteryPulses={pulses}
                focusNodeId={zoomRequest?.nodeId === selected?.id ? selected?.id : undefined}
                onNodeClick={setSelected}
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
          onClick={closeDetails}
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

/** The toolbar's manual add-concept composer (#330): an opener button, or the
 *  name input + Add once open. Enter submits, Escape cancels. */
function AddConceptControl({
  adding, name, saving, onNameChange, onSubmit, onOpen, onCancel,
}: {
  adding: boolean;
  name: string;
  saving: boolean;
  onNameChange: (name: string) => void;
  onSubmit: () => void;
  onOpen: () => void;
  onCancel: () => void;
}) {
  return adding ? (
    <span className="inline-flex gap-1.5 items-center">
      <input
        data-testid="graph-add-concept-input"
        autoFocus
        value={name}
        placeholder="Concept name"
        onChange={(e) => onNameChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onSubmit();
          if (e.key === "Escape") onCancel();
        }}
        className="text-sm py-[5px] px-2.5 border border-border rounded-[var(--r-full)] bg-bg-panel w-45"
      />
      <button
        data-testid="graph-add-concept-submit"
        className="btn btn--sm btn--primary"
        disabled={!name.trim() || saving}
        onClick={onSubmit}
      >
        Add
      </button>
    </span>
  ) : (
    <button
      data-testid="graph-add-concept"
      className="btn btn--sm"
      onClick={onOpen}
    >
      ＋ Add concept
    </button>
  );
}

/** The selected node's detail panel: the desktop `<aside>` and the mobile
 *  bottom sheet render the same content. */
function NodeDetailPanel({
  node, del, change, connected, onFocusConcept, attempts, recentQuizzes, sessions, onClose, onLearn, onQuiz, onOpenSession,
}: {
  node: GraphNode;
  del: ConfirmHandle;
  change: ConceptChange | null;
  connected: GraphNode[];
  onFocusConcept: (node: GraphNode) => void;
  attempts: AttemptSummary[] | null;
  recentQuizzes: AttemptSummary[];
  sessions: Session[];
  onClose: () => void;
  onLearn: (n: GraphNode) => void;
  onQuiz: (n: GraphNode) => void;
  onOpenSession: (sessionId: string) => void;
}) {
  return (
    <>
      {/* Course on the left, close in the top-right corner. */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-[50%] shrink-0" style={{ background: node.color }} />
          <span className="label-micro overflow-hidden text-ellipsis whitespace-nowrap">
            {node.subject}
          </span>
        </div>
        <button
          className="btn btn--ghost btn--sm shrink-0 -mr-1.5 w-7 h-7 p-0 justify-center"
          onClick={onClose}
          aria-label="Close detail panel"
        >
          <Icon name="x" size={14} />
        </button>
      </div>
      <h2 className="h-serif text-[24px] mt-1.5 mx-0 mb-3 font-medium">
        {node.name}
      </h2>
      <div className="grid grid-cols-[1fr_1fr] gap-2.5 mb-4">
        <div className="card p-3">
          <div className="label-micro">Mastery</div>
          <div className="mono text-2xl" style={{ color: node.color }}>
            {Math.round((node.mastery_score || 0) * 100)}%
          </div>
        </div>
        <div className="card p-3">
          <div className="label-micro">Tier</div>
          <div className="text-base font-medium mt-1 capitalize">
            {node.mastery_tier}
          </div>
        </div>
      </div>
      <div className="mb-3">
        <div className="label-micro mb-1.5">Last studied</div>
        <div className="text-md">
          {node.last_studied_at ? new Date(node.last_studied_at).toLocaleString() : "never"}
        </div>
      </div>
      {change && (
        <section aria-label="Mastery change" className="mb-4 border-l-2 border-accent pl-3">
          <div className="text-base font-semibold">{masteryChangeLabel(change.delta)}</div>
          <time className="text-sm text-text-dim" dateTime={change.created_at}>{new Date(change.created_at).toLocaleString()}</time>
          {change.reason && <p className="mt-1 text-base wrap-break-word">{change.reason}</p>}
        </section>
      )}
      {connected.length > 0 && (
        <details className="mb-4 text-base">
          <summary className="cursor-pointer font-semibold">Connected concepts ({connected.length})</summary>
          <ul className="mt-1 list-none p-0">
            {connected.map(concept => (
              <li key={concept.id}>
                <button type="button" data-testid={`tree-connected-concept-${concept.id}`} className="btn btn--link whitespace-normal text-left" onClick={() => onFocusConcept(concept)}>{concept.name}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <button className="btn btn--primary w-full" onClick={() => onLearn(node)}>
        <Icon name="brain" size={14} /> Learn this
      </button>
      <button className="btn w-full mt-2" onClick={() => onQuiz(node)}>
        <Icon name="bolt" size={14} /> Quick quiz
      </button>
      {!node.is_subject_root && (
        <button
          onClick={del.trigger}
          className="btn"
          style={deleteButtonStyle(del.armed)}
        >
          <Icon name="x" size={13} /> {del.armed ? "Click again to confirm" : "Delete concept"}
        </button>
      )}
      {!node.is_subject_root && (
        <RecentQuizzes attempts={attempts} recentQuizzes={recentQuizzes} />
      )}
      {sessions.length > 0 && (
        <div className="mt-4.5">
          <div className="label-micro mb-2">Sessions for this concept</div>
          {sessions.slice(0, 4).map(s => (
            <button
              key={s.id}
              onClick={() => onOpenSession(s.id)}
              className="flex justify-between items-center w-full py-2 px-2.5 bg-bg-panel border border-border rounded-sm mb-1.5 text-left"
            >
              <div className="text-sm min-w-0 overflow-hidden">
                <div className="font-medium capitalize">{s.mode}</div>
                <div className="text-2xs text-text-muted">
                  {s.message_count} msgs · {new Date(s.started_at).toLocaleDateString()}
                </div>
              </div>
              <Icon name="chev" size={12} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** The node panel's "Recent quizzes" block. `attempts === null` is "not
 *  fetched yet", never "none". */
function RecentQuizzes({
  attempts, recentQuizzes,
}: {
  attempts: AttemptSummary[] | null;
  recentQuizzes: AttemptSummary[];
}) {
  return (
    <div data-testid="tree-node-recent-quizzes" className="mt-4.5">
      <div className="label-micro mb-2">Recent quizzes</div>
      {attempts === null ? (
        <div className="text-sm text-text-muted">Loading…</div>
      ) : recentQuizzes.length === 0 ? (
        // No second CTA here on purpose: "Quick quiz" is a few pixels up
        // and is the action this empty state would ask for.
        <div className="text-sm text-text-muted">No quizzes yet</div>
      ) : (
        recentQuizzes.map(a => (
          <div
            key={a.quiz_id}
            data-testid={`tree-node-recent-quiz-${a.quiz_id}`}
            className="flex justify-between items-center gap-2 py-2 px-2.5 bg-bg-panel border border-border rounded-sm mb-1.5"
          >
            {/* Not a link: there is no finished-attempt review endpoint —
                `GET /attempts/{id}` answers `resumable: false, questions: []`
                for a completed row (gap G5). A row that navigated nowhere
                would be a broken promise. */}
            <span className="text-sm">
              {relativeStudied(a.completed_at || a.created_at)}
            </span>
            <span className="mono text-xs text-text-muted">
              {a.score ?? "—"}/{a.total ?? "—"} · {formatMasteryDelta(a.mastery_delta)} mastery
            </span>
          </div>
        ))
      )}
    </div>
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

