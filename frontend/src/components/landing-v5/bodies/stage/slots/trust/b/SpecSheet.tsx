'use client';

/**
 * The spec sheet: "The fine print, up front." One sheet of the app's panel
 * paper on the page, set like a hardware page's tech specs: a dark rule and
 * a small group tag open each group, then its rows (term, the value set
 * large, at most one plain line, and for three rows the thing itself: the
 * mastery scale and two settings drawn by the app's own controls).
 * No icons, no cards, no counts: every value is a fact the code makes true
 * (lib/landing/slots/trust-b/specs, its sources beside each).
 *
 * The header is the statement on the left and the one sentence on the
 * right, on the statement's baseline; the groups run the sheet's width
 * under it. The copy enters once (kit Entrance); each group then draws its
 * rule and lifts its tag and rows (./SpecGroup).
 */
import { useRef } from 'react';
import { D3, ENTER, LABEL, SENTENCE, WRAP, useEntrance } from '../../../../../kit';
import { SPEC_GROUPS, SPECS_LABEL, SPECS_SENTENCE, SPECS_STATEMENT } from '@/lib/landing/slots/trust-b/specs';
import { cn } from '@/lib/cn';
import { SpecGroup } from './SpecGroup';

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
          <div
            ref={copyRef}
            className={cn(ENTER.group, 'mb-[clamp(48px,_8vh,_80px)] grid items-end gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,_7fr)_minmax(0,_5fr)]')}
          >
            <div className="flex flex-col gap-4">
              <p className={cn(LABEL, ENTER.label)}>{SPECS_LABEL}</p>
              <h2 id={`${ID}-title`} className={cn(D3, ENTER.statement, 'max-w-[18ch]')}>
                {SPECS_STATEMENT}
              </h2>
            </div>
            <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[34ch] lg:pb-1.5')}>{SPECS_SENTENCE}</p>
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
