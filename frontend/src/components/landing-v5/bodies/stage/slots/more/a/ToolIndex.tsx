'use client';

/**
 * The index: five full-width rows, one per tool, each its name and its one
 * line, and the chosen row opened in place onto the tool's live pane (the
 * app's real component on the sample semester). One row is open at a time;
 * pressing the open row closes it. Calendar starts open. Nothing opens by
 * itself.
 *
 * It reads as an index, top to bottom, with no side column, so it is not a
 * second loop, and on a phone it is the same list with nothing to scroll
 * sideways. A row (ToolRow) is a disclosure: Tab reaches each header, Enter
 * or Space opens it, and the arrows, Home and End move between headers.
 *
 * The page never jumps under the visitor: the header they pressed stays put
 * on screen (useHeldHeader). A row picked for the first time opens once its
 * pane has been drawn (useShownPane), so it never opens onto an empty frame;
 * pointing at, touching or focusing a header fetches its pane ahead.
 */
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { preloadTool } from './ToolPane';
import { ToolRow } from './ToolRow';
import { TOOLS, headerForKey, type ToolKey } from './tools';
import { useHeldHeader } from './useHeldHeader';
import { usePhone } from './usePhone';
import { useShownPane } from './useShownPane';

/** The row open on arrival: the calendar, Exam 2 three days out. It is the
 *  middle row, so a visitor arriving sees rows above and below the open one
 *  and reads the section as a list, not as one screen. */
export const FIRST_OPEN = 2;

/** What the rows are, said once (the loop above has its own scope line). */
export const INDEX_NOTE = 'Each row opens the app’s own screen, on a sample semester.';

export function ToolIndex() {
  const base = useId();
  const phone = usePhone();
  const [active, setActive] = useState(FIRST_OPEN);
  const [visited, setVisited] = useState<ReadonlySet<ToolKey>>(() => new Set([TOOLS[FIRST_OPEN].key]));
  const { shown, onReady } = useShownPane(active, TOOLS.length);
  const headers = useRef<(HTMLButtonElement | null)[]>([]);
  const hold = useHeldHeader(headers, shown);

  const toggle = (i: number) => {
    hold(i);
    const key = TOOLS[i].key;
    setActive((a) => (a === i ? -1 : i));
    setVisited((v) => (v.has(key) ? v : new Set(v).add(key)));
  };

  const onKey = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = headerForKey(e.key, i);
    if (next === null) return;
    e.preventDefault();
    headers.current[next]?.focus();
  };

  return (
    <div data-testid="more-a-index">
      <ol className="m-0 list-none p-0">
        {TOOLS.map((tool, i) => (
          <ToolRow
            key={tool.key}
            tool={tool}
            index={i}
            open={i === active}
            shown={i === shown}
            visited={visited.has(tool.key)}
            phone={phone}
            id={(part) => `${base}-${part}-${tool.key}`}
            headerRef={(el) => {
              headers.current[i] = el;
            }}
            onToggle={() => toggle(i)}
            onKey={onKey(i)}
            onWarm={() => preloadTool(tool.key)}
            onReady={onReady[i]}
            eager={i !== FIRST_OPEN}
          />
        ))}
      </ol>
      <p className="m-0 mt-5 text-base leading-[1.45] text-moss-700">{INDEX_NOTE}</p>
    </div>
  );
}
