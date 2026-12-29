"use client";
/**
 * What `useBlockTools` draws: the grip beside a block and its menu, the line
 * that shows where a dragged block will land, and the bar between two halves.
 * It is the editor's sibling, so none of it is saved.
 */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../ui/Menu";
import type { BlockAct, BlockToolsState } from "./useBlockTools";

/** The grip and the remove button share the margin; the grip goes under it. */
const REMOVE_H = 28;

export function BlockTools({ tools, editorRef }: {
  tools: BlockToolsState;
  editorRef: React.RefObject<HTMLElement | null>;
}) {
  const { hover, drop, lifted } = tools;
  return (
    <>
      {hover && !lifted && <Grip key="grip" tools={tools} editorRef={editorRef} />}
      {hover?.split && !lifted && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize"
          data-testid="notes-split"
          onPointerDown={tools.pullSplit}
          onDoubleClick={tools.even}
          className="group absolute z-8 w-3 grid place-items-center cursor-col-resize touch-none"
          style={{ left: hover.split.left, top: hover.split.top, height: hover.split.height }}
        >
          <span className="w-0.75 h-full rounded-full bg-border-strong group-hover:bg-brand-forest group-active:bg-brand-forest" />
        </div>
      )}
      {lifted && <div className="absolute z-8 bg-bg/65 pointer-events-none" style={lifted} />}
      {drop && (
        <div data-testid="notes-drop" className="absolute z-9 rounded-full bg-brand-forest pointer-events-none" style={drop} />
      )}
    </>
  );
}

function Grip({ tools, editorRef }: {
  tools: BlockToolsState; editorRef: React.RefObject<HTMLElement | null>;
}) {
  const { block, at, row } = tools.hover!;
  const under = block.querySelector(":scope > .blk-handle") ? REMOVE_H : 0;
  const item = (what: BlockAct, label: string) => (
    <MenuItem onSelect={() => tools.act(what)} data-testid={`notes-block-${what}`} className={what === "delete" ? "min-h-9 text-err" : "min-h-9"}>
      {label}
    </MenuItem>
  );
  return (
    <Menu open={tools.menu} onOpenChange={open => { if (!open) tools.setMenu(false); }}>
      <MenuTrigger asChild>
        <button
          type="button"
          tabIndex={-1}
          title="Drag to move, click for options"
          aria-label="Move this block"
          data-testid="notes-grip"
          onPointerDown={tools.grab}
          // The reach across to the text is part of it, so the pointer can get here.
          className="group absolute z-8 w-8.5 h-7 p-0 pr-2 border-0 bg-transparent cursor-grab active:cursor-grabbing touch-none"
          style={{ left: at.left - 34, top: at.top + 2 + under }}
        >
          <span className="grid place-items-center w-6.5 h-6.5 rounded-sm text-text-dim group-hover:bg-bg-soft group-hover:text-ink-800">
            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
              {[3, 8, 13].flatMap(y => [2.5, 7.5].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
            </svg>
          </span>
        </button>
      </MenuTrigger>
      <MenuContent
        label="Block"
        align="start"
        onCloseAutoFocus={e => { e.preventDefault(); editorRef.current?.focus({ preventScroll: true }); }}
      >
        {row ? item("full", "Full width") : (
          <>
            {item("left", "Text on the left")}
            {item("right", "Text on the right")}
          </>
        )}
        <MenuSeparator />
        {item("delete", "Delete")}
      </MenuContent>
    </Menu>
  );
}
