/**
 * The page's one bar, a sibling of the Notes page's (`notes/NotesHeader`):
 * back to the Library and the file's name on the left, the tools for what is
 * on screen in the middle, download and the notes button on the right.
 */
import React from "react";
import Link from "next/link";

import { documentOriginalUrl } from "@/lib/api";
import type { DocumentView } from "@/lib/api/documentView";
import { usePane, useNotesState } from "@/components/workspace/WorkspaceContext";
import { cn } from "@/lib/cn";
import { notesAction } from "@/lib/original/notesAction";

import { BAR } from "./bar";
import { ICON_BUTTON } from "./IconButton";
import { Glyph } from "./icons";

export function OriginalBar({ view, tools }: { view: DocumentView; tools?: React.ReactNode }) {
  const { workspace } = usePane();
  // A tab with its notes knows better than what was read when this one opened.
  const notes = useNotesState(view.document_id) ?? view.notes;
  const action = notesAction(view.document_id, notes);
  /** In a tab a plain click opens another; a new browser tab still can. */
  const inTab = (go: () => void) => (e: React.MouseEvent) => {
    if (!workspace || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    go();
  };
  return (
    <header className={BAR}>
      <div className="flex-[1_1_0] min-w-0 flex items-center gap-1.5">
        <Link
          href="/library"
          title="Back to Library"
          aria-label="Back to Library"
          data-testid="original-back"
          onClick={inTab(() => workspace?.toLibrary())}
          // Above a phone's width the tab row has the Library.
          className={cn(workspace && "md:hidden", "sapHoverMint w-8.5 h-8.5 shrink-0 grid place-items-center rounded-md text-brand-forest")}
        >
          <Glyph of="back" size={18} />
        </Link>
        <h1
          data-testid="original-name"
          title={view.file_name}
          className="m-0 min-w-0 truncate font-sans text-base font-bold text-ink-800"
        >
          {view.file_name}
        </h1>
      </div>

      {tools && <div className="shrink-0 flex items-center gap-3 max-md:gap-0">{tools}</div>}

      <div className={tools ? "flex-[1_1_0] flex items-center justify-end gap-1.5" : "shrink-0 flex items-center gap-1.5"}>
        {view.has_file && (
          <a
            href={documentOriginalUrl(view.document_id)}
            download={view.file_name}
            title="Download"
            aria-label="Download"
            data-testid="original-download"
            className={ICON_BUTTON}
          >
            <Glyph of="download" />
          </a>
        )}
        <Link
          href={action.href}
          data-testid="original-notes"
          onClick={inTab(() => workspace?.open(view.document_id, "notes", { write: notes === "none" }))}
          className="sapHoverForestLight h-8.5 shrink-0 inline-flex items-center px-3.5 max-md:px-2.5 rounded-md border border-brand-forest bg-brand-forest text-sidenav-fg text-base font-bold whitespace-nowrap no-underline"
        >
          {action.label}
        </Link>
      </div>
    </header>
  );
}
