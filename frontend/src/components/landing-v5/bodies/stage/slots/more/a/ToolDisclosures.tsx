'use client';

/**
 * The index on a phone (and any window too narrow for the list and the pane
 * side by side): each tool a disclosure, its row a button that opens the
 * tool's pane under it, at the phone's own layout (ToolPane `phone`): the
 * agenda, not the month; the library's cards one under another; never the
 * wide pane scaled down. Study guides opens open, so the section is never
 * bare; the others open on a tap, each on its own (opening one moves
 * nothing above it).
 *
 * A pane, once opened, is kept when closed (hidden), so a review half done
 * is where it was when reopened. It arrives with a short fade (opacity, so
 * nothing slides); reduced motion: none.
 */
import { useId, useState, type FocusEvent } from 'react';
import { SCOPE_LINE } from '@/lib/landing/bodies/stage/story';
import { cn } from '@/lib/cn';
import { ToolPane, preloadTool } from './ToolPane';
import { ToolRule, ToolText } from './ToolText';
import { TOOLS, type ToolKey } from './tools';

const ROW =
  'flex min-h-11 w-full cursor-pointer touch-manipulation items-start justify-between gap-4 border-0 bg-transparent pb-3.5 pt-5 text-left [@media(hover:hover)]:hover:[&_[data-part="name"]]:text-moss-700';
const ARRIVE = 'animate-[fade-in_180ms_var(--ease-out)_both] motion-reduce:animate-none';

function Chevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'mt-2 size-2.5 shrink-0 rotate-45 border-b-2 border-r-2 border-moss-700 transition-transform duration-200 ease-(--ease-out) motion-reduce:transition-none',
        open && '-rotate-135 mt-3.5',
      )}
    />
  );
}

export function ToolDisclosures() {
  const base = useId();
  const [open, setOpen] = useState<ReadonlySet<ToolKey>>(() => new Set<ToolKey>(['guide']));
  const [seen, setSeen] = useState<ReadonlySet<ToolKey>>(() => new Set<ToolKey>(['guide']));
  const [inCards, setInCards] = useState(false);

  const toggle = (key: ToolKey) => {
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setSeen((s) => (s.has(key) ? s : new Set(s).add(key)));
  };
  const onCardsBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInCards(false);
  };

  return (
    <div className="flex flex-col gap-4" data-testid="more-a-disclosures">
      <ul className="m-0 list-none p-0">
        {TOOLS.map((tool) => {
          const isOpen = open.has(tool.key);
          const region = `${base}-${tool.key}`;
          const cards = tool.key === 'cards';
          return (
            <li key={tool.key}>
              <h3 className="m-0">
                <button type="button" aria-expanded={isOpen} aria-controls={region} onClick={() => toggle(tool.key)} onFocus={() => preloadTool(tool.key)} onPointerDown={() => preloadTool(tool.key)} className={ROW}>
                  <span className="flex min-w-0 flex-col">
                    <ToolText tool={tool} on={isOpen} />
                  </span>
                  <Chevron open={isOpen} />
                </button>
              </h3>
              <ToolRule on={isOpen} />
              <div
                id={region}
                hidden={!isOpen}
                tabIndex={cards ? 0 : undefined}
                aria-label={cards ? `${tool.name}: Space flips the card, 1, 2 and 3 rate it` : undefined}
                onFocus={cards ? () => setInCards(true) : undefined}
                onBlur={cards ? onCardsBlur : undefined}
                className={cn('rounded-xl pb-4 pt-5', ARRIVE)}
              >
                {seen.has(tool.key) && <ToolPane tool={tool.key} phone keys={cards && isOpen && inCards} />}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="m-0 text-base leading-[1.45] text-moss-700">{SCOPE_LINE}</p>
    </div>
  );
}
