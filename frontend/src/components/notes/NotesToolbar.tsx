"use client";
/**
 * The floating formatting toolbar: undo/redo, the text-style dropdown, the
 * inline marks, lists, alignment, the equation button and the Insert menu.
 *
 * It spans the document column with no cover behind it and no gap above, and
 * every size transitions on the same 380 ms curve as the Ask Clov panel — so
 * opening Clov visibly squeezes it rather than swapping it for a smaller one.
 */
import React from "react";

import { BLOCK_MENU, GRAPH_KINDS } from "@/lib/notes/blocks";
import {
  ALIGNMENTS, METRICS, SQUEEZE, currentAlignment, currentStyle, isSeparator,
  leadingTools, mainTools, styleLabel, TEXT_STYLES,
  type Formats, type Tool, type ToolOrSeparator,
} from "./toolbarModel";
import { MENU_IN, MENU_OUT } from "../library/primitives";
import { cn } from "@/lib/cn";

export type ToolbarMenu = "style" | "insert" | "align" | null;

export interface NotesToolbarProps {
  formats: Formats;
  clovOpen: boolean;


  /** The row is tight: wear the narrow metrics so it still fits on one line. */
  compact: boolean;
  /** Tighter still — the last size before the bar leaves the row. */
  mini: boolean;
  /**
   * Even the narrow bar will not fit the header row, so it has its own row
   * under the header and spans the editor column. Whole and uncompressed
   * beats on-the-line-but-scrolling: a toolbar you have to scroll sideways
   * to reach is a toolbar whose tools are hidden.
   */
  stacked: boolean;
  /**
   * The bar itself. The page measures its `scrollWidth` — the width it WANTS,
   * which it still reports while clamped — to decide whether the header row
   * can hold it.
   */
  barRef: React.RefObject<HTMLDivElement | null>;
  menu: ToolbarMenu;
  onMenu: (m: ToolbarMenu) => void;
  menuClosing: boolean;
  exec: (cmd: string, value?: string) => void;
  insertHTML: (html: string) => void;
  insertCode: () => void;
  insertLink: () => void;
  insertEquation: () => void;
  insertBlock: (html: string) => void;
  insertGraph: (kind: "fn" | "bar" | "line" | "scatter" | "pie") => void;
  setBlockStyle: (block: string) => void;
}

function ToolButton({ tool, metrics }: { tool: Tool; metrics: typeof METRICS.wide }) {
  return (
    <button
      className={cn("sapHoverWarmer", "[transition:min-width_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_height_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_padding_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_background_120ms] box-border grid place-items-center border-0 rounded-[8px] text-lg cursor-pointer", tool.on ? "[background:#DCE8CE]" : "[background:transparent]", tool.on ? "text-leaf-800" : "text-ink-600")}
      onMouseDown={e => { e.preventDefault(); tool.run(); }}
      title={tool.tip}
      aria-label={tool.tip}
      aria-pressed={!!tool.on}
      style={{ minWidth: metrics.button, height: metrics.button, padding: `0 ${metrics.padX}`, fontFamily: tool.font ?? "inherit", fontWeight: tool.weight ?? 600, fontStyle: tool.style ?? "normal", textDecoration: tool.decoration ?? "none" }}
    >
      {tool.path ? (
        <svg
          width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <path d={tool.path} />
        </svg>
      ) : (
        <span>{tool.label}</span>
      )}
    </button>
  );
}

function Separator({ margin }: { margin: string }) {
  return (
    <span className="w-px h-5.5 [transition:margin_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)] bg-[rgba(42,39,31,0.12)]" style={{ margin: `0 ${margin}` }} />
  );
}

function renderTools(tools: ToolOrSeparator[], metrics: typeof METRICS.wide) {
  return tools.map((t, i) => (isSeparator(t)
    ? <Separator key={`sep-${i}`} margin={metrics.separator} />
    : <ToolButton key={t.key} tool={t} metrics={metrics} />));
}

