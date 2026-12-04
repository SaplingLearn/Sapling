'use client';

/**
 * Everything else a student studies with, after the loop: the kit's index
 * (its label, statement and three rows, kit INDEX_ITEMS) on the page's
 * spine. Wide, the three rows are one index in the copy column, a hairline
 * over, between and under them, and one product crop hangs beside all three
 * from the spine's line: the study guide's reader (ThreadGuide), level with
 * the first row. On a phone the rows stack and the crop comes under its own
 * row, Study guides, the screen's width, as every frame above.
 *
 * The crop belongs to its row in the markup too (it is in the first item),
 * so the list reads three items; wide, that item is a subgrid across both
 * columns and the next two rows are placed under its name in the first.
 *
 * No entrance (the coda is simply there), D3 for the statement as for every
 * statement beside a frame, and the rows' names in the page's MARK step.
 *
 * Kit workaround: the kit's Index takes no display step, spine layout or
 * crop, and its GuideStrip always draws (and describes) the guide's
 * takeaways (kitIssues), so this composes the kit's pieces itself.
 */
import { cn } from '@/lib/cn';
import { D3, INDEX_ITEMS, LABEL, SECTION_Y_TIGHT, SENTENCE, WRAP, type IndexItem } from '../../kit';
import { MARK, SPINE } from './copy';
import { ThreadGuide } from './ThreadGuide';

/** One row: its name over its line, a hairline under it. */
function Row({ item, className }: { item: IndexItem; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2 border-b border-moss-200 py-6', className)}>
      <h3 className={cn(MARK, 'm-0 text-moss-900')}>{item.name}</h3>
      <p className={cn(SENTENCE, 'max-w-[42ch]')}>{item.line}</p>
    </div>
  );
}

export function ThreadAlso({ id = 'also' }: { id?: string }) {
  const [first, ...rest] = INDEX_ITEMS;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn('relative z-1', SECTION_Y_TIGHT)}>
      <div className={cn(WRAP, 'flex flex-col gap-[clamp(28px,_4vh,_48px)]')}>
        <div className="flex flex-col gap-4">
          <p className={LABEL}>Also in Sapling</p>
          <h2 id={`${id}-title`} className={cn(D3, 'max-w-[26ch]')}>
            Everything else you study with.
          </h2>
        </div>
        <ul className={cn(SPINE, 'm-0 list-none p-0 lg:grid-rows-[auto_auto_1fr]')}>
          {/* Placed, not flowed: an auto-placed span would never overlap the
              two rows placed in its first column, and would drop under them. */}
          <li className="lg:col-[1/span_2] lg:row-[1/span_3] lg:grid lg:grid-cols-subgrid lg:grid-rows-subgrid">
            {/* On a phone the crop's own edge is the seam under its row. */}
            <Row item={first} className="border-t max-lg:border-b-0 lg:col-start-1 lg:row-start-1 lg:self-start" />
            <ThreadGuide className="lg:col-start-2 lg:row-[1/span_3] lg:self-start" />
          </li>
          {rest.map((item, i) => (
            <li key={item.name} className={cn('lg:col-start-1 lg:self-start', i === 0 ? 'lg:row-start-2' : 'lg:row-start-3')}>
              <Row item={item} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
