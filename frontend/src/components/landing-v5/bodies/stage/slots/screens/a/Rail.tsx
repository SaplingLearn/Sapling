'use client';

/**
 * The tour's wide picker: the app's sidebar, open, as the left column of the
 * window. The app's own nav list (its sections, labels and icons, through
 * lib/landing/slots/screens-a/pages) drawn the way the app's rail draws it
 * (components/SideNav: the wordmark over a rule, the section labels, 38 px
 * rows with a 15 px icon and 13 px label, the selected row a flat light
 * fill, the account block under a rule), as a vertical tab list whose tabs
 * show the pages. The real SideNav is not mounted here: its rows are links
 * into a signed-in app.
 *
 * The account block names no one: the page's student is a sample, and a
 * name there would read as a real person's.
 *
 * The rail's fill is the brand's forest, a step darker than the app's
 * rail (--sidenav-bg is 4.23:1 under white, short of AA; the forest is
 * 7.4:1, and 5:1 under the selected row's fill).
 */
import { Fragment } from 'react';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { cn } from '@/lib/cn';
import type { PickerProps } from './types';
import { useTabKeys } from './useTabKeys';

const ROW =
  'relative flex min-h-9.5 w-full cursor-pointer items-center gap-2.5 rounded-xs border-0 px-3 py-1.5 text-left font-sans text-md text-white transition-[background-color] duration-[var(--dur-fast)] ease-[var(--ease)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white';

export function Rail({ pages, sections, index, tabId, panelId, onPick, onTakeOver, hairline }: PickerProps) {
  const { onKeyDown, tabRef } = useTabKeys(pages.length, index, onPick, 'vertical');
  const at = new Map(pages.map((p, i) => [p.href, i]));
  return (
    <div className="absolute inset-y-0 left-0 hidden w-[200px] flex-col px-2.5 py-4 text-white lg:flex">
      <div aria-hidden className="relative mb-2 box-content h-[34px] shrink-0 border-b border-white/15 pb-3.5 pl-1.5">
        <SaplingWordmark width={112} decorative tone="light" />
      </div>
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Pages of the app"
        className="flex min-h-0 flex-1 flex-col gap-px"
        onKeyDown={onKeyDown}
        onPointerDown={onTakeOver}
        onFocus={onTakeOver}
      >
        {sections.map((section) => (
          <Fragment key={section.label}>
            <div aria-hidden className="flex h-[35px] shrink-0 items-end px-2.5 pb-1.5 font-sans text-md font-semibold leading-[17px] text-white/80">
              {section.label}
            </div>
            {section.items.map((item) => {
              const i = at.get(item.href) ?? 0;
              const active = i === index;
              return (
                <button
                  key={item.href}
                  ref={tabRef(i)}
                  type="button"
                  role="tab"
                  id={tabId(i)}
                  aria-selected={active}
                  aria-controls={panelId}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onPick(i)}
                  className={cn(ROW, active ? 'bg-white/16 font-semibold' : 'bg-transparent hover:bg-white/8')}
                >
                  <Icon name={item.icon} size={15} />
                  <span className="flex-1">{item.label}</span>
                  {active && hairline}
                </button>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex shrink-0 items-center gap-2.5 border-t border-white/15 px-3 pb-1 pt-3">
        <Avatar name="Sample student" size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-sans text-md font-semibold">Sample student</span>
          <span className="block font-sans text-xs text-white/80">Fall 2026</span>
        </span>
      </div>
    </div>
  );
}
