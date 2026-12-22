"use client";
/**
 * The formatting toolbar: undo/redo, the text-style dropdown, the inline
 * marks, lists, alignment, the equation button and the Insert menu.
 *
 * It is a bar across the top of the editor column, under the header — not a
 * pill floating in the header row. That is what lets it carry every tool at
 * every width: the header row had to seat it between the breadcrumb and the
 * actions, a corridor about 250px wide at 1280 with Clov open, while the bar
 * wants ~500. Its own row has the whole column, which is ~520px even at 1024
 * with Clov's 440px panel open, so nothing has to be hidden to make it fit.
 *
 * It still narrows with Clov on the same 380 ms curve as the panel, so the
 * panel visibly squeezes the column rather than swapping one bar for another.
 */
import React from "react";

import { BLOCK_ICONS, BLOCK_MENU, GRAPH_KINDS } from "@/lib/notes/blocks";
import {
  METRICS, NARROW_W, currentStyle, isSeparator, leadingTools, mainTools,
  opticalRightInset, styleLabel, TEXT_STYLES, type Formats, type Tool,
  type ToolOrSeparator,
} from "./toolbarModel";
import { MENU_IN, MENU_OUT } from "../library/primitives";
import { cn } from "@/lib/cn";

export type ToolbarMenu = "style" | "insert" | null;

export interface NotesToolbarProps {
  formats: Formats;
  /** Whether a style pick would apply right now: the current selection is
   *  a highlighted range, or the caret sits in a block with no text yet
   *  (see `setBlockStyle`/`formatBlock`). This is also what the control
   *  renders inert against otherwise, i.e. a collapsed caret in a block
   *  that already has text. */
  canApplyStyle: boolean;
  /** Clov's panel is open, so the column — and the bar across it — is
   *  440px narrower. It changes the bar's metrics, never its contents. */
  clovOpen: boolean;
  /** The bar itself. */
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

/** Whether the window is narrow enough that the bar should wear its smaller
 *  metrics even with Clov closed (see `NARROW_W`). Starts false so the server
 *  and the first client paint agree, then corrects on the effect. */
function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const q = window.matchMedia(`(max-width: ${NARROW_W - 1}px)`);
    const read = () => setNarrow(q.matches);
    read();
    q.addEventListener("change", read);
    return () => q.removeEventListener("change", read);
  }, []);
  return narrow;
}

