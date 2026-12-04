'use client';

/**
 * The guardrails band: the page's one dark panel, on what an AI study tool
 * does with a student's answers. One label, one statement ("Your answers
 * are your own.", not the FAQ's line below it), three claims the code backs
 * (./Claims), and one proof: the tutor, asked for a graded answer, teaching
 * the method instead, with the Class intel switch the third claim names in
 * its real default state (./ProofFrame).
 *
 * A solid leaf-800 panel, nearly the window's width with the brand's hero
 * radius on a wide window and edge to edge on a phone; inside it the page's
 * own measure (WRAP), so its copy starts on the same line as every other
 * section's. The copy enters once (kit Entrance: the statement leads, the
 * claims follow); the frame has no entrance, its replay is the second beat.
 */
import { useRef } from 'react';
import { D3, ENTER, LABEL, WRAP, useEntrance } from '../../../../../kit';
import { GUARDRAILS_LABEL, GUARDRAILS_STATEMENT } from '@/lib/landing/slots/trust-a/guardrails';
import { cn } from '@/lib/cn';
import { Claims } from './Claims';
import { ProofFrame } from './ProofFrame';

const ID = 'guardrails';

export function Band() {
  const copyRef = useRef<HTMLDivElement>(null);
  useEntrance(copyRef);
  return (
    <section
      id={ID}
      aria-labelledby={`${ID}-title`}
      data-testid="guardrails"
      className="relative z-1 py-[clamp(24px,_5vh,_56px)] max-sm:py-0"
    >
      <div className="mx-[clamp(12px,_2.4vw,_40px)] rounded-xl bg-leaf-800 py-[clamp(56px,_10vh,_112px)] max-sm:mx-0 max-sm:rounded-none max-sm:py-16">
        <div className={cn(WRAP, 'grid items-start gap-x-16 gap-y-12 max-sm:gap-y-10 lg:grid-cols-[5fr_7fr]')}>
          <div ref={copyRef} className={cn(ENTER.group, 'flex flex-col gap-4')}>
            <p className={cn(LABEL, ENTER.label, 'text-leaf-100')}>{GUARDRAILS_LABEL}</p>
            <h2 id={`${ID}-title`} className={cn(D3, ENTER.statement, 'max-w-[14ch] text-moss-25')}>
              {GUARDRAILS_STATEMENT}
            </h2>
            <Claims className={cn(ENTER.sentence, 'mt-6')} />
          </div>
          <ProofFrame className="w-full min-w-0" />
        </div>
      </div>
    </section>
  );
}
