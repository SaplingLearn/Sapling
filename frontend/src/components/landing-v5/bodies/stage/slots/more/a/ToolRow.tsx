'use client';

/**
 * One row of the index: the tool's name at display size, its one line, and
 * its read-out (readouts: a fact from the sample its pane draws, such as
 * "Exam 2 in 3 days"), on a hairline rule; under them, when the row is open,
 * the tool's live pane (ToolPane) at its own height.
 *
 * The row is a disclosure (the accordion pattern): its heading holds a
 * button with aria-expanded and aria-controls, and the whole row is the
 * button's target and carries its focus ring (as the loop's rail does). The
 * button stays where it is whether the row is open or not, so focus is
 * never lost when a pane closes. The flashcards' pane takes focus itself
 * (it is where their keys are pressed).
 *
 * Craft from the rail, at display size: the number in its circle (filled
 * when open, at once), the name, the line beside it (under it on a phone),
 * and a forest marker that draws along the open row's rule (transform). The
 * read-out ends the row where a list of questions would put its toggle; a
 * small caret in it turns when the row opens. An opening pane's contents
 * come down 8 px into place as they fade in (transform and opacity, on the
 * motion tokens); closing is at once; reduced motion: no transitions.
 */
import { useState, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { cn } from '@/lib/cn';
import { STEP_NUMBER } from '../../../stepType';
import { READOUTS } from './readouts';
import { ToolPane } from './ToolPane';
import type { Tool } from './tools';

const HEAD = cn(
  'relative grid grid-cols-[minmax(0,_1fr)] items-center gap-x-6 gap-y-1.5 py-[clamp(18px,_2.6svh,_30px)]',
  'md:grid-cols-[minmax(0,_5fr)_minmax(0,_6fr)_auto]',
);
const BUTTON = cn(
  'flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 text-left outline-none',
  "after:absolute after:inset-x-[-12px] after:inset-y-1 after:rounded-lg after:content-['']",
  'focus-visible:after:outline-2 focus-visible:after:outline-offset-0 focus-visible:after:outline-brand-forest',
  'focus-visible:after:[outline-style:solid]',
);
const NAME = cn(
  'font-display text-[length:clamp(1.75rem,_3.1vw,_2.625rem)] font-semibold leading-[1.1] tracking-[-0.015em]',
  '[transition:color_var(--dur)_var(--ease-out)] motion-reduce:transition-none',
);
const LINE = cn(
  'm-0 pl-12 text-[length:clamp(15px,_1.15vw,_17px)] leading-[1.5] text-pretty md:col-start-2 md:row-start-1 md:pl-0',
  '[transition:color_var(--dur)_var(--ease-out)] motion-reduce:transition-none',
);
const READOUT = cn(
  'ml-12 inline-flex items-center gap-2 justify-self-start whitespace-nowrap rounded-full border px-3 py-1',
  'text-sm font-semibold tabular-nums leading-[1.4] md:col-start-3 md:row-start-1 md:ml-0 md:justify-self-end',
);
const CARET = 'h-3 w-3 shrink-0 [transition:transform_var(--dur)_var(--ease-out)] motion-reduce:transition-none';
const MARKER = cn(
  'pointer-events-none absolute inset-x-0 -top-px h-0.5 origin-left bg-brand-forest',
  '[transition:transform_var(--dur-slow)_var(--ease-out)] motion-reduce:transition-none',
);
/** The pane's contents come 8 px down into place as they fade in; a pane
 *  shown after being hidden starts from these again. */
const ARRIVE = cn(
  '[transition:transform_var(--dur-slow)_var(--ease-out),opacity_var(--dur-slow)_var(--ease-out)]',
  'starting:translate-y-[-8px] starting:opacity-0 motion-reduce:transition-none',
);

export interface ToolRowProps {
  tool: Tool;
  index: number;
  /** The visitor's choice (the button's state). */
  open: boolean;
  /** The pane is drawn open (it can lag `open` while its chunk arrives). */
  shown: boolean;
  /** The pane has been asked for (or warmed) once, so it is mounted, hidden
   *  until shown, and kept. */
  visited: boolean;
  phone: boolean;
  id: (part: 'head' | 'pane' | 'line' | 'readout') => string;
  headerRef: Ref<HTMLButtonElement>;
  onToggle: () => void;
  onKey: (e: KeyboardEvent<HTMLButtonElement>) => void;
  onWarm: () => void;
  onReady: () => void;
  /** Mount the pane at once when asked for (every row but the one open on
   *  arrival, which mounts as it nears the screen). */
  eager: boolean;
}

export function ToolRow(props: ToolRowProps) {
  const { tool, index, open, shown, visited, phone, id, headerRef, onToggle, onKey, onWarm, onReady, eager } = props;
  const [inPane, setInPane] = useState(false);
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setInPane(false);
  };
  return (
    // The header lands under the fixed nav when the page brings a row up.
    <li className="relative scroll-mt-24 border-t border-moss-200 last:border-b" data-open={open}>
      <span aria-hidden className={cn(MARKER, open ? 'scale-x-100' : 'scale-x-0')} />
      <div className={HEAD}>
        <h3 className="m-0">
          <button
            ref={headerRef}
            type="button"
            id={id('head')}
            aria-expanded={open}
            aria-controls={id('pane')}
            aria-describedby={`${id('line')} ${id('readout')}`}
            data-testid={`more-a-row-${tool.key}`}
            onClick={onToggle}
            onKeyDown={onKey}
            onPointerEnter={onWarm}
            onPointerDown={onWarm}
            onFocus={onWarm}
            className={cn(BUTTON, 'group')}
          >
            <span
              aria-hidden
              className={cn(STEP_NUMBER, 'h-8 w-8', open ? 'border-moss-900 bg-moss-900 text-white' : 'border-moss-200 bg-transparent text-moss-700')}
            >
              {index + 1}
            </span>
            <span className={cn(NAME, open ? 'text-moss-900' : 'text-moss-700 [@media(hover:hover)]:group-hover:text-moss-900')}>{tool.name}</span>
          </button>
        </h3>
        <p id={id('line')} className={cn(LINE, open ? 'text-moss-900' : 'text-moss-700')}>
          {tool.line}
        </p>
        <span id={id('readout')} data-testid={`more-a-readout-${tool.key}`} className={cn(READOUT, open ? 'border-moss-900 bg-moss-900 text-white' : 'border-moss-200 bg-moss-50 text-moss-900')}>
          {READOUTS[tool.key]}
          <svg aria-hidden viewBox="0 0 12 12" fill="none" className={cn(CARET, open && 'rotate-180')}>
            <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
      <div
        id={id('pane')}
        role="region"
        aria-labelledby={id('head')}
        hidden={!shown}
        tabIndex={tool.key === 'cards' ? 0 : undefined}
        aria-keyshortcuts={tool.key === 'cards' && !phone ? 'Space 1 2 3' : undefined}
        onFocus={() => setInPane(true)}
        onBlur={onBlur}
        data-testid={`more-a-pane-${tool.key}`}
        className="rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]"
      >
        {visited && (
          <div className={cn(ARRIVE, 'mb-[clamp(24px,_3.6svh,_44px)]')}>
            <ToolPane tool={tool.key} phone={phone} keys={shown && inPane && tool.key === 'cards'} onReady={onReady} eager={eager} />
          </div>
        )}
      </div>
    </li>
  );
}