export function NotesToolbar(props: NotesToolbarProps) {
  const {
    formats, canApplyStyle, clovOpen, barRef, menu, onMenu, menuClosing,
    exec, insertHTML,
    insertCode, insertLink, insertEquation, insertBlock, insertGraph, setBlockStyle,
  } = props;

  // Two independent squeezes on one row: Clov takes 440px of it, and a
  // narrow window takes the rest. Either one alone leaves room for the
  // first-tier bar; both together do not, which is the case that used to
  // leave the bar a few pixels wide with its buttons spilling across the
  // header (1280 and 1440 with Clov open).
  // Two things can narrow the column: Clov's 440px panel, and a small
  // window. Either one puts the bar in its tighter metrics — smaller
  // buttons and gaps, the same eighteen tools.
  // One flag for both the sizes and the labels. Keyed separately they
  // disagreed: at 1400 with Clov closed the control took the narrow 72px
  // width but still wrote "Normal text", which then clipped.
  const narrowWindow = useNarrowWindow();
  const narrow = clovOpen || narrowWindow;
  const m = narrow ? METRICS.narrow : METRICS.wide;
  const anim = menuClosing ? MENU_OUT : MENU_IN;
  const style = currentStyle(formats);
  const lead = leadingTools({ exec });
  const tools = mainTools({ formats, exec, insertHTML, insertCode, insertLink });

  return (
    // Its own row across the editor column, in normal flow — not absolutely
    // positioned, which is what used to drop it onto the document title.
    //
    // The bar is as wide as the tools it holds and centred in the row, so it
    // re-centres on the editor pane by itself when Clov's panel opens or
    // closes. Stretching it to the row's full width instead left a stretch of
    // empty bar after the last tool, and moved its visual centre off the
    // column's (owner, 2026-12-20).
    //
    // Where the column is narrower than the bar — 1024 or 1150 with Clov's
    // 440px panel open — the tools WRAP onto a second line. They must not
    // scroll instead: `overflow-x` forces `overflow-y` to match, so a
    // scrolling bar becomes a clip box for its own dropdowns, and the Insert
    // palette (600px tall, against a 40px bar) vanished entirely.
    // `relative z-20`: the row comes BEFORE the document in the DOM, so
    // without a stacking order of its own the editor's text paints over the
    // open dropdowns — the Insert palette hangs 600px down across it.
    <div className="[animation:sapFadeIn_220ms_cubic-bezier(0.2,_0.7,_0.2,_1)_900ms_both] w-full min-w-0 flex justify-center relative z-20">
      <div
        ref={barRef}
        role="toolbar"
        aria-label="Formatting"
        data-testid="notes-toolbar"
        className="flex items-center gap-0.5 [transition:padding_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)] bg-bg-panel border border-[rgba(42,39,31,0.10)] rounded-[14px] [box-shadow:0_4px_16px_rgba(25,37,11,0.07)] max-w-full flex-wrap justify-center"
        // The outer padding is symmetric (`outerPad`'s horizontal value is
        // `padX` on both sides), which is correct for the box but reads as
        // unbalanced: undo's first ink sits a `padX` step plus an icon-gutter
        // inset in from the left, while Insert's filled pill paints flush to
        // the right at just `padX`. `paddingRight` here adds that same
        // gutter back on the right so the two ends land at the same visual
        // distance (see `opticalRightInset`); it is a container inset rather
        // than a margin on Insert itself so it still holds when the bar
        // wraps and Insert is not the last thing on its row.
        style={{ padding: m.outerPad, paddingRight: `calc(${m.padX} + ${opticalRightInset(m)}px)` }}
      >
        {renderTools(lead, m)}
        <Separator margin={m.separator} />

        <div className="relative">
          <button
            className={cn("sapHoverWarmer", "flex items-center gap-2.5 pt-0 pr-2.5 pb-0 pl-3 [transition:min-width_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_height_380ms_cubic-bezier(0.3,_0.7,_0.2,_1),_background_120ms] border-0 rounded-[9px] [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-[15px] font-medium", menu === "style" ? "[background:#F0ECE3]" : "[background:transparent]", canApplyStyle ? "text-ink-800 cursor-pointer" : "text-text-muted cursor-default")}
            onMouseDown={e => {
              e.preventDefault();
              // A style only ever applies to a highlighted selection or to
              // an empty block (see `setBlockStyle`/`formatBlock`), so with
              // neither there is nothing the menu could do: it stays closed
              // rather than opening on a list of choices that would all
              // no-op.
              if (!canApplyStyle) return;
              onMenu(menu === "style" ? null : "style");
            }}
            aria-haspopup="listbox"
            aria-expanded={menu === "style"}
            aria-disabled={!canApplyStyle}
            title={canApplyStyle
              ? "Text style"
              : "Select text, or place the caret on an empty line, to change its style"}
            data-testid="notes-style-trigger"
            style={{ minWidth: m.styleMinWidth, height: m.button }}
          >
            {/* The style control always names the style it is on — it is the
                one tool whose value you cannot read off the bar otherwise.
                With Clov open it shortens ("Heading 1" → "H1") rather than
                going mute. That holds even while inert: a collapsed caret
                still reports what line it is in, it just cannot change it.
                It used to be `justify-between` across a FIXED width, so the
                label stayed left and the chevron stayed right with whatever
                was left over stretched between them — large for a short
                label like "Normal" or "Quote" (owner, 2026-12-21). It is a
                plain packed row now: the chevron sits right after the label,
                and `styleMinWidth` only keeps the control from going
                narrower than its longest label at this metric tier, so the
                bar does not shift sideways as the caret moves between a
                paragraph and a heading. */}
            <span className="whitespace-nowrap">{styleLabel(style, narrow)}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M3 4.5L6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5"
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
        {renderTools(tools, m)}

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
            {!narrow && <span>Insert</span>}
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
                  onMouseDown={e => {
                    e.preventDefault();
                    // The inline equation is the toolbar's own √x: it has to
                    // open the palette on the span it just made, which a
                    // plain markup insert cannot do.
                    if (b.action === "equation") insertEquation();
                    else if (b.html) insertBlock(b.html());
                    onMenu(null);
                  }}
                >
                  {/* The same tile the block itself wears, so the menu is a
                      picture of what you are about to insert. */}
                  <span className={cn("blk-tile", `blk-${b.tone}`, "shrink-0")} aria-hidden="true">
                    <svg
                      viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7"
                      strokeLinecap="round" strokeLinejoin="round"
                    >
                      <path d={BLOCK_ICONS[b.icon]} />
                    </svg>
                  </span>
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
