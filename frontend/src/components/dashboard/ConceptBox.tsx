"use client";

import React from "react";
import { FilterPills, SearchField } from "@/components/ui";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";
import { filterGraph, TIER_OPTIONS, type Tier } from "../graph/concept/conceptModel";
import { NodeDetailPanel } from "../graph/concept/NodeDetailPanel";
import { AddConceptControl } from "../graph/concept/AddConceptControl";
import { useAddConcept, useConceptActions } from "../graph/concept/useConceptActions";

/** Search results listed under the field. */
const MAX_RESULTS = 6;

/** Where a quiz started from the box comes back to: the dashboard, with the
 *  concept open in the box again. */
export function dashboardConceptHref(conceptId?: string): string {
  return conceptId ? `/dashboard?node=${encodeURIComponent(conceptId)}` : "/dashboard";
}

/**
 * The dashboard stage's concept box: everything the Tree page does, in a
 * small box over the graph.
 *
 * - At rest: a search field, and a Filters button (with how many are on).
 *   Typing lists the matching concepts (and the graph keeps only them);
 *   picking one opens it here.
 * - Filters: the student's courses (picking one centres the graph on it, as
 *   the Courses card does, and offers Add concept to it) and the mastery
 *   tiers (the graph keeps that tier's concepts).
 * - A concept, picked here or clicked on the graph, opens in the box: its
 *   course, mastery and tier, when it was last studied, Learn this, Quick
 *   quiz (which comes back here), Delete, its recent quizzes and sessions.
 *   Close (or Escape) goes back to the search.
 */
