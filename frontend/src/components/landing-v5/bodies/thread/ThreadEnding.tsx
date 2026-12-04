'use client';

/**
 * The last thing on the page, as the kit's Ending says it (the largest
 * words, the beta's terms, one button), on the page's one colour field: a
 * solid leaf ground (no gradient, no tree: the tree is the hero's), a clear
 * step from the band's moss and the coda's paper, so the finale registers.
 * Its air holds three elements without a dead band. On a phone the button
 * runs the column's width.
 *
 * Kit workaround: the kit's Ending has no field or tone, and its button
 * cannot stretch on a phone (its centred column shrinks to its content)
 * (kitIssues), so this sets the kit's words on the kit's type itself.
 */
import { Button } from '@/components/ui';
import { cn } from '@/lib/cn';
import { BETA_TERMS, D1, SENTENCE, WRAP, type BodyProps } from '../../kit';
import { ENDING } from './copy';

export function ThreadEnding({ onBeta, ctaLabel, id = 'cta' }: BodyProps & { id?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="relative z-1 bg-leaf-100 py-[clamp(88px,_13vh,_136px)]">
      <div className={cn(WRAP, 'flex flex-col items-center gap-4 text-center')}>
        <h2 id={`${id}-title`} className={cn(D1, 'max-w-[18ch]')}>
          {ENDING}
        </h2>
        <p className={cn(SENTENCE, 'max-w-[44ch]')}>{BETA_TERMS}</p>
        <Button variant="primary" size="xl" onClick={onBeta} data-testid="final-cta" className="mt-[clamp(16px,_3vh,_28px)] max-sm:w-full max-sm:justify-center">
          {ctaLabel ?? 'Join the beta'}
        </Button>
      </div>
    </section>
  );
}
