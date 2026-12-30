"use client";
/**
 * The selection bubble's state: where it sits, and what its four buttons do
 * to the passage that is selected.
 *
 * The range is captured when the bubble appears, not when a button is
 * pressed: by then the click may have collapsed it, and "Improve Wording"
 * needs to put the rewrite back over exactly the words it was given.
 */
import React from "react";

export interface Bubble {
  x: number;
  y: number;
  /** The selection is code, which can be asked about but not reworded. */
  inCode: boolean;
}

export interface NotesSelection {
  bubble: Bubble | null;
  /** Called on mouse-up / key-up in the editor. */
  show: () => void;
  hide: () => void;
  ask: () => void;
  explain: () => void;
  improve: () => void;
  highlight: () => void;
  add: () => void;
}

export interface NotesSelectionInput {
  editorRef: React.RefObject<HTMLElement | null>;
  /** The bubble is positioned inside this, so it scrolls with the notes. */
  sectionRef: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  /** Whether this place is in a code block. */
  isCode?: (node: Node | null) => boolean;
  onAsk: (text: string) => void;
  onExplain: (text: string) => void;
  /** Only where the passage can be changed. */
  onImprove?: (text: string, range: Range) => void;
  onHighlight?: (range: Range) => void;
  /** Only where there are other notes to put it in. */
  onAdd?: (text: string) => void;
}

/** Shorter than this is a stray click, not a passage. */
const MIN_CHARS = 2;

export function useNotesSelection(input: NotesSelectionInput): NotesSelection {
  const { editorRef, sectionRef, enabled, isCode, onAsk, onExplain, onImprove, onHighlight, onAdd } = input;
  const [bubble, setBubble] = React.useState<Bubble | null>(null);
  const text = React.useRef("");
  const range = React.useRef<Range | null>(null);

  const hide = React.useCallback(() => setBubble(null), []);

  const show = React.useCallback(() => {
    if (!enabled) return;
    // The selection is not final until the event loop turns over.
    setTimeout(() => {
      const sel = window.getSelection();
      const ed = editorRef.current;
      const section = sectionRef.current;
      if (!sel || sel.isCollapsed || !sel.rangeCount || !ed || !section) { setBubble(null); return; }
      if (!ed.contains(sel.anchorNode)) { setBubble(null); return; }

      const selected = sel.toString().trim();
      if (selected.length < MIN_CHARS) { setBubble(null); return; }

      const r = sel.getRangeAt(0).getBoundingClientRect();
      const box = section.getBoundingClientRect();
      // Clamped so the bubble never hangs off either edge of the column.
      setBubble({
        x: Math.min(Math.max(r.left + r.width / 2 - box.left, 240), box.width - 240),
        y: Math.max(r.top - box.top - 52, 70),
        inCode: !!isCode?.(sel.anchorNode) || !!isCode?.(sel.focusNode),
      });
      text.current = selected;
      range.current = sel.getRangeAt(0).cloneRange();
    }, 0);
  }, [enabled, isCode, editorRef, sectionRef]);

  React.useEffect(() => {
    // A collapsed selection means the bubble has nothing to act on.
    const onChange = () => {
      const sel = window.getSelection();
      if (sel?.isCollapsed) setBubble(null);
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  const act = (fn: (t: string, r: Range) => void) => () => {
    const r = range.current;
    if (!r) return;
    fn(text.current, r);
    setBubble(null);
  };

  return {
    bubble,
    show,
    hide,
    ask: act(t => onAsk(t)),
    explain: act(t => onExplain(t)),
    improve: act((t, r) => onImprove?.(t, r)),
    highlight: act((_t, r) => onHighlight?.(r)),
    add: act(t => onAdd?.(t)),
  };
}
