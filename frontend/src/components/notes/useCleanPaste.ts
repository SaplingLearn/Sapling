"use client";
/** Of a page pasted or dropped into notes, only the writing goes in. */
import React from "react";

import { cleanPasted } from "@/lib/notes/pasted";

/** What takes its own typing, inside the notes. */
const OWN = '.blk[data-blk="code"], .math, .imath, input, textarea';

/** Put the caret where something is let go. */
function caretAt(x: number, y: number): void {
  const at = document.caretPositionFromPoint?.(x, y);
  const range = document.createRange();
  if (at) range.setStart(at.offsetNode, at.offset);
  else {
    const point = document.caretRangeFromPoint?.(x, y);
    if (!point) return;
    range.setStart(point.startContainer, point.startOffset);
  }
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

export function useCleanPaste(readOnly: boolean) {
  /** True when it was a page, and so is dealt with. */
  const take = (e: React.SyntheticEvent, data: DataTransfer, place?: () => void): boolean => {
    if (readOnly || (e.target as HTMLElement).closest?.(OWN)) return false;
    const html = cleanPasted(data.getData("text/html"));
    if (html === null) return false;
    e.preventDefault();
    place?.();
    // As the browser's own paste: Undo takes it back, and the notes are saved.
    if (html) document.execCommand("insertHTML", false, html);
    else document.execCommand("insertText", false, data.getData("text/plain"));
    return true;
  };
  return {
    onPaste: (e: React.ClipboardEvent) => take(e, e.clipboardData),
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      const editor = e.currentTarget;
      take(e, e.dataTransfer, () => { editor.focus({ preventScroll: true }); caretAt(e.clientX, e.clientY); });
    },
  };
}
