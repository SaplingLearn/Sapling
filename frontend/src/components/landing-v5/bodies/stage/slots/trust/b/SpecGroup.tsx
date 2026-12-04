'use client';

/**
 * One group of the spec sheet: a dark rule, the group's heading (the
 * group's lead, larger than any value in it), then its three rows across the
 * sheet as a description list, hairlines standing between them like a
 * spec table's columns. On a phone the rows stack, term over value, parted
 * by hairlines.
 *
 * Entrance (useSheetEntrance): the rule draws from the left over
 * --dur-slower, then the heading and rows fade and rise 8 px one after
 * another on --ease-out. Opacity, translate and scale only. Never armed
 * under reduced motion, so the still sheet is complete.
 */
import { useRef } from 'react';
import type { SpecGroup as Group, Spec } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';
import { MasteryScale } from './MasteryScale';
import { useSheetEntrance } from './useSheetEntrance';

/** Fades and rises once the group is "in"; hidden while armed. */
const LIFT = cn(
  'group-data-[enter="armed"]/spec:translate-y-2 group-data-[enter="armed"]/spec:opacity-0',
  'group-data-[enter="in"]/spec:[transition:opacity_var(--dur-slower)_var(--ease-out),_translate_var(--dur-slower)_var(--ease-out)]',
);

const RULE = cn(
  'absolute inset-x-0 top-0 h-px origin-left bg-moss-900',
  'group-data-[enter="armed"]/spec:scale-x-0',
  'group-data-[enter="in"]/spec:[transition:scale_var(--dur-slower)_var(--ease-out)]',
);

const ROW = cn(
  'flex min-w-0 flex-col gap-2 py-6',
  // Phone: stacked, a hairline between rows.
  'max-md:border-t max-md:border-moss-200 max-md:first:border-t-0 max-md:first:pt-0',
  // From md: three across, a hairline between columns.
  'md:border-l md:border-moss-200 md:py-1 md:px-[clamp(20px,_2.6vw,_40px)] md:first:border-l-0 md:first:pl-0 md:last:pr-0',
  LIFT,
);

/** The heading leads its group, a step above the row figures. */
const HEADING = 'm-0 font-display text-[length:clamp(1.625rem,_2.4vw,_2.25rem)] font-semibold leading-[1.1] tracking-[-0.02em] text-moss-900';
const FIGURE = 'm-0 font-display text-[length:clamp(1.25rem,_1.6vw,_1.5rem)] font-semibold leading-[1.2] tracking-[-0.01em] text-moss-900 text-balance';

/** The stagger: the heading first, then each row. */
const delay = (step: number) => ({ transitionDelay: `${120 + step * 90}ms` });

function Row({ spec, index }: { spec: Spec; index: number }) {
  return (
    <div className={ROW} style={delay(index + 1)} data-testid="spec-row">
      <dt className="font-sans text-base font-semibold leading-[1.3] text-brand-forest">{spec.term}</dt>
      <dd className="m-0 flex flex-col gap-2">
        <p className={FIGURE}>{spec.figure}</p>
        {spec.scale && <MasteryScale />}
        {spec.note && <p className="m-0 max-w-[34ch] font-sans text-lg leading-[1.5] text-moss-700 text-pretty">{spec.note}</p>}
      </dd>
    </div>
  );
}

export function SpecGroup({ group }: { group: Group }) {
  const ref = useRef<HTMLDivElement>(null);
  useSheetEntrance(ref);
  const headingId = `spec-${group.id}`;
  return (
    <div ref={ref} className="group/spec relative pt-[clamp(20px,_3vh,_28px)]" data-testid={`spec-group-${group.id}`}>
      <span aria-hidden className={RULE} />
      <h3 id={headingId} className={cn(HEADING, LIFT, 'mb-[clamp(20px,_3.4vh,_32px)]')} style={delay(0)}>
        {group.heading}
      </h3>
      <dl aria-labelledby={headingId} className="m-0 grid md:grid-cols-3">
        {group.specs.map((spec, i) => (
          <Row key={spec.term} spec={spec} index={i} />
        ))}
      </dl>
    </div>
  );
}
