"use client";
/**
 * The Notes page's one bar: back to the Library on the left, the formatting
 * tools in the middle, and the save state and what can be done with the
 * document on the right (owner, 2026-12-28). The document's course and name
 * are at the top of the page itself, so they are not repeated here.
 *
 * While it is being written the actions are Finalize, with the rest behind a
 * "⋯". Finished notes have no tools, and sharing, printing and downloading are
 * what is left to do with them, so those are buttons that say so.
 *
 * It is the editor column's first row, in normal flow: a small window narrows it
 * with the column, and it cannot cover the document.
 */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui/Menu";
import { cn } from "@/lib/cn";
import { usePane } from "../workspace/WorkspaceContext";

export type HeaderMenu = "actions" | "download" | null;

export interface NotesHeaderProps {
  /** "Saved" / "Saving…" / "Not saved". */
  saveState: string;
  /** The column is short of room (see `useNarrowBar`). */
  narrow: boolean;
  final: boolean;
  onBack: () => void;
  /** To the file these notes are about; absent when there is none. */
  onOriginal?: () => void;
  /** There is nothing to save or act on yet: no notes, or Clov is writing them. */
  bare?: boolean;
  onShare: () => void;
  onPrint: () => void;
  onToggleFinal: () => void;
  /** Absent on a New Document, which has nothing to draft notes from. */
  onRegenerate?: () => void;
  regenerating: boolean;
  /** Back to the notes a Regenerate replaced; absent when there are none. */
  onRestore?: () => void;
  /** The notes are being replaced, so neither can start again. */
  replacing: boolean;
  menu: HeaderMenu;
  onMenu: (m: HeaderMenu) => void;
  downloads: { label: string; ext: string; run: () => void }[];
  /** The formatting tools, while the notes can be written in. */
  tools?: React.ReactNode;
}

const PATHS = {
  share: ["M8 10V2.5M5 5.5l3-3 3 3M3 9v3.5h10V9"],
  print: ["M4.5 5.5v-3h7v3", "M4.5 11.5h-2v-6h11v6h-2", "M4.5 9.5h7v4h-7z"],
  download: ["M8 2.5V10M5 7l3 3 3-3M3 13.5h10"],
  chevron: ["M4.5 6.5L8 10l3.5-3.5"],
  original: ["M4 2h5.5L12.5 5v9H4z", "M9.5 2v3h3"],
};

function Glyph({ of, size = 16 }: { of: keyof typeof PATHS; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {PATHS[of].map(d => <path key={d} d={d} />)}
    </svg>
  );
}

/** A finished document's action: its icon and its name. */
const ACTION = "sapHoverWarm h-9 px-3 inline-flex items-center gap-1.5 border-0 rounded-md bg-transparent text-ink-600 [font-family:inherit] text-base font-bold whitespace-nowrap cursor-pointer";

/** One row for each format, with the ending the file will have. */
function DownloadItems({ downloads }: Pick<NotesHeaderProps, "downloads">) {
  return downloads.map(d => (
    <MenuItem
      key={d.ext}
      className="justify-between"
      onSelect={d.run}
      data-testid={`notes-download-${d.ext.replace(/^\./, "")}`}
    >
      <span className="flex items-center gap-3"><Glyph of="download" />{d.label}</span>
      <span className="font-code text-sm font-normal text-text-dim">{d.ext}</span>
    </MenuItem>
  ));
}

/** Share, Print and Download, each written out. */
function FinishedActions({ onShare, onPrint, downloads, menu, onMenu }: NotesHeaderProps) {
  return (
    <>
      <button className={ACTION} onClick={onShare} data-testid="notes-share"><Glyph of="share" />Share</button>
      <button className={ACTION} onClick={onPrint} data-testid="notes-print"><Glyph of="print" />Print</button>
      <Menu open={menu === "download"} onOpenChange={next => onMenu(next ? "download" : null)}>
        <MenuTrigger asChild>
          <button className={ACTION} data-testid="notes-download">
            <Glyph of="download" />Download<Glyph of="chevron" size={12} />
          </button>
        </MenuTrigger>
        <MenuContent label="Download" align="end" width="w-56">
          <DownloadItems downloads={downloads} />
        </MenuContent>
      </Menu>
    </>
  );
}

function OriginalButton({ onClick, wordless }: { onClick: () => void; wordless: boolean }) {
  return (
    <button
      onClick={onClick}
      title="Open Original"
      aria-label="Open Original"
      data-testid="notes-original"
      className={cn(
        "sapHoverWarm h-8.5 shrink-0 inline-flex items-center justify-center gap-1.5 border-0 rounded-md bg-transparent text-ink-600 [font-family:inherit] text-base font-semibold cursor-pointer",
        wordless ? "w-8.5" : "px-2.5",
      )}
    >
      <Glyph of="original" />
      {!wordless && "Original"}
    </button>
  );
}

/** A tick, and the word beside it where there is room. */
function SaveState({ state, narrow }: { state: string; narrow: boolean }) {
  const lost = state === "Not saved";
  return (
    <span
      data-testid="notes-save-state"
      title={state}
      className={cn("relative shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap text-md", narrow ? "mr-0.5" : "min-w-19 justify-end mr-1", lost ? "text-err" : "text-text-muted")}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d={lost ? "M8 3.5v5.5M8 12.4v.1" : "M3.5 8.5l3 3 6-7"} fill="none"
          stroke={lost ? "var(--err)" : "var(--brand-forest-bright)"}
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
      {/* Narrow, the tick alone says "Saved". Notes that are not saved always
          say so in words: under the bar, so that the tools do not move. */}
      <span className={cn(narrow && (lost
        ? "absolute top-full right-0 mt-4 py-1 px-2 rounded-sm bg-bg-panel border border-border-strong [box-shadow:var(--shadow-sm)]"
        : "sr-only"))}>{state}</span>
    </span>
  );
}

