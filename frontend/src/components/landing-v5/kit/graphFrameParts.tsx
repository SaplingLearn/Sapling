'use client';

/**
 * The graph frame's key (kit/GraphFrame): the dashboard stage's tier key,
 * which also switches the colours, with a "Course" entry for the hubs; and
 * the course buttons that zoom (or, framing one course, switch it). Plus the
 * sample semester read the way the frame needs it.
 */
import { MASTERY_PALETTE, TIER_LABEL, TIER_OPACITY, type MasteryTier } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { cn } from '@/lib/cn';

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];

/** The sample semester's courses: id, code ("MA 242"), colour, and how many
 *  concepts each has. */
export const COURSES = SAMPLE_GRAPH.nodes
  .filter((n) => n.is_subject_root)
  .map((n) => ({
    id: n.course_id,
    code: n.name.split(' - ')[0],
    color: n.color,
    concepts: SAMPLE_GRAPH.nodes.filter((c) => c.course_id === n.course_id && !c.is_subject_root).length,
  }));

export const courseOf = (id: string | null | undefined) => COURSES.find((c) => c.id === id);

/** One course of the sample semester: its hub, its concepts and the edges
 *  among them, as the graph receives them. */
export function courseGraph(courseId: string) {
  const nodes = SAMPLE_GRAPH.nodes.filter((n) => n.course_id === courseId);
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: SAMPLE_GRAPH.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}

export function CourseButtons({ pressed, onPress }: { pressed: string | null; onPress: (id: string) => void }) {
  return (
    <div role="group" aria-label="Zoom to a course" className="pointer-events-auto flex flex-wrap gap-1.5" data-landing-graph-courses>
      {COURSES.map((c) => {
        const on = pressed === c.id;
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            data-course={c.id}
            onClick={() => onPress(c.id)}
            className={cn(
              'h-8 cursor-pointer rounded-md border px-3 text-sm font-medium [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-4',
              on ? 'border-text-dim bg-bg-subtle text-text' : 'border-border bg-bg-panel text-text-dim hover:text-text',
            )}
          >
            {c.code}
          </button>
        );
      })}
    </div>
  );
}

/** The tier key, as the dashboard stage's: pressing it switches between
 *  mastery and course colours. Its first entry is the course hub, in the
 *  colour the graph draws it (the course's own, in either mode). */
export function TierKeyButton({ mastery, hubColor, onToggle }: { mastery: boolean; hubColor: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={mastery}
      aria-label="Mastery colors"
      title={mastery ? 'Back to course colors' : 'Color nodes by mastery'}
      onClick={onToggle}
      className="pointer-events-auto -ml-2 flex min-h-8 cursor-pointer items-center self-start rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-text-dim hover:border-border hover:bg-bg-panel focus-visible:border-border focus-visible:bg-bg-panel [@media(pointer:coarse)]:min-h-11"
    >
      <span className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-[11px] w-[11px] rounded-full" style={{ background: hubColor }} />
          Course
        </span>
        {TIERS.map((t) => (
          <span key={t} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-[9px] w-[9px] rounded-full bg-text motion-safe:[transition:background-color_var(--dur)_var(--ease),opacity_var(--dur)_var(--ease)]"
              style={mastery ? { background: MASTERY_PALETTE[t] } : { opacity: TIER_OPACITY[t] }}
            />
            {TIER_LABEL[t]}
          </span>
        ))}
      </span>
    </button>
  );
}