export function ConceptBox({
  userId, nodes, courses, selected, onSelect, query, onQuery, tier, onTier, courseId, onPickCourse, reload,
}: {
  userId: string | null | undefined;
  /** Every node, unfiltered: the search lists from these. */
  nodes: GraphNode[];
  courses: EnrolledCourse[];
  selected: GraphNode | null;
  onSelect: (n: GraphNode | null) => void;
  query: string;
  onQuery: (q: string) => void;
  tier: Tier;
  onTier: (t: Tier) => void;
  /** The course the graph is centred on, if any. */
  courseId: string | null;
  onPickCourse: (courseId: string) => void;
  /** Re-read the dashboard after a concept is added or deleted. */
  reload: () => Promise<unknown> | void;
}) {
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const actions = useConceptActions({
    userId, selected, setSelected: onSelect, reload,
    source: "dashboard", returnPath: dashboardConceptHref,
  });
  const addConcept = useAddConcept({ userId, courseId, selected, reload });
  const filtersOn = (courseId ? 1 : 0) + (tier !== "all" ? 1 : 0);

  const results = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return nodes.filter((n) => !n.is_subject_root && n.name.toLowerCase().includes(q)).slice(0, MAX_RESULTS);
  }, [nodes, query]);

  return (
    <div
      data-testid="stage-concept-box"
      // Escape closes an open concept; inside the search it clears the
      // field first (SearchField's own Escape).
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected) onSelect(null);
      }}
      className="absolute left-10 top-38 z-10 w-80 max-h-[calc(100%-17.5rem)] flex flex-col bg-bg-panel/90 backdrop-blur-md border border-border rounded-lg shadow-md"
    >
      {selected ? (
        <div data-testid="stage-concept-detail" className="p-4 overflow-y-auto">
          <NodeDetailPanel
            node={selected}
            del={actions.del}
            attempts={actions.attempts}
            recentQuizzes={actions.recentQuizzes}
            sessions={actions.sessionsForSelected}
            onClose={() => onSelect(null)}
            onLearn={actions.onLearn}
            onQuiz={actions.onQuiz}
            onOpenSession={actions.onOpenSession}
          />
        </div>
      ) : (
        <div className="p-2.5 flex flex-col gap-2 min-h-0">
          <div className="flex items-center gap-1.5">
            <SearchField
              testid="stage-concept-search"
              size="sm"
              value={query}
              onChange={onQuery}
              label="Search concepts"
              placeholder="Search concepts…"
              className="flex-1 min-w-0"
            />
            <button
              type="button"
              data-testid="stage-concept-filters"
              aria-expanded={filtersOpen}
              aria-controls="stage-concept-filter-panel"
              onClick={() => setFiltersOpen((o) => !o)}
              className={cn("btn btn--sm shrink-0 gap-1", filtersOpen && "bg-bg-subtle")}
            >
              Filters
              {filtersOn > 0 && (
                <span data-testid="stage-concept-filter-count" className="min-w-4 h-4 px-1 rounded-full bg-accent text-accent-fg text-2xs grid place-items-center">
                  {filtersOn}
                </span>
              )}
            </button>
          </div>

          {results.length > 0 && (
            <ul data-testid="stage-concept-results" aria-label="Matching concepts" className="m-0 p-0 list-none flex flex-col overflow-y-auto min-h-0">
              {results.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    data-testid={`stage-concept-result-${n.id}`}
                    onClick={() => onSelect(n)}
                    className="w-full flex items-center gap-2 py-1.5 px-2 rounded-sm text-left bg-transparent border-0 cursor-pointer hover:bg-bg-subtle"
                  >
                    <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: n.color }} />
                    <span className="text-md truncate flex-1 min-w-0">{n.name}</span>
                    <span className="text-xs text-text-muted truncate max-w-24">{n.subject}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {query.trim() && results.length === 0 && (
            <p className="m-0 px-2 text-sm text-text-muted">No concepts match.</p>
          )}

          {filtersOpen && (
            <div id="stage-concept-filter-panel" className="flex flex-col gap-2.5 pt-1 border-t border-border">
              {courses.length > 0 && (
                <div role="group" aria-label="Course" className="flex flex-wrap gap-1.5">
                  {courses.map((c) => (
                    <button
                      key={c.course_id}
                      type="button"
                      data-testid={`stage-concept-course-${c.course_id}`}
                      aria-pressed={courseId === c.course_id}
                      onClick={() => {
                        addConcept.cancel();
                        onPickCourse(c.course_id);
                      }}
                      className="btn btn--sm gap-1.5 aria-pressed:bg-bg-subtle aria-pressed:border-border-strong"
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: c.color || undefined }} />
                      {c.course_code}
                    </button>
                  ))}
                </div>
              )}
              <FilterPills options={TIER_OPTIONS} value={tier} onChange={onTier} gap={4} />
              {courseId && (
                <div>
                  <AddConceptControl
                    adding={addConcept.adding}
                    name={addConcept.name}
                    saving={addConcept.saving}
                    onNameChange={addConcept.setName}
                    onSubmit={addConcept.submit}
                    onOpen={addConcept.open}
                    onCancel={addConcept.cancel}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The stage's side of the box: which concept is open, the search and the
 * mastery filter, and the graph they leave. `?node=<id>` (a quiz started
 * from the box coming back) opens that concept once per link, as a click
 * would: a reload after an add or a delete rebuilds the nodes, and reopening
 * a concept the student closed would be a haunting. An unknown id is
 * ignored: a concept deleted since lands on an ordinary dashboard.
 */
export function useStageConcepts({
  nodes, edges, focusNodeId,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focusNodeId: string | null;
}) {
  const [selected, setSelected] = React.useState<GraphNode | null>(null);
  const [query, setQuery] = React.useState("");
  const [tier, setTier] = React.useState<Tier>("all");
  const focusApplied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusNodeId || !nodes.length || focusApplied.current === focusNodeId) return;
    const target = nodes.find((n) => n.id === focusNodeId);
    if (!target) return;
    focusApplied.current = focusNodeId;
    setSelected(target);
  }, [focusNodeId, nodes]);
  const graph = React.useMemo(() => filterGraph(nodes, edges, { query, tier }), [nodes, edges, query, tier]);
  return { selected, setSelected, query, setQuery, tier, setTier, graph };
}