export function NotesHeader(props: NotesHeaderProps) {
  const {
    saveState, narrow, final, onBack, onOriginal, bare, onShare, onPrint,
    onToggleFinal, onRegenerate, regenerating, onRestore, replacing, menu, onMenu, downloads,
    tools,
  } = props;
  const inTab = usePane().workspace !== null;

  return (
    // Measured, for the tools to take a row of their own when one is too short.
    <div className="@container relative z-20 shrink-0">
    <header className={cn("[animation:sapFadeIn_var(--dur)_var(--ease)_var(--notes-arrive)_both] min-h-15 flex items-center gap-x-2 gap-y-1 py-2 @max-[760px]:flex-wrap bg-bg-panel border-b border-b-border", narrow ? "px-2" : "px-3")}>
      {/* The two ends share what is left, so the tools sit over the middle of
          the page until there is no room to. */}
      <div className="flex-[1_1_0] flex items-center">
      <button
        onClick={onBack}
        title="Back to Library"
        aria-label="Back to Library"
        data-testid="notes-back"
        // Above a phone's width the tab row has the Library.
        className={cn("sapHoverMint w-8.5 h-8.5 shrink-0 grid place-items-center border-0 rounded-md [background:transparent] text-brand-forest cursor-pointer", inTab && "md:hidden")}
      >
        <svg
          width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <path d="M11 4L6 9l5 5" />
        </svg>
      </button>
      {/* The word goes only when the tools need its room. */}
      {onOriginal && <OriginalButton onClick={onOriginal} wordless={narrow && !bare} />}
      </div>

      {tools && <div className="min-w-0 @max-[760px]:order-last @max-[760px]:basis-full">{tools}</div>}

      <div className="flex-[1_1_0] flex items-center justify-end gap-1.5">
        {!bare && <>
        <SaveState state={saveState} narrow={narrow} />
        {final ? <FinishedActions {...props} /> : <Menu
          open={menu === "actions"}
          onOpenChange={next => onMenu(next ? "actions" : null)}
        >
          <MenuTrigger asChild>
            <button
              title="Document actions"
              aria-label="Document actions"
              data-testid="notes-actions"
              className="sapHoverWarm w-8.5 h-8.5 shrink-0 grid place-items-center border-0 rounded-md bg-transparent text-ink-600 cursor-pointer"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.4" />
                <circle cx="8" cy="8" r="1.4" />
                <circle cx="12.5" cy="8" r="1.4" />
              </svg>
            </button>
          </MenuTrigger>
          <MenuContent label="Document actions" align="end" width="w-60">
            {onRegenerate && (
              <MenuItem
                disabled={replacing}
                onSelect={onRegenerate}
                data-testid="notes-regenerate"
              >
                <svg
                  width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                  strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                >
                  <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
                  <path d="M13.5 2.5V5H11" />
                </svg>
                <span>{regenerating ? "Regenerating…" : "Regenerate notes"}</span>
              </MenuItem>
            )}

            {onRestore && (
              <MenuItem disabled={replacing} onSelect={onRestore} data-testid="notes-restore">
                <svg
                  width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                  strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                >
                  <path d="M2.5 6h7a4 4 0 0 1 0 8H6" />
                  <path d="M5.5 3L2.5 6l3 3" />
                </svg>
                <span>Go back to earlier notes</span>
              </MenuItem>
            )}

            <MenuItem onSelect={onShare} data-testid="notes-share"><Glyph of="share" /><span>Share</span></MenuItem>
            <MenuItem onSelect={onPrint} data-testid="notes-print"><Glyph of="print" /><span>Print</span></MenuItem>

            <MenuSeparator />

            {/* The download formats as their own rows rather than a submenu:
                there are a handful, they are the reason the old Download
                button existed, and a submenu would put them two moves away
                for no gain. They keep the word the design gives them as a
                group heading — "Web page / Markdown / PDF" on their own do
                not say that choosing one downloads it. */}
            <MenuLabel>Download</MenuLabel>
            <DownloadItems downloads={downloads} />
          </MenuContent>
        </Menu>}

        <button
          onClick={onToggleFinal}
          data-testid="notes-finalize"
          className={cn(final ? "sapHoverTintStrong" : "sapHoverForestLight", narrow ? "px-2.5" : "px-3.5", "h-8.5 shrink-0 box-border inline-flex items-center gap-1.5 py-0 rounded-md [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-bold cursor-pointer", final ? "border border-border-strong" : "border border-brand-forest", final ? "bg-leaf-50" : "bg-brand-forest", final ? "text-leaf-800" : "text-sidenav-fg")}
        >
          {final ? (
            <>
              <svg
                width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              >
                <path d="M10.5 2.5l3 3-8 8H2.5v-3z" />
              </svg>
              Edit
            </>
          ) : (
            <>
              {/* Narrow, the saved tick is right beside this one. */}
              {!narrow && <svg
                width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              >
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>}
              Finalize
            </>
          )}
        </button>
        </>}
      </div>
    </header>
    </div>
  );
}
