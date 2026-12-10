'use client';

/**
 * The waitlist drawing as UI art: the journal's `waitlist` motif in a 16/9
 * box, without the plate label (the screen has its own heading). It wears
 * DEFAULT_ART_STYLE like every other drawing. Decorative: the SVG is
 * aria-hidden, so the screen's heading and copy carry the meaning.
 *
 * Used by the landing page's beta dialog and by /pending. Callers add the
 * radius, border and any entrance animation through `className`.
 */

import { cn } from '@/lib/cn';

import { ArticleArt } from './ArticleArt';

export function WaitlistArt({ className }: { className?: string }) {
  return (
    <div data-testid="waitlist-art" className={cn('relative w-full aspect-video overflow-hidden', className)}>
      <ArticleArt art={{ kind: 'motif', motif: 'waitlist' }} label={false} />
    </div>
  );
}
