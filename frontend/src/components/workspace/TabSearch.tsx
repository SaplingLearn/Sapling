"use client";
/**
 * Alt+T, or the row's plus: type part of a name, press Enter, and the document
 * opens in a tab. With nothing typed it lists the latest ones.
 */
import React from "react";

import Dialog from "../Dialog";
import { courseLabel, dedupeCourses, timeOf, titleOf, viewOf } from "../library/libraryModel";
import { cn } from "@/lib/cn";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { Document as Doc } from "@/lib/types";

import { Glyph } from "./icons";
import type { Tab, View } from "./workspaceModel";

/** How many matches are listed. A longer list is a reason to type more. */
const SHOWN = 8;

/** The documents whose name or course has every word typed, the latest first,
 *  with a name that starts with the text before the rest. */
export function findDocuments(documents: Doc[], text: string, courseOf: (d: Doc) => string): Doc[] {
  const typed = text.trim().toLowerCase();
  const words = typed.split(/\s+/).filter(Boolean);
  const starts = (d: Doc) => (typed && d.file_name.toLowerCase().startsWith(typed) ? 1 : 0);
  return documents
    .filter(d => {
      const all = `${d.file_name} ${courseOf(d)}`.toLowerCase();
      return words.every(word => all.includes(word));
    })
    .sort((a, b) => starts(b) - starts(a) || timeOf(b) - timeOf(a))
    .slice(0, SHOWN);
}

interface Props {
  userId: string;
  documents: Doc[] | undefined;
  /** The tabs that are open. */
  open: Tab[];
  onOpen: (docId: string, view: View) => void;
  onClose: () => void;
}

export function TabSearch({ userId, documents, open, onOpen, onClose }: Props) {
  const listId = React.useId();
  const titleId = React.useId();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [text, setText] = React.useState("");
  const [at, setAt] = React.useState(0);

  const { data } = useRead(reads.courses(userId));
  const courseOf = React.useMemo(() => {
    const labels = new Map(dedupeCourses(data?.courses ?? []).map(c => [c.course_id, courseLabel(c)]));
    return (d: Doc) => (d.course_id && labels.get(d.course_id)) || "";
  }, [data]);
  const found = React.useMemo(
    () => findDocuments(documents ?? [], text, courseOf), [documents, text, courseOf],
  );
  const picked = Math.min(at, found.length - 1);
  const choose = (doc: Doc | undefined) => {
    if (!doc) return;
    onClose();
    onOpen(doc.id, viewOf(doc));
  };

  const onInputKey = (e: React.KeyboardEvent) => {
    const down = e.key === "ArrowDown";
    if (down || e.key === "ArrowUp") {
      e.preventDefault();
      if (found.length) setAt((picked + (down ? 1 : -1) + found.length) % found.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(found[picked]);
    }
  };

  return (
    <Dialog open onClose={onClose} labelledBy={titleId} padding="0" width="560px" showCloseButton={false} initialFocusRef={inputRef}>
      {/* One height however many match, so the box does not jump about. */}
      <div data-testid="workspace-search" className="h-110 max-h-[70vh] flex flex-col overflow-hidden">
        <h2 id={titleId} className="sr-only">Open a document</h2>
        <div className="shrink-0 flex items-center gap-3 px-4 border-b border-b-border text-ink-600">
          <Glyph of="search" size={17} />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Document name"
            aria-expanded={found.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={found[picked] ? `${listId}-${picked}` : undefined}
            data-testid="workspace-search-input"
            placeholder="Open a document"
            autoComplete="off"
            spellCheck={false}
            value={text}
            onChange={e => { setText(e.target.value); setAt(0); }}
            onKeyDown={onInputKey}
            className="flex-1 min-w-0 h-13 p-0 border-0 bg-transparent text-ink-800 [font-family:inherit] text-lg outline-none focus-visible:outline-none placeholder:text-text-muted"
          />
        </div>
        <ul id={listId} role="listbox" aria-label="Documents" className={cn("m-0 p-1.5 list-none flex-1 min-h-0 overflow-y-auto", !found.length && "hidden")}>
          {found.map((doc, i) => {
            const isOpen = open.some(tab => tab.docId === doc.id);
            return (
              <li
                key={doc.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === picked}
                data-testid={`workspace-search-${doc.id}`}
                onMouseMove={() => setAt(i)}
                onClick={() => choose(doc)}
                className={cn("flex items-center gap-3 min-h-11 px-3 rounded-sm text-base text-ink-800 cursor-pointer", i === picked && "bg-bg-soft")}
              >
                <span className="text-ink-600"><Glyph of={viewOf(doc)} /></span>
                <span className="flex-1 min-w-0 truncate font-semibold">{titleOf(doc)}</span>
                <span className="shrink-0 text-md text-ink-600">{isOpen ? "Open" : courseOf(doc)}</span>
              </li>
            );
          })}
        </ul>
        <p role="status" className={cn("m-0", found.length ? "sr-only" : "px-4 py-6 text-center text-ink-600")}>
          {!documents ? "Loading your documents…"
            : found.length ? `${found.length} documents`
              : text ? "No document has that name." : "Your Library has no documents yet."}
        </p>
      </div>
    </Dialog>
  );
}
