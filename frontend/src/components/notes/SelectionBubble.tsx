"use client";
/**
 * The bubble that appears over a text selection: Ask Clov, Explain, and in
 * notes Improve Wording and a highlighter, in an original Add to Notes.
 *
 * `onMouseDown` is swallowed on the bubble itself — pressing a button must
 * not collapse the selection it is about to act on.
 */
import React from "react";

import { Glyph } from "../library/primitives";

export interface SelectionBubbleProps {
  /** Where to sit, in the editor section's own coordinates. */
  x: number;
  y: number;
  onAsk: () => void;
  onExplain: () => void;
  onImprove?: () => void;
  onHighlight?: () => void;
  onAdd?: () => void;
  /** Rewording and highlighting are for prose, so code is offered neither. */
  inCode: boolean;
}

export function SelectionBubble(props: SelectionBubbleProps) {
  const { x, y, onAsk, onExplain, onImprove, onHighlight, onAdd, inCode } = props;

  return (
    <div
      onMouseDown={e => e.preventDefault()}
      data-testid="notes-selection-bubble"
      className="absolute [transform:translateX(-50%)] z-8 flex items-center gap-0.5 p-1 rounded-md bg-ink-800 [box-shadow:var(--shadow-lg)]" style={{ left: x, top: y }}
    >
      <button
        className="sapHoverOnDark h-8.5 border-0 rounded-md [background:transparent] text-sidenav-fg [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base cursor-pointer flex items-center gap-1.5 pt-0 pr-3 pb-0 pl-2 font-bold"
        onClick={onAsk}
      >
        <Glyph name="clov" size={16} fill="var(--sap-300)" />
        Ask Clov
      </button>
      <button className="sapHoverOnDark h-8.5 py-0 px-3 border-0 rounded-md [background:transparent] text-sidenav-fg [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold cursor-pointer" onClick={onExplain}>Explain</button>
      {onAdd && <button data-testid="original-add-passage" className="sapHoverOnDark h-8.5 py-0 px-3 border-0 rounded-md [background:transparent] text-sidenav-fg [font-family:inherit] text-base font-semibold cursor-pointer" onClick={onAdd}>Add to Notes</button>}
      {!inCode && onImprove && (
        <>
          <button className="sapHoverOnDark h-8.5 py-0 px-3 border-0 rounded-md [background:transparent] text-sidenav-fg [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold cursor-pointer" onClick={onImprove}>Improve Wording</button>
          <span className="w-px h-[--spacing(5)] my-0 mx-0.5 bg-[color-mix(in_srgb,_var(--text-on-fill)_20%,_transparent)]" />
          <button
            className="sapHoverOnDark w-8.5 h-8.5 grid place-items-center border-0 rounded-md [background:transparent] cursor-pointer"
            onClick={onHighlight}
            title="Highlight"
            aria-label="Highlight"
          >
            <span className="w-4 h-4 rounded-xs bg-highlight" />
          </button>
        </>
      )}
    </div>
  );
}
