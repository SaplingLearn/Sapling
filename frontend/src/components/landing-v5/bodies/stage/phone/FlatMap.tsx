/**
 * One course's concept map, flat, for a phone card: the hub in the course's
 * colour, its spokes, the prerequisite links, and every concept filled with
 * its mastery tier (the app's mastery palette). Static SVG: it scales with
 * the card and costs nothing to scroll past.
 */
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { cn } from '@/lib/cn';
import { LEGEND as LEGEND_ITEMS, type PhoneCourse } from './phoneCourses';

/** The drawing box (the SVG scales to its card's width). */
const W = 320;
const H = 290;
const PAD = 30;
const R = 9;
const HUB_R = 14;

const px = (x: number) => PAD + x * (W - 2 * PAD);
const py = (y: number) => PAD + y * (H - 2 * PAD);

export interface FlatMapProps {
  course: PhoneCourse;
  /** A concept to ring (by name): the one the steps are about. */
  focus?: string;
  /** Scores to show instead of the sample's, by concept name (Grow). */
  scores?: Record<string, number>;
  className?: string;
}

export function FlatMap({ course, focus, scores = {}, className }: FlatMapProps) {
  const at = new Map(course.concepts.map((c) => [c.id, c]));
  const [hx, hy] = [px(course.hub[0]), py(course.hub[1])];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${course.code} concept map`}
      className={cn('block h-auto w-full', className)}
    >
      {course.concepts.map((c) => (
        <line key={`spoke-${c.id}`} x1={hx} y1={hy} x2={px(c.x)} y2={py(c.y)} className="stroke-moss-100" strokeWidth={1} />
      ))}
      {course.links.map(([from, to]) => {
        const a = at.get(from);
        const b = at.get(to);
        if (!a || !b) return null;
        return <line key={`${from}>${to}`} x1={px(a.x)} y1={py(a.y)} x2={px(b.x)} y2={py(b.y)} className="stroke-moss-300" strokeWidth={1.6} />;
      })}
      <circle cx={hx} cy={hy} r={HUB_R} fill={course.color} />
      <text x={hx} y={hy - HUB_R - 6} textAnchor="middle" className="fill-moss-900 font-sans text-md font-bold">
        {course.code}
      </text>
      {course.concepts.map((c) => {
        const on = c.name === focus;
        const mastery = scores[c.name] ?? c.mastery;
        const [x, y] = [px(c.x), py(c.y)];
        return (
          <g key={c.id} data-concept={c.name} data-tier={tierFor(mastery)}>
            {on && <circle cx={x} cy={y} r={R + 7} fill="none" className="stroke-state-struggle" strokeWidth={2} />}
            <circle cx={x} cy={y} r={R} fill={MASTERY_PALETTE[tierFor(mastery)]} className="[transition:fill_700ms_var(--ease-out)]" />
            <text x={x} y={y + R + 14} textAnchor="middle" className={cn('font-sans text-sm', on ? 'fill-moss-900 font-bold' : 'fill-moss-700 font-medium')}>
              {c.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The four tiers and how many of a course's concepts sit in each. */
export function TierLegend({ counts }: { counts?: PhoneCourse['counts'] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-3.5 gap-y-2 p-0">
      {LEGEND_ITEMS.map(({ tier, label }) => (
        <li key={tier} className="flex items-center gap-1.5 text-sm font-semibold text-moss-700">
          <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: MASTERY_PALETTE[tier] }} />
          {label}
          {counts && <span className="text-moss-500">{counts[tier]}</span>}
        </li>
      ))}
    </ul>
  );
}