export function NotesToolbar(props: NotesToolbarProps) {
  const {
    formats, clovOpen, compact, mini, stacked, barRef, menu, onMenu, menuClosing,
    exec, insertHTML,
    insertCode, insertLink, insertEquation, insertBlock, insertGraph, setBlockStyle,
  } = props;

  // Either reason to be narrow produces the same bar: Clov's panel taking
  // the width, or the header row being too tight to hold the wide one.
  // Either reason to be narrow produces the same bar, and it has to reach
  // every width the bar spends: the METRICS alone move ~13px, while the
  // LABELS (the style name, "Insert") are most of the difference.
  const tight = clovOpen || compact || mini;
  const m = mini ? METRICS.mini : tight ? METRICS.narrow : METRICS.wide;
  const anim = menuClosing ? MENU_OUT : MENU_IN;
  const style = currentStyle(formats);
  const align = currentAlignment(formats);

  return (
    // The bar is the header row's middle cell, between the breadcrumb and the
    // actions. It used to be absolutely positioned into the gap between them,
    // with the page measuring that gap and dropping the bar to its own row
    // when it looked too small — which is how it ended up on a second line in
    // a row that had the space for it. Two measurements made that unreliable:
    // they ran while Clov's 380ms slide was still moving the things being
    // measured, and the answer changed the widths the next pass would read.
    //
    // A flex cell needs neither. `flex: 1 1 0` takes whatever the breadcrumb
    // and the actions leave, independent of what the bar itself contains, so
    // the row is one line because the layout says so rather than because a
    // calculation agreed.
    <div className="[animation:sapFadeIn_220ms_cubic-bezier(0.2,_0.7,_0.2,_1)_900ms_both] flex justify-center z-11 pointer-events-none" style={{ ...(stacked
        ? { width: "100%" }
        : { flex: "1 1 0", minWidth: 0 }) }}>
      <div
        ref={barRef}
        role="toolbar"
        aria-label="Formatting"
        data-testid="notes-toolbar"
        className="pointer-events-auto flex items-center gap-0.5 [transition:padding_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)] bg-bg-panel border border-[rgba(42,39,31,0.10)] rounded-[14px] [box-shadow:0_4px_16px_rgba(25,37,11,0.07)] max-w-full overflow-x-auto [scrollbar-width:thin]" style={{ padding: m.outerPad }}
      >
        {renderTools(leadingTools({ exec }), m)}
        <Separator margin={m.separator} />

        <div className="relative">
          <button
            className={cn("sapHoverWarmer", "flex items-center gap-2.5 [transition:width_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_height_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_background_120ms] border-0 rounded-[9px] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-[15px] font-medium cursor-pointer", mini ? "py-0 px-1.5" : "pt-0 pr-2.5 pb-0 pl-3", mini ? "justify-center" : "justify-between", menu === "style" ? "[background:#F0ECE3]" : "[background:transparent]")}
            onMouseDown={e => { e.preventDefault(); onMenu(menu === "style" ? null : "style"); }}
            aria-haspopup="listbox"
            aria-expanded={menu === "style"}
            title="Text style"
            style={{ width: m.styleWidth, height: m.button }}
          >
            {/* At mini the chevron alone stands for the control; the menu
                still names the current style when it opens. */}
            {!mini && (
              <span className="whitespace-nowrap">{styleLabel(style, tight)}</span>
            )}
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M3 4.5L6 7.5 9 4.5" fill="none" stroke="#6F6857" strokeWidth="1.5"
                strokeLinecap="round" strokeLinejoin="round"
              />
            </svg>
          </button>
          {menu === "style" && (
            <div role="listbox" className="absolute top-11.5 left-0 w-55 z-10 [transform-origin:top_left] bg-bg-panel border border-[rgba(42,39,31,0.14)] rounded-[12px] [box-shadow:0_14px_36px_rgba(25,37,11,0.16)] p-1.5 flex flex-col gap-px" style={{ animation: anim }}>
              {TEXT_STYLES.map(s => (
                <button
                  key={s.tag}
                  role="option"
                  aria-selected={s === style}
                  className={cn("sapHoverMenu", "flex items-center justify-between gap-2.5 py-2 px-2.5 border-0 rounded-[8px] text-ink-800 text-left cursor-pointer", s === style ? "bg-leaf-50" : "[background:transparent]")}
                  onMouseDown={e => { e.preventDefault(); setBlockStyle(s.block); onMenu(null); }}
                  style={{ fontFamily: s.font, fontSize: s.size, fontWeight: s.weight }}
                >
                  <span>{s.label}</span>
                  {s === style && (
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                      <path
                        d="M3 7.5l2.5 2.5L11 4.5" fill="none" stroke="#445D22" strokeWidth="1.8"
                        strokeLinecap="round" strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <Separator margin={m.separator} />
        {renderTools(
          mainTools({ formats, exec, insertHTML, insertCode, insertLink, clovOpen: tight }), m,
        )}

        {clovOpen && (
          <div className="relative">
            <button
              className={cn("sapHoverWarmer", "flex items-center gap-px pt-0 pr-[3px] pb-0 pl-[5px] border-0 rounded-[8px] text-ink-600 cursor-pointer", menu === "align" ? "[background:#F0ECE3]" : "[background:transparent]")}
              onMouseDown={e => { e.preventDefault(); onMenu(menu === "align" ? null : "align"); }}
              title="Align"
              aria-label="Align"
              aria-expanded={menu === "align"}
              style={{ height: m.button, transition: `width ${SQUEEZE}, min-width ${SQUEEZE}, `
                  + `height ${SQUEEZE}, padding ${SQUEEZE}, background 120ms` }}
            >
              <svg
                width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"
              >
                <path d={align.path} />
              </svg>
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d="M3 4.5L6 7.5 9 4.5" fill="none" stroke="#6F6857" strokeWidth="1.5"
                  strokeLinecap="round" strokeLinejoin="round"
                />
              </svg>
            </button>
            {menu === "align" && (
              /*
               * A GROUP of toggles, not a `role="menu"`. Every control in
               * this toolbar acts on the editor's live selection, which is
               * why each one is `onMouseDown` + `preventDefault()`: focus
               * must never leave the contenteditable, or the selection the
               * command applies to is already gone. A real menu — ui/Menu,
               * or any ARIA menu — moves focus into the panel on open, so it
               * cannot be one here. `aria-pressed` says which alignment is
               * on, which a menuitem could not.
               */
              <div role="group" aria-label="Align" className="absolute top-10 left-1/2 -ml-14.5 z-12 p-1 flex gap-0.5 bg-bg-panel border border-[rgba(42,39,31,0.14)] rounded-md [box-shadow:0_14px_36px_rgba(25,37,11,0.16)] [transform-origin:top_center]" style={{ animation: anim }}>
                {ALIGNMENTS.map(a => (
                  <button
                    key={a.cmd}
                    aria-pressed={a === align}
                    className={cn("sapHoverWarmer", "w-8.5 h-8 grid place-items-center border-0 rounded-[7px] text-ink-600 cursor-pointer", a === align ? "bg-sap-200" : "[background:transparent]")}
                    onMouseDown={e => { e.preventDefault(); exec(a.cmd); onMenu(null); }}
                    title={a.tip}
                    aria-label={a.tip}
                  >
                    <svg
                      width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
                      strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"
                    >
                      <path d={a.path} />
                    </svg>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <Separator margin={m.separator} />

        <button
          className="sapHoverWarmer border-0 rounded-[8px] [background:transparent] text-ink-600 font-serif italic text-lg cursor-pointer [transition:min-width_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_height_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_padding_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_background_120ms]"
          onMouseDown={e => { e.preventDefault(); insertEquation(); }}
          title="Equation"
          aria-label="Insert equation"
          data-testid="notes-insert-equation"
          style={{ minWidth: m.button, height: m.button, padding: `0 ${m.padX}` }}
        >√x</button>

        <div className="relative">
          <button
            className="sapHoverForestLight flex items-center gap-1.5 ml-1 border-0 rounded-[9px] bg-brand-forest text-sidenav-fg [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-bold cursor-pointer [transition:padding_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_height_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_background_120ms]"
            onMouseDown={e => { e.preventDefault(); onMenu(menu === "insert" ? null : "insert"); }}
            aria-expanded={menu === "insert"}
            aria-label="Insert"
            data-testid="notes-insert"
            style={{ height: m.button, padding: `0 ${m.insertPadRight} 0 ${m.insertPadLeft}` }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            {!tight && <span>Insert</span>}
          </button>

          {menu === "insert" && (
            /* A palette, not a `role="menu"` — same reason as Align above:
               every item inserts into the editor's live selection, so focus
               must stay in the contenteditable and cannot move into a menu. */
            <div role="group" aria-label="Insert" className="absolute top-11.5 right-0 w-82.5 p-1.5 flex flex-col bg-bg-panel border border-[rgba(42,39,31,0.14)] rounded-[14px] [box-shadow:0_14px_36px_rgba(25,37,11,0.16)] [transform-origin:top_right]" style={{ animation: anim }}>
              <div className="grid grid-cols-[repeat(5,_minmax(0,_1fr))] gap-0.5 pt-0.5 px-0 pb-1.5 mb-1 border-b border-b-[rgba(42,39,31,0.08)]">
                {GRAPH_KINDS.map(g => (
                  <button
                    key={g.key}
                    className="sapHoverMenu flex flex-col items-center gap-1.5 pt-2 px-0 pb-1.5 border-0 rounded-md [background:transparent] [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-sm font-semibold text-ink-600 cursor-pointer"
                    onMouseDown={e => { e.preventDefault(); insertGraph(g.key); onMenu(null); }}
                  >
                    <span className="w-8.5 h-8.5 rounded-[9px] bg-leaf-50 text-leaf-800 grid place-items-center">
                      <svg
                        width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
                        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d={g.icon} />
                      </svg>
                    </span>
                    {g.label}
                  </button>
                ))}
              </div>

              {BLOCK_MENU.map(b => (
                <button
                  key={b.label}
                  className="sapHoverMenu flex items-center gap-3 py-2 px-2.5 border-0 rounded-md [background:transparent] [font:inherit] text-left cursor-pointer"
                  onMouseDown={e => { e.preventDefault(); insertBlock(b.html()); onMenu(null); }}
                >
                  <span className="w-8.5 h-8.5 shrink-0 rounded-[9px] grid place-items-center font-serif text-[15px] font-bold" style={{ background: b.bg, color: b.fg }}>{b.glyph}</span>
                  <span className="flex flex-col">
                    <span className="text-[15px] font-bold text-ink-800">{b.label}</span>
                    <span className="text-md text-text-muted">{b.desc}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
