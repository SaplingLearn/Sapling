"use client";
/** What `useSuggestions` draws: under each line, what Clov would put there. */
import React from "react";

import { Button } from "../ui/Button";
import type { Suggestion, Spot, SuggestionsState } from "./useSuggestions";

/** How a new line is written, without the marks for what kind it is. */
const asRead = (text: string) => text.split("\n").map(line => line.replace(/^\s*(?:#{1,4}|[-*•])\s+/, "")).join("\n");

function One({ item: { id, edit }, spot, state }: { item: Suggestion; spot: Spot | undefined; state: SuggestionsState }) {
  const { boxOf, accept, reject } = state;
  const ref = React.useMemo(() => boxOf(id), [boxOf, id]);
  return (
    <div
      ref={ref} role="group" aria-label="Clov's suggestion" data-testid="notes-suggestion"
      className="absolute inset-x-0 z-7 flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5 px-3.5 border border-sap-300 rounded-md bg-leaf-50"
      style={{ top: spot?.top ?? 0, visibility: spot ? undefined : "hidden" }}
    >
      <p className="flex-1 min-w-60 m-0 font-serif text-lg leading-[1.6] whitespace-pre-wrap text-brand-forest">
        {spot?.stale ? (
          <span className="font-sans text-md text-ink-600">You changed this line, so this suggestion no longer fits.</span>
        ) : (
          <>
            {!edit.add && <span className="sr-only">Instead of: {edit.old}. Clov suggests: </span>}
            {edit.new ? asRead(edit.new) : <span className="font-sans text-md">Take this out</span>}
          </>
        )}
      </p>
      <span className="flex gap-1.5">
        {!spot?.stale && <Button size="sm" onClick={() => accept(id)}>Accept</Button>}
        <Button size="sm" variant="ghost" onClick={() => reject(id)}>{spot?.stale ? "Dismiss" : "Reject"}</Button>
      </span>
    </div>
  );
}

export function Suggestions({ state }: { state: SuggestionsState }) {
  if (!state.items.length) return null;
  return (
    <>
      <style>{state.css}</style>
      {state.items.map(item => <One key={item.id} item={item} spot={state.spots[item.id]} state={state} />)}
    </>
  );
}
