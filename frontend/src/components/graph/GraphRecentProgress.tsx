"use client";

import { useState } from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import type { MasteryPulses } from "./masteryPulses";
import { Button, SegmentedControl } from "@/components/ui";
import { masteryChangeLabel, type ConceptChange, type ProgressRange } from "./recentProgress";

const PAGE_SIZE = 6;
const ranges = [
  { value: "week", label: "Last 7 days" },
  { value: "yesterday", label: "Yesterday" },
] satisfies { value: ProgressRange; label: string }[];

export function GraphRecentProgress({
  changes, courses, pulses, range, selectedId, unavailable, onRange, onSelect, onReview, onPractice,
}: {
  changes: ConceptChange[];
  courses: EnrolledCourse[];
  pulses: MasteryPulses;
  range: ProgressRange;
  selectedId?: string;
  unavailable: boolean;
  onRange: (range: ProgressRange) => void;
  onSelect: (change: ConceptChange) => void;
  onReview: (node: GraphNode) => void;
  onPractice: (node: GraphNode) => void;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const courseById = new Map(courses.map(course => [course.course_id, course]));
  const groups = new Map<string, { label: string; courseName?: string; changes: ConceptChange[] }>();
  for (const change of changes.slice(0, limit)) {
    const { course_id, subject } = change.node;
    const key = course_id || subject;
    const group = groups.get(key);
    if (group) {
      group.changes.push(change);
    } else {
      const course = courseById.get(course_id);
      groups.set(key, {
        label: course?.course_code || subject || "Unassigned concepts",
        courseName: course?.course_code ? course.course_name : undefined,
        changes: [change],
      });
    }
  }
  return (
    <section aria-label="Recent mastery changes" className="border-b border-border bg-bg-subtle px-4 py-2 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <SegmentedControl options={ranges} value={range} onChange={onRange} ariaLabel="Progress date range" />
        {changes.length > 0 && (
          <span className="text-sm text-text-dim">{changes.length} {changes.length === 1 ? "concept" : "concepts"} changed</span>
        )}
      </div>
      {unavailable ? <p role="status" className="py-2 text-base text-text-dim">Recent mastery changes are unavailable. Reload the page to try again.</p> : changes.length === 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 py-1">
          <p role="status" className="text-base text-text-dim">
            {range === "yesterday" ? "No mastery changes yesterday." : "No mastery changes in the last 7 days."}
          </p>
          {range === "yesterday" && <Button variant="link" onClick={() => onRange("week")}>View last 7 days</Button>}
        </div>
      ) : (
        <div className="my-1 max-h-40 space-y-2 overflow-auto p-1">
          {[...groups].map(([key, group]) => (
            <section key={key} aria-label={group.label}>
              <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                <h3 className="text-sm font-semibold text-text">{group.label}</h3>
                {group.courseName && <span className="text-sm text-text-dim">{group.courseName}</span>}
              </div>
              <ul className="flex list-none flex-wrap gap-2 p-0">
                {group.changes.map(change => (
                  <ProgressItem key={change.node.id} change={change} selected={selectedId === change.node.id}
                    fresh={pulses.get(change.node.id)?.created_at === change.created_at}
                    onSelect={onSelect} onReview={onReview} onPractice={onPractice} />
                ))}
              </ul>
            </section>
          ))}
          {changes.length > limit && <Button size="sm" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</Button>}
        </div>
      )}
    </section>
  );
}

function ProgressItem({
  change, selected, fresh, onSelect, onReview, onPractice,
}: {
  change: ConceptChange;
  selected: boolean;
  fresh: boolean;
  onSelect: (change: ConceptChange) => void;
  onReview: (node: GraphNode) => void;
  onPractice: (node: GraphNode) => void;
}) {
  const { node, delta } = change;
  const needsReview = delta < 0;
  const followUp = needsReview ? "Review with tutor" : "Practice concept";
  return (
    <li className="min-w-0 max-w-full rounded-sm border border-border bg-bg-panel">
      <button type="button" data-testid={`tree-progress-concept-${node.id}`} aria-pressed={selected}
        className="block w-full rounded-sm px-3 py-1.5 text-left hover:bg-bg aria-pressed:bg-bg-subtle"
        onClick={() => onSelect(change)}>
        <span className="block wrap-break-word text-base font-semibold text-text">{node.name}</span>
        <span className="block text-sm text-text-dim">
          {masteryChangeLabel(delta)} · {new Date(change.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
          {fresh && <span className="ml-2 font-semibold text-text">New</span>}
        </span>
      </button>
      <Button variant="link" className="mx-3 mb-1.5" aria-label={`${followUp}: ${node.name}`}
        onClick={() => (needsReview ? onReview : onPractice)(node)}>{followUp}</Button>
    </li>
  );
}
