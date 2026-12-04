'use client';

/**
 * One group of the spec sheet: its heading in the sheet's narrow first
 * column, its rows as a description list in the wide one (two to a line from
 * a small tablet up, one on a phone, term over value). A dark rule opens the
 * group; hairlines part its rows.
 *
 * Entrance (useSheetEntrance): the group's rule draws from the left over
 * --dur-slower, then its rows fade and rise 8 px, one after another, on
 * --ease-out. Opacity, translate and scale only. Never armed under reduced
 * motion, so the still sheet is complete.
 */
import { useRef } from 'react';
import type { SpecGroup as Group, Spec } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';
import { MasteryScale } from './MasteryScale';
import { useSheetEntrance } from './useSheetEntrance';

/** The sheet's two columns, shared with its header so every left edge lines up. */
export const SHEET_GRID = 'grid gap-x-12 gap-y-1 lg:grid-cols-[minmax(0,_3fr)_minmax(0,_9fr)]';

const ROW = cn(
  'flex min-w-0 flex-col gap-2 border-t border-moss-200 py-6 max-sm:py-5',
  // The group's rule stands in for the first line's hairlines.
  'first:border-t-0 sm:[&:nth-child(2)]:border-t-0',
  'group-data-[enter="armed"]/spec:translate-y-2 group-data-[enter="armed"]/spec:opacity-0',
  'group-data-[enter="in"]/spec:[transition:opacity_var(--dur-slower)_var(--ease-out),_translate_var(--dur-slower)_var(--ease-out)]',
);

const RULE = cn(
  'absolute inset-x-0 top-0 h-px origin-left bg-moss-900',
  'group-data-[enter="armed"]/spec:scale-x-0',
  'group-data-[enter="in"]/spec:[transition:scale_900ms_var(--ease-out)]',
);

function Row({ spec, index }: { spec: Spec; index: number }) {
  return (
    <div className={ROW} style={{ transitionDelay: `${180 + index * 90}ms` }} data-testid="spec-row">
      <dt className="font-sans text-base font-semibold leading-[1.3] text-brand-forest">{spec.term}</dt>
      <dd className="m-0 flex flex-col gap-2">
        <p className="m-0 font-display text-[length:clamp(1.375rem,_1.9vw,_1.75rem)] font-semibold leading-[1.15] tracking-[-0.015em] text-moss-900 text-balance">
          {spec.figure}
        </p>
        {spec.scale && <MasteryScale />}
        <p className="m-0 max-w-[40ch] font-sans text-lg leading-[1.55] text-moss-700 text-pretty">{spec.note}</p>
      </dd>
    </div>
  );
}

export function SpecGroup({ group }: { group: Group }) {
  const ref = useRef<HTMLDivElement>(null);
  useSheetEntrance(ref);
  const headingId = `spec-${group.id}`;
  return (
    <div ref={ref} className={cn(SHEET_GRID, 'group/spec relative')} data-testid={`spec-group-${group.id}`}>
      <span aria-hidden className={RULE} />
      <h3 id={headingId} className="m-0 pt-6 font-display text-[length:clamp(1.25rem,_1.6vw,_1.5rem)] font-semibold leading-[1.2] tracking-[-0.01em] text-moss-900">
        {group.heading}
      </h3>
      <dl aria-labelledby={headingId} className="m-0 grid gap-x-12 sm:grid-cols-2">
        {group.specs.map((spec, i) => (
          <Row key={spec.term} spec={spec} index={i} />
        ))}
      </dl>
    </div>
  );
}
