"use client";
/**
 * The Notes page's top row: back to the Library, the breadcrumb, the save
 * state, and what can be done with the document.
 *
 * While it is being written that is Finalize, with the rest behind a "⋯": the
 * formatting toolbar needs the room. Finished notes have no toolbar, and
 * sharing, printing and downloading are what is left to do with them, so those
 * are buttons that say so.
 *
 * Its right edge moves with the Ask Clov panel so it is never slid under it.
 */
import React from "react";

import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui/Menu";
import { METRICS, SQUEEZE } from "./toolbarModel";
import { cn } from "@/lib/cn";

export type HeaderMenu = "actions" | "download" | null;

export interface NotesHeaderProps {
  courseLabel: string;
  courseColor: string;
  docTitle: string;
  /** "Saved" / "Saving…" / "Not saved". */
  saveState: string;
  clovOpen: boolean;
  final: boolean;
  onBack: () => void;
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
  /** The formatting toolbar, rendered as the row's middle cell. */
  center?: React.ReactNode;
  /** Measured by the page so the toolbar can sit between the two groups. */
  leftRef: React.RefObject<HTMLDivElement | null>;
  rightRef: React.RefObject<HTMLDivElement | null>;
}

const PATHS = {
  share: ["M8 10V2.5M5 5.5l3-3 3 3M3 9v3.5h10V9"],
  print: ["M4.5 5.5v-3h7v3", "M4.5 11.5h-2v-6h11v6h-2", "M4.5 9.5h7v4h-7z"],
  download: ["M8 2.5V10M5 7l3 3 3-3M3 13.5h10"],
  chevron: ["M4.5 6.5L8 10l3.5-3.5"],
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

export function NotesHeader(props: NotesHeaderProps) {
  const {
    courseLabel, courseColor, docTitle, saveState, clovOpen, final, onBack, onShare, onPrint,
    onToggleFinal, onRegenerate, regenerating, onRestore, replacing, menu, onMenu, downloads,
    leftRef, rightRef, center,
  } = props;

  // One input, one row. Clov's panel is the only thing that changes the
  // header's shape: it narrows the metrics and pulls the right edge in so
  // the row is never slid under the panel. Everything else — a long title, a
  // narrow window — is absorbed by the breadcrumb truncating and the
  // toolbar's overflow menu, not by another size tier.
  const m = clovOpen ? METRICS.narrow : METRICS.wide;
  const edge = m.headerRight;
  const iconButton: React.CSSProperties = {
    padding: `0 ${m.headerButtonPad}`,
    transition: `padding ${SQUEEZE}, background var(--dur-fast)`,
  };

  return (
    <header className="[animation:sapFadeIn_var(--dur)_var(--ease)_var(--notes-arrive)_both] absolute top-0 left-0 z-10 [transition:right_var(--dur-slow)_var(--ease)] h-19 shrink-0 flex items-center gap-3.5 pt-0 pr-7 pb-0 pl-8 bg-transparent" style={{ right: edge }}>
      <button
        onClick={onBack}
        title="Back to Library"
        aria-label="Back to Library"
        data-testid="notes-back"
        className="sapHoverMint w-8.5 h-8.5 shrink-0 mt-0 -mr-2.5 mb-0 -ml-2 grid place-items-center border-0 rounded-md [background:transparent] text-brand-forest cursor-pointer"
      >
        <svg
          width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <path d="M11 4L6 9l5 5" />
        </svg>
      </button>

      {/*
        * The breadcrumb and the save state on ONE line, and the breadcrumb is
        * the row's only flexible part: `min-w-0` lets the title ellipsis away
        * so the cluster can give the toolbar its width back.
        *
        * The save state used to be absolutely positioned under the
        * breadcrumb, which is what the bar collided with when it took a row
        * of its own. Inline it cannot be collided with, and it reads as what
        * it is — a status for the document named beside it.
        */}
      {/* `1 1 auto`, where the toolbar cell is `0 1 auto`: when the row runs
          short the breadcrumb gives way before the bar does, which is what
          lets it truncate (it has `text-ellipsis` and a `title`) instead of
          holding its full width while the bar is squeezed to nothing. */}
      <div ref={leftRef} className="flex items-center gap-3 min-w-0 flex-[1_1_auto]">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2.5 leading-none min-w-0 h-7 [text-shadow:0_0_var(--sp-1)_var(--ink-0),_0_0_var(--sp-4)_var(--ink-0),_0_0_var(--sp-7)_var(--ink-0),_0_0_var(--sp-11)_var(--ink-0)] text-base text-text-muted whitespace-nowrap" style={{ maxWidth: m.navMax }}>
          <span className="shrink-0 inline-flex items-center gap-2 leading-none">
            <span className="block shrink-0 w-2 h-2 rounded-[50%]" style={{ background: courseColor }} />
            <span>{courseLabel}</span>
          </span>
          <span className="shrink-0">/</span>
          <span title={docTitle} className="min-w-0 text-ink-800 font-bold overflow-hidden text-ellipsis whitespace-nowrap">{docTitle}</span>
        </nav>
        <span data-testid="notes-save-state" className={cn("shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap text-base [text-shadow:0_0_var(--sp-1)_var(--ink-0),_0_0_var(--sp-4)_var(--ink-0),_0_0_var(--sp-7)_var(--ink-0)]", saveState === "Not saved" ? "text-err" : "text-text-muted")}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3.5 8.5l3 3 6-7" fill="none"
              stroke={saveState === "Not saved" ? "var(--err)" : "var(--brand-forest-bright)"}
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            />
          </svg>
          {/* Narrow, the tick alone carries "Saved"; a state that is NOT the
              quiet one still says so in words. */}
          <span className={cn(clovOpen && saveState !== "Not saved" && "sr-only")}>{saveState}</span>
        </span>
      </div>

      {/* The toolbar sits here, so the row cannot put it anywhere else. */}
      {center ?? <div className="flex-1" />}

      {/*
        * While writing, two controls at every width: the one thing you came
        * here to do (Finalize) and everything else behind a single "⋯".
        *
        * It used to be four side by side — Regenerate, Share, Download,
        * Finalize — two of which dropped their labels when the row got tight,
        * so the cluster changed width, which changed how much room the
        * toolbar thought it had. A fixed-width cluster cannot do that to the
        * row, and the actions inside the menu are easier to tell apart as
        * named rows than as three similar outline glyphs.
        */}
      <div ref={rightRef} className="shrink-0 flex items-center gap-1.5 ml-1">
        {final ? <FinishedActions {...props} /> : <Menu
          open={menu === "actions"}
          onOpenChange={next => onMenu(next ? "actions" : null)}
        >
          <MenuTrigger asChild>
            <button
              title="Document actions"
              aria-label="Document actions"
              data-testid="notes-actions"
              className="sapHoverWarm min-w-9 h-9 box-border inline-flex items-center justify-center gap-1.5 border border-border-strong rounded-md bg-bg-panel text-ink-600 [font-family:inherit] text-base font-bold cursor-pointer"
              style={iconButton}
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
          className={cn(final ? "sapHoverTintStrong" : "sapHoverForestLight", "h-9 box-border inline-flex items-center gap-1.5 py-0 px-3.5 rounded-md [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-bold cursor-pointer", final ? "border border-border-strong" : "border border-brand-forest", final ? "bg-leaf-50" : "bg-brand-forest", final ? "text-leaf-800" : "text-sidenav-fg")}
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
              <svg
                width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              >
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
              Finalize
            </>
          )}
        </button>
      </div>
    </header>
  );
}
