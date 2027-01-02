"use client";
/** Find in the document: over the top right of its pages. */
import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { fieldClass } from "@/components/ui/field";
import { cn } from "@/lib/cn";

import type { Find } from "./useFind";

function said({ query, hits, at, searching }: Find): string {
  if (!query.trim()) return "";
  if (at !== null) return `${at + 1} of ${hits.length}`;
  return searching ? "Searching" : "No matches";
}

function Tool({ label, icon, off = false, onClick, testid }: {
  label: string; icon: "chevron-up" | "chevron-down" | "x"; off?: boolean; onClick: () => void; testid: string;
}) {
  return (
    <Button variant="ghost" className="size-8 shrink-0 justify-center p-0" aria-label={label} title={label} aria-disabled={off} data-testid={testid} onClick={() => { if (!off) onClick(); }}>
      <Icon name={icon} size={15} />
    </Button>
  );
}

export function FindBar({ find, inputRef, onClose }: {
  find: Find;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
}) {
  const none = !find.hits.length;
  return (
    <div role="search" className="absolute top-2 inset-x-2 z-10 flex items-center gap-1 rounded-md border border-border-strong bg-bg-panel p-1.5 shadow-md @lg:left-auto @lg:right-5">
      <input
        ref={inputRef}
        autoFocus
        aria-label="Find in this document"
        placeholder="Find in this document"
        autoComplete="off"
        data-testid="original-find-input"
        value={find.query}
        onChange={e => find.change(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); find.move(e.shiftKey ? -1 : 1); }
          if (e.key === "Escape") { e.preventDefault(); onClose(); }
        }}
        className={cn(fieldClass, "min-w-0 flex-1 @lg:w-56 @lg:flex-none")}
      />
      <span role="status" data-testid="original-find-count" className="min-w-20 shrink-0 text-center text-md text-text-dim tabular-nums whitespace-nowrap">{said(find)}</span>
      <Tool label="Previous match" icon="chevron-up" off={none} onClick={() => find.move(-1)} testid="original-find-previous" />
      <Tool label="Next match" icon="chevron-down" off={none} onClick={() => find.move(1)} testid="original-find-next" />
      <Tool label="Close find" icon="x" onClick={onClose} testid="original-find-close" />
    </div>
  );
}
