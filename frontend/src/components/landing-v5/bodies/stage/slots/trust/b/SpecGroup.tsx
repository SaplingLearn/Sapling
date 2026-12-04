'use client';

/**
 * One group of the spec sheet, set as tech specs are: a dark rule, the
 * group's name as a small tag in a narrow left column, and its rows on the
 * right as a description list, each a term beside its value (the figure
 * on the term's baseline, one plain line under it, then what the row shows).
 * Hairlines part the rows. Below the wide window the tag sits above the
 * rows; on a phone each row stacks, term over value.
 *
 * Entrance (useSheetEntrance): the rule draws from the left over
 * --dur-slower, then the tag and rows fade and rise 8 px one after another
 * on --ease-out. Opacity, translate and scale only. Never armed under
 * reduced motion, so the still sheet is complete.
 */
import { useRef } from 'react';
import { LABEL } from '../../../../../kit';
import type { SpecGroup as Group, Spec } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';
import { Shows } from './Shows';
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
  'grid items-baseline gap-x-8 gap-y-1.5 border-t border-moss-200 py-6 first:border-t-0 max-sm:py-5',
  'sm:grid-cols-[minmax(0,_9rem)_minmax(0,_1fr)]',
  LIFT,
);

/** One line at every width from sm up: the value column is wide enough. */
const FIGURE = 'm-0 font-display text-[length:clamp(1.375rem,_1.9vw,_1.75rem)] font-semibold leading-[1.2] tracking-[-0.01em] text-moss-900 text-balance';

/** The stagger: the tag first, then each row. */
const delay = (step: number) => ({ transitionDelay: `${60 + step * 80}ms` });

function Row({ spec, index }: { spec: Spec; index: number }) {
  return (
    <div className={ROW} style={delay(index + 1)} data-testid="spec-row">
      <dt className="font-sans text-base font-semibold leading-[1.3] text-moss-700">{spec.term}</dt>
      <dd className="m-0 flex min-w-0 flex-col gap-1.5">
        <p className={FIGURE}>{spec.figure}</p>
        {spec.note && <p className="m-0 font-sans text-lg leading-[1.5] text-moss-700 text-pretty">{spec.note}</p>}
        {spec.shows && <Shows what={spec.shows} />}
      </dd>
    </div>
  );
}

export function SpecGroup({ group }: { group: Group }) {
  const ref = useRef<HTMLDivElement>(null);
  useSheetEntrance(ref);
  const headingId = `spec-${group.id}`;
  return (
    <div
      ref={ref}
      className="group/spec relative grid gap-x-12 lg:items-baseline lg:grid-cols-[minmax(0,_11rem)_minmax(0,_1fr)]"
      data-testid={`spec-group-${group.id}`}
    >
      <span aria-hidden className={RULE} />
      <h3 id={headingId} className={cn(LABEL, LIFT, 'pt-6 max-sm:pt-5 max-lg:pb-1')} style={delay(0)}>
        {group.heading}
      </h3>
      <dl aria-labelledby={headingId} className="m-0">
        {group.specs.map((spec, i) => (
          <Row key={spec.term} spec={spec} index={i} />
        ))}
      </dl>
    </div>
  );
}
