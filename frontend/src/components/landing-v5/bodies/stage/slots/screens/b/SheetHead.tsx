'use client';

/**
 * A desk sheet's label strip (screens variant b): the page's icon and name,
 * as the app's navigation draws them (components/Icon, the Study hub's cards
 * glyph for Flashcards), on the sheet's top edge. The same strip heads the
 * phone's pile, a step larger. Hidden from assistive technology: the sheet
 * carries the name.
 */
import { Icon } from '@/components/Icon';
import { Glyph } from '@/components/study/hubUi';
import { cn } from '@/lib/cn';
import type { DeskWindow } from './layout';

const SIZE = {
  desk: { strip: 'h-9 gap-2 px-3.5 text-sm', icon: 14 },
  pile: { strip: 'h-11 gap-2.5 px-4 text-base', icon: 16 },
} as const;

export function SheetHead({ win, size }: { win: DeskWindow; size: keyof typeof SIZE }) {
  const s = SIZE[size];
  return (
    <p aria-hidden className={cn('m-0 flex shrink-0 items-center border-b border-border bg-bg-panel font-sans font-semibold text-text', s.strip)}>
      <span className="grid text-brand-forest">{win.icon === 'cards' ? <Glyph name="cards" size={s.icon} /> : <Icon name={win.icon} size={s.icon} />}</span>
      {win.label}
    </p>
  );
}
