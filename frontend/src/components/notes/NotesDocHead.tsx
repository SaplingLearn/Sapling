"use client";
/**
 * The two pieces at the top of the document column: the editable title with
 * its meta line, and the state shown instead when the notes cannot be read.
 *
 * They are their own components because `Notes` is a large one — it holds
 * the editor, the selection, the math palette, Clov and the autosave — and
 * these two are the parts of it that are pure markup over props. Pulling
 * them out keeps that component under the complexity ratchet without
 * splitting anything that actually shares state.
 */
import React from "react";

import { oneLine } from "@/lib/notes/pasted";
import { editedLabel } from "@/lib/notes/useDocumentNotes";

export function NotesLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      data-testid="notes-load-error"
      className="max-w-110 mt-18 mx-auto mb-0 text-center flex flex-col items-center gap-2.5"
    >
      <div className="font-serif text-2xl font-semibold">Couldn&apos;t open these notes</div>
      <div className="text-base text-ink-600">
        Your document is safe. Check your connection and try again.
      </div>
      <button
        data-testid="notes-load-retry"
        className="sapHoverForest mt-1.5 h-9.5 py-0 px-4 border-0 bg-brand-forest text-sidenav-fg rounded-md [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-bold cursor-pointer"
        onClick={onRetry}
      >Try again</button>
    </div>
  );
}

export interface NotesTitleProps {
  titleRef: React.RefObject<HTMLDivElement | null>;
  /** Where Enter in the title sends the caret. */
  editorRef: React.RefObject<HTMLDivElement | null>;
  final: boolean;
  /** Takes no typing: finalized, or being replaced. */
  locked: boolean;
  onTitle: (text: string) => void;
  courseName: string;
  courseColor: string;
  editedAt: number | null;
  /** There are no notes yet, so there is no last edit to name. */
  unwritten?: boolean;
}

export function NotesTitle({
  titleRef, editorRef, final, locked, onTitle, courseName, courseColor, editedAt,
  unwritten,
}: NotesTitleProps) {
  /** Words of the title are being dragged. */
  const moving = React.useRef(false);
  return (
    <div className="flex items-start gap-5 mb-5.5">
      <div className="flex-1 min-w-0">
        <div
          ref={titleRef}
          data-title=""
          data-testid="notes-title"
          data-placeholder="Untitled"
          contentEditable={locked ? false : "plaintext-only"}
          suppressContentEditableWarning
          spellCheck={false}
          onInput={e => onTitle(e.currentTarget.textContent || "")}
          // Text only, on one line: a page pasted in brought its layout along.
          onPaste={e => {
            e.preventDefault();
            document.execCommand("insertText", false, oneLine(e.clipboardData.getData("text/plain")));
          }}
          // Words can be moved within the title. Nothing else is dropped in it.
          onDragStart={() => { moving.current = true; }}
          onDragEnd={() => { moving.current = false; }}
          onDrop={e => { if (!moving.current) e.preventDefault(); }}
          onKeyDown={e => {
            if (e.key !== "Enter") return;
            // Enter in the title moves into the body rather than putting a
            // line break in a heading.
            e.preventDefault();
            const ed = editorRef.current;
            if (!ed) return;
            ed.focus();
            const range = document.createRange();
            range.setStart(ed, 0);
            range.collapse(true);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
          }}
          role="textbox"
          aria-label="Document title"
          className="font-serif [font-size:var(--note-fs-doc)] leading-[1.12] font-semibold tracking-[-0.02em] text-ink-800 text-balance outline-none caret-brand-forest"
        />
        <div className="flex items-center gap-2.5 mt-2.5 text-base text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-[50%]" style={{ background: courseColor }} />
            {courseName}
          </span>
          {!unwritten && <>
            <span>·</span>
            <span>{editedLabel(editedAt, "today")}</span>
          </>}
          {final && (
            <span className="inline-flex items-center gap-1 h-6 py-0 px-2 rounded-full bg-leaf-50 text-leaf-800 text-sm font-bold">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5M2.5 5.5h7v5h-7z" fill="none"
                  stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"
                />
              </svg>
              Final
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
