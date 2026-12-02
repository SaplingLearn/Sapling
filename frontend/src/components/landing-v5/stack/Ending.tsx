'use client';

/**
 * The last thing on the page: the question and the button, on the page's
 * plain ground. The tree is the hero's alone, so it is not here again.
 */
import { Button } from '@/components/ui';
import { FadeIn } from '@/components/landing/anim';
import { cn } from '@/lib/cn';
import { Headline, SECTION_Y, WRAP } from './parts';

export function Ending({ onBeta, ctaLabel = 'Sign up for Beta Testing' }: { onBeta: () => void; ctaLabel?: string }) {
  return (
    <section id="cta" className={cn('relative z-1', SECTION_Y)}>
      <div className={cn(WRAP, 'flex flex-col items-center gap-8 text-center')}>
        <Headline lead="Ready to start" accent="growing?" />
        <FadeIn delay={260}>
          <Button variant="primary" size="xl" onClick={onBeta} data-testid="final-cta">
            {ctaLabel}
          </Button>
        </FadeIn>
      </div>
    </section>
  );
}
