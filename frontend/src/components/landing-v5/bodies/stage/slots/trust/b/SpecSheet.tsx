'use client';

/**
 * "Sapling at a glance": the spec sheet. One sheet of the app's panel paper
 * on the page, set like a hardware page's tech specs: a narrow column of
 * group headings, a wide column of rows (term, the value set large, one
 * plain line), a dark rule opening each group and hairlines between rows.
 * No icons, no cards, no counts: every value is a fact the code makes true
 * (lib/landing/slots/trust-b/specs, file:line beside each).
 *
 * The header sits on the same two columns as the groups (the label where the
 * group headings stand, the statement where the values start), so the sheet
 * has two left edges and keeps them. The copy enters once (kit Entrance);
 * each group then draws its rule and lifts its rows (./SpecGroup).
 */
import { useRef } from 'react';
import { D3, ENTER, LABEL, SENTENCE, WRAP, useEntrance } from '../../../../../kit';
import { SPEC_GROUPS, SPECS_LABEL, SPECS_SENTENCE, SPECS_STATEMENT } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';
import { SHEET_GRID, SpecGroup } from './SpecGroup';

const ID = 'at-a-glance';

export function SpecSheet() {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  return (
    <section
      id={ID}
      aria-labelledby={`${ID}-title`}
      data-testid="spec-sheet"
      className="relative z-1 py-[clamp(40px,_7vh,_80px)] max-sm:py-0"
    >
      <div className={cn(WRAP, 'max-sm:px-0')}>
        <div className="rounded-xl border border-moss-100 bg-bg-panel px-[clamp(22px,_4.4vw,_72px)] pb-[clamp(32px,_6vh,_64px)] pt-[clamp(48px,_9vh,_96px)] max-sm:rounded-none max-sm:border-x-0">
          <div ref={copyRef} className={cn(ENTER.group, SHEET_GRID, 'mb-[clamp(40px,_7vh,_72px)] gap-y-4')}>
            <p className={cn(LABEL, ENTER.label, 'lg:pt-3')}>{SPECS_LABEL}</p>
            <div className="flex flex-col gap-4">
              <h2 id={`${ID}-title`} className={cn(D3, ENTER.statement, 'max-w-[18ch]')}>
                {SPECS_STATEMENT}
              </h2>
              <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[40ch]')}>{SPECS_SENTENCE}</p>
            </div>
          </div>
          <div className="flex flex-col gap-[clamp(32px,_5vh,_56px)]">
            {SPEC_GROUPS.map((group) => (
              <SpecGroup key={group.id} group={group} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
