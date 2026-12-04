'use client';

/**
 * Everything else a student studies with, as a quiet beat after the product
 * frames, in the manner of a feature index: a name and one line each, each a
 * fact the app supports. Two variants:
 *
 *   - `list` (default): the three as plain text rows, a hairline between.
 *   - `guide`: study guides lead with their own surface (kit/GuideStrip, the
 *     real reader on a sample guide), under their row; flashcards and notes
 *     follow as one row each. The product carries the richness, not cards.
 */
import type { ReactNode } from 'react';
import { GuideStrip } from './GuideStrip';
import { LandingSection, type SectionSpacing } from './LandingSection';
import { SENTENCE } from './typography';

export interface IndexItem {
  name: string;
  line: string;
}

export const INDEX_ITEMS: readonly IndexItem[] = [
  { name: 'Study guides', line: 'For an exam, an assignment or the whole course.' },
  { name: 'Flashcards', line: 'Scheduled to come back before you forget them.' },
  { name: 'Notes', line: 'Linked to the concepts they cover.' },
];

export interface IndexProps {
  id?: string;
  label?: string;
  statement?: ReactNode;
  items?: readonly IndexItem[];
  /** `list` (default) or `guide`: see above. */
  variant?: 'list' | 'guide';
  /** Default tight. */
  spacing?: SectionSpacing;
  /** The copy's entrance (default true). */
  entrance?: boolean;
  className?: string;
}

const NAME = 'm-0 font-display text-[length:clamp(1.25rem,_1.7vw,_1.5rem)] font-semibold leading-[1.25] tracking-[-0.01em] text-moss-900';

function Row({ item }: { item: IndexItem }) {
  return (
    <div className="grid items-baseline gap-x-8 gap-y-1 sm:grid-cols-[13rem_1fr]">
      <h3 className={NAME}>{item.name}</h3>
      <p className={SENTENCE}>{item.line}</p>
    </div>
  );
}

export function Index({
  id = 'also',
  label = 'Also in Sapling',
  statement = 'Everything else you study with.',
  items = INDEX_ITEMS,
  variant = 'list',
  spacing = 'tight',
  entrance = true,
  className,
}: IndexProps) {
  const [first, ...rest] = items;
  return (
    <LandingSection
      id={id}
      label={label}
      statement={statement}
      layout="text"
      step="d2"
      spacing={spacing}
      entrance={entrance}
      className={className}
      pieceClassName={variant === 'guide' ? 'max-w-[1040px]' : 'max-w-[880px]'}
    >
      <ul className="m-0 list-none border-t border-moss-200 p-0" data-variant={variant}>
        {variant === 'guide' && first ? (
          <>
            <li className="flex flex-col gap-5 border-b border-moss-200 py-5">
              <Row item={first} />
              <GuideStrip />
            </li>
            {rest.map((item) => (
              <li key={item.name} className="border-b border-moss-200 py-5">
                <Row item={item} />
              </li>
            ))}
          </>
        ) : (
          items.map((item) => (
            <li key={item.name} className="border-b border-moss-200 py-5">
              <Row item={item} />
            </li>
          ))
        )}
      </ul>
    </LandingSection>
  );
}
