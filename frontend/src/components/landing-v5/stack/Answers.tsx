'use client';

/**
 * The questions a student asks first about an AI study tool, with the
 * answers closed until asked for: the title holds on the left, the list
 * opens on the right. Four of the page's FAQ (lib/landing/content); the rest
 * are a link away.
 */
import Link from 'next/link';
import { useState } from 'react';
import { FadeIn } from '@/components/landing/anim';
import { FAQS } from '@/lib/landing/content';
import { cn } from '@/lib/cn';
import { Copy, SECTION_Y, WRAP } from './parts';

/** Cheating, homework, "why not a chatbot", and what happens to your files. */
const PICKED = [0, 1, 2, 4].map((i) => FAQS[i]);

export function Answers() {
  const [open, setOpen] = useState(-1);
  return (
    <section id="faq" className={cn('relative z-1', SECTION_Y)}>
      <div className={cn(WRAP, 'grid items-start gap-x-16 gap-y-10 lg:grid-cols-[5fr_7fr]')}>
        <div className="flex flex-col gap-6 lg:sticky lg:top-[120px]">
          <Copy label="Straight answers" lead="Honest answers" accent="about AI.">
            Sapling exists because AI should deepen your understanding, not replace it.
          </Copy>
          <FadeIn delay={300}>
            <Link href="/faq" className="text-lg font-semibold text-brand-forest underline underline-offset-4">Read the full FAQ</Link>
          </FadeIn>
        </div>

        <FadeIn delay={120} className="border-t border-moss-200">
          {PICKED.map((faq, i) => {
            const on = open === i;
            return (
              <div key={faq.q} className="border-b border-moss-200">
                <h3 className="m-0">
                  <button
                    type="button"
                    aria-expanded={on}
                    aria-controls={`landing-answer-${i}`}
                    data-testid={`landing-faq-${i}`}
                    onClick={() => setOpen(on ? -1 : i)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-5 border-0 bg-transparent px-1 py-6 text-left"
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
                  id={`landing-answer-${i}`}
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
        </FadeIn>
      </div>
    </section>
  );
}
