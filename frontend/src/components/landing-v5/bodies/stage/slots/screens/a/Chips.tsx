'use client';

/**
 * The tour's narrow picker (below 1024 px, where a 200 px rail would leave
 * the page too little room): the same pages as a row of chips above the
 * window, each with its nav icon, in a row that scrolls sideways on its own
 * (the page never does) and runs to the screen's edges, starting at the
 * page's gutter. The selected chip is filled; when the tour moves on by
 * itself, the row scrolls just enough to keep that chip in view, without
 * ever scrolling the page.
 */
import { useEffect, useRef } from 'react';
import { Icon } from '@/components/Icon';
import { cn } from '@/lib/cn';
import type { PickerProps } from './types';
import { useTabKeys } from './useTabKeys';

/** The page's side gutter (kit WRAP), as a bleed and as a padding. */
const BLEED = '-mx-[max(4.2vw,_22px)] px-[max(4.2vw,_22px)] scroll-px-[max(4.2vw,_22px)]';

const CHIP =
  'relative flex h-11 shrink-0 cursor-pointer touch-manipulation snap-start items-center gap-2 rounded-full border px-4 font-sans text-base transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest';

/** Scroll the row (only the row) so the chip is in view. */
function reveal(row: HTMLElement, chip: HTMLElement) {
  const pad = 24;
  const left = chip.offsetLeft - pad;
  const right = chip.offsetLeft + chip.offsetWidth + pad - row.clientWidth;
  if (row.scrollLeft > left) row.scrollTo({ left, behavior: 'smooth' });
  else if (row.scrollLeft < right) row.scrollTo({ left: right, behavior: 'smooth' });
}

export function Chips({ pages, index, tabId, panelId, onPick, onTakeOver, hairline }: PickerProps) {
  const { onKeyDown, tabRef } = useTabKeys(pages.length, index, onPick, 'horizontal');
  const row = useRef<HTMLDivElement>(null);
  const chips = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    const r = row.current;
    const c = chips.current[index];
    if (r && c && r.offsetParent !== null) reveal(r, c);
  }, [index]);

  return (
    <div ref={row} className={cn(BLEED, 'relative mb-3 snap-x overflow-x-auto overscroll-x-contain pb-1 pt-0.5 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden')}>
      <div
        role="tablist"
        aria-orientation="horizontal"
        aria-label="Pages of the app"
        className="flex w-max gap-2"
        onKeyDown={onKeyDown}
        onPointerDown={onTakeOver}
        onFocus={onTakeOver}
      >
        {pages.map((page, i) => {
          const active = i === index;
          return (
            <button
              key={page.href}
              ref={(el) => {
                chips.current[i] = el;
                tabRef(i)(el);
              }}
              type="button"
              role="tab"
              id={tabId(i)}
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => onPick(i)}
              className={cn(
                CHIP,
                active
                  ? 'border-brand-forest bg-brand-forest font-semibold text-white'
                  : 'border-moss-100 bg-bg-panel text-moss-700 hover:border-moss-200 hover:text-moss-900',
              )}
            >
              <Icon name={page.icon} size={15} />
              {page.label}
              {active && hairline}
            </button>
          );
        })}
      </div>
    </div>
  );
}
