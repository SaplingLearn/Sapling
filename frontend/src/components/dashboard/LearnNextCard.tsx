"use client";
import { Icon } from "../Icon";
import { learnHrefForNode } from "@/lib/data";

/** One Learn-next row: a learner-next concept from `GET /api/study/{id}/next`
 *  (W8.7), or graph `/recommendations` when that read failed. `node_id` and `course_id` name the concept (#866 K05);
 *  an older server / legacy row may send neither. */
export type Recommendation = { concept_name: string; reason?: string; node_id?: string | null; course_id?: string | null };

/** Where a Learn next recommendation opens the Tutor: the concept's own link
 *  (as the map's Learn link), so the session starts on that concept, never on
 *  the whole course. A row that names no concept (an older server) opens the
 *  Tutor on its topic. */
export function recommendationHref(r: Recommendation): string {
  if (r.node_id && r.course_id) {
    return learnHrefForNode({ id: r.node_id, name: r.concept_name, course_id: r.course_id, is_subject_root: false });
  }
  return `/learn?topic=${encodeURIComponent(r.concept_name)}&mode=socratic`;
}

/** The right panel's Learn next card: up to three recommendations, the map,
 *  and the study room. */
export function LearnNextCard({ recommendations, navigate }: {
  recommendations: Recommendation[];
  navigate: (href: string) => void;
}) {
  return (
    <div className="card p-(--pad-lg)" data-testid="dashboard-learn-next">
      <div className="label-micro mb-3">Learn next</div>
      {recommendations.length === 0 && (
        <div className="text-sm text-text-muted">Nothing suggested yet — start a session.</div>
      )}
      {recommendations.slice(0, 3).map((r, i) => (
        <button
          key={`${r.concept_name}-${i}`}
          data-testid="dashboard-learn-next-item"
          data-node-id={r.node_id ?? undefined}
          onClick={() => navigate(recommendationHref(r))}
          className="flex items-start gap-2.5 w-full py-2.5 px-3 rounded-md bg-bg-subtle mb-1.5 text-left"
        >
          <Icon name="sparkle" size={14} />
          <div className="flex-1 min-w-0">
            <div className="text-md font-semibold">{r.concept_name}</div>
            {r.reason && <div className="text-xs text-text-muted">{r.reason}</div>}
          </div>
          <Icon name="chev" size={12} />
        </button>
      ))}
      <div className="flex gap-1.5 mt-2.5">
        <button className="btn btn--sm flex-1" data-testid="dashboard-study-room" onClick={() => navigate("/social")}>
          <Icon name="users" size={12} /> Study room
        </button>
      </div>
    </div>
  );
}
