'use client';

/**
 * The questions a student asks first about an AI study tool, answers closed
 * until asked for: whether it is cheating, what happens when the AI is
 * wrong, how it differs from ChatGPT, and what happens to their files (the
 * two fears students rank first, then the two comparisons). The statement is
 * the guardrail itself. Four of the page's FAQ (lib/landing/content); the
 * rest are a link away.
 *
 * The statement stands alone above the answers; the
 * answers run under it at a reading measure, then the link
 * to the rest. Tight air: it is the page's tail.
 */
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { FAQS, type Faq } from '@/lib/landing/content';
import { cn } from '@/lib/cn';
import { THINK } from '../squirrel/poses/think';
import { Squirrel } from '../squirrel/Squirrel';
import { LandingSection, type SectionSpacing } from './LandingSection';
import { TOUCH_LINK } from './typography';

/** Cheating, "what if the AI gets something wrong?", ChatGPT, your files. */
export const ANSWER_PICKS = [0, 7, 2, 4] as const;

export interface AnswersProps {
  id?: string;
  statement?: ReactNode;
  sentence?: ReactNode;
  /** Which of FAQS, in order (default ANSWER_PICKS). */
  picks?: readonly number[];
  /** Default tight. */
  spacing?: SectionSpacing;
  /** The copy's entrance (default true). */
  entrance?: boolean;
  /** Sapling's squirrel, thinking, on the questions' top rule. */
  squirrel?: boolean;
  className?: string;
}

const SQUIRREL = { think: THINK };

/** On a phone the statement runs the column's whole width, and the squirrel
 *  on the questions' top rule (56 px tall, at the column's right edge) rose
 *  into the statement's own row: at 360 px and under the last letters were
 *  drawn under it. Narrowing the statement's box instead brought the words
 *  down by a quarter on a 320 px phone, and at the step's size they still
 *  touched the squirrel on a 390 px one. So on a phone the questions start
 *  36 px lower: with the section's own gap (28 px at least) the squirrel's
 *  head stands clear below the statement's line, and the statement keeps
 *  the step's size at every width. A wide window's statement ends far to
 *  the squirrel's left, on the same row. */
const UNDER_STATEMENT = 'max-sm:mt-9';

/** The squirrel on the questions' top rule. Its height is in px on a
 *  phone, not the type's rem: a reader who raises the text size grows the
 *  room under the statement (UNDER_STATEMENT), and a squirrel that grew
 *  with it by half again stood back in the statement's last word. */
const ON_RULE = 'absolute bottom-full right-1 h-[56px] w-auto sm:right-6 sm:h-[clamp(64px,_7vw,_104px)]';

function Accordion({ faqs, id, squirrel }: { faqs: Faq[]; id: string; squirrel: boolean }) {
  const [open, setOpen] = useState(-1);
  return (
    <div className="relative w-full border-t border-moss-200">
      {squirrel && <Squirrel pose="think" poses={SQUIRREL} centred testId="squirrel-answers" className={ON_RULE} />}
      {faqs.map((faq, i) => {
        const on = open === i;
        return (
          <div key={faq.q} className="border-b border-moss-200">
            <h3 className="m-0">
              <button
                type="button"
                aria-expanded={on}
                aria-controls={`${id}-answer-${i}`}
                data-testid={`landing-faq-${i}`}
                onClick={() => setOpen(on ? -1 : i)}
                className="group flex min-h-20 w-full cursor-pointer items-center justify-between gap-5 border-0 bg-transparent px-1 py-5 text-left"
              >
                <span className={cn('font-display text-[length:clamp(1.25rem,_1.7vw,_1.5rem)] font-semibold leading-[1.25] tracking-[-0.01em] [transition:color_var(--dur)_var(--ease-out)]', on ? 'text-brand-forest' : 'text-moss-900')}>
                  {faq.q}
                </span>
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-moss-200 [transition:rotate_var(--dur-slow)_var(--ease-out),_background-color_var(--dur)_ease]', on ? 'rotate-45 bg-leaf-50' : 'bg-transparent group-hover:bg-leaf-50')}>
                  <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" className="stroke-brand-forest" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </button>
            </h3>
            <div
              id={`${id}-answer-${i}`}
              aria-hidden={!on}
              className={cn('grid [transition:grid-template-rows_450ms_var(--ease-out),_opacity_350ms_ease]', on ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
            >
              <div className="overflow-hidden">
                <p className="m-0 max-w-[62ch] pb-7 pl-1 pr-12 text-[17px] leading-[1.7] text-moss-700">{faq.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Answers({
  id = 'answers',
  statement = 'Common questions',
  sentence,
  picks = ANSWER_PICKS,
  spacing = 'tight',
  entrance = true,
  squirrel = false,
  className,
}: AnswersProps) {
  const faqs = picks.map((i) => FAQS[i]).filter(Boolean);
  return (
    <LandingSection
      id={id}
      statement={statement}
      sentence={sentence}
      layout="text"
      spacing={spacing}
      entrance={entrance}
      className={className}
      pieceClassName={cn('flex max-w-[880px] flex-col items-start gap-6', squirrel && UNDER_STATEMENT)}
    >
      <Accordion faqs={faqs} id={id} squirrel={squirrel} />
      <Link href="/faq" className={cn('text-lg font-semibold text-brand-forest underline underline-offset-4', TOUCH_LINK)}>
        Read the full FAQ
      </Link>
    </LandingSection>
  );
}
