"use client";
/**
 * Concept search, in the stage's bottom bar: a magnifier among the graph's
 * controls. Pressed, the shared search field (`ui/SearchField`, bare: the bar
 * is its frame) slides open in its place, the button beside it turning into
 * its close; the bar grows leftward, away from the Report button. The graph
 * keeps only what matches and the matching concepts list above the bar, by
 * the same rule (`conceptModel.matchesQuery`: a concept's name or its
 * course). Enter or a click opens the first / that concept's card beside its
 * node, and the list steps aside until the search changes. Escape, or the
 * close button, clears and closes it; so does leaving it empty.
 */
import React from "react";
import { Icon } from "../Icon";
import { SearchField } from "@/components/ui";
import type { GraphNode } from "@/lib/data";
import { cn } from "@/lib/cn";
import { matchesQuery } from "../graph/concept/conceptModel";

/** A button in the stage's bottom bar (the zoom controls draw the same). */
export const BAR_BUTTON =
  "w-7.5 h-6.5 rounded-xs grid place-items-center text-text bg-transparent border-0 cursor-pointer hover:bg-bg-subtle";

/** Results listed above the bar. */
const MAX_RESULTS = 6;

export function StageSearch({ nodes, query, onQuery, onOpen }: {
  /** Every node, unfiltered: results come from these (never a course root). */
  nodes: GraphNode[];
  query: string;
  onQuery: (q: string) => void;
  onOpen: (n: GraphNode) => void;
}) {
  const [open, setOpen] = React.useState(false);
  // The search a result was picked from: its list stays out of the way.
  const [pickedFrom, setPickedFrom] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const searching = query.trim() !== "";
  const results = React.useMemo(
    () => (searching ? nodes.filter((n) => !n.is_subject_root && matchesQuery(n, query)).slice(0, MAX_RESULTS) : []),
    [nodes, query, searching],
  );
  const close = () => {
    setOpen(false);
    onQuery("");
  };
  const pick = (n: GraphNode) => {
    setPickedFrom(query);
    onOpen(n);
  };

  return (
    <div data-testid="stage-search" className="relative flex items-center">
      <div
        className={cn(
          "overflow-hidden flex motion-safe:[transition:width_var(--dur)_var(--ease-out)]",
          open ? "w-48" : "w-0",
        )}
      >
        <SearchField
          variant="bare"
          size="sm"
          label="Search concepts"
          placeholder="Search concepts…"
          testid="stage-search-input"
          clearable={false}
          inputRef={input}
          value={query}
          onChange={onQuery}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // Clears AND closes, in one press (the bar has nothing else
              // for a second Escape to do).
              e.preventDefault();
              close();
            }
            if (e.key === "Enter" && results[0]) pick(results[0]);
          }}
          inputProps={{
            tabIndex: open ? 0 : -1,
            onBlur: () => {
              if (!query.trim()) setOpen(false);
            },
          }}
          className="w-48 shrink-0 h-6.5 pl-1.5 pr-1"
        />
      </div>
      <button
        type="button"
        data-testid="stage-search-toggle"
        aria-label={open ? "Close search" : "Search concepts"}
        title={open ? "Close search" : "Search concepts"}
        aria-expanded={open}
        onClick={() => {
          if (open) return close();
          setOpen(true);
          input.current?.focus();
        }}
        className={BAR_BUTTON}
      >
        <Icon name={open ? "x" : "search"} size={13} />
      </button>

      {open && searching && pickedFrom !== query && (
        <div
          data-testid="stage-search-results"
          className="absolute bottom-full right-0 mb-3 w-72 p-1.5 bg-bg-panel border border-border rounded-md shadow-lg [animation:popover-in_var(--dur-fast)_var(--ease-out)] origin-bottom-right"
        >
          {results.length ? (
            <ul aria-label="Matching concepts" className="m-0 p-0 list-none flex flex-col">
              {results.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    data-testid={`stage-search-result-${n.id}`}
                    onClick={() => pick(n)}
                    className="w-full flex items-center gap-2 py-1.5 px-2 rounded-sm text-left bg-transparent border-0 cursor-pointer hover:bg-bg-subtle"
                  >
                    <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: n.color }} />
                    <span className="text-md truncate flex-1 min-w-0">{n.name}</span>
                    <span className="text-xs text-text-muted truncate max-w-28">{n.subject}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 py-1.5 px-2 text-sm text-text-muted">No concepts match.</p>
          )}
        </div>
      )}
    </div>
  );
}
