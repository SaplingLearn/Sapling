"use client";
/**
 * The Notes page's top row: back to the Library, the breadcrumb, the save
 * state, Share, Download, Regenerate, and Finalize / Edit.
 *
 * Its right edge moves with the Ask Clov panel so it is never slid under it,
 * and Share and Download drop their labels when the panel takes the room.
 */
import React from "react";

import { MENU_IN, MENU_OUT } from "../library/primitives";
import { METRICS, SQUEEZE } from "./toolbarModel";
import { cn } from "@/lib/cn";

export type HeaderMenu = "download" | null;

export interface NotesHeaderProps {
  courseLabel: string;
  courseColor: string;
  docTitle: string;
  /** "Saved" / "Saving…" / "Not saved". */
  saveState: string;
  clovOpen: boolean;
  /**
   * The row cannot hold the toolbar with the action labels showing, so the
   * actions wear their icon-only form — the same `METRICS.narrow` treatment
   * Clov's panel already triggers. Keeps everything on one line, which is
   * what the handoff draws.
   */
  compact: boolean;
  final: boolean;
  onBack: () => void;
  onShare: () => void;
  onToggleFinal: () => void;
  onRegenerate: () => void;
  regenerating: boolean;
  menu: HeaderMenu;
  onMenu: (m: HeaderMenu) => void;
  menuClosing: boolean;
  downloads: { label: string; ext: string; run: () => void }[];
  /** The formatting toolbar, rendered as the row's middle cell. */
  center?: React.ReactNode;
  /** Measured by the page so the toolbar can sit between the two groups. */
  leftRef: React.RefObject<HTMLDivElement | null>;
  rightRef: React.RefObject<HTMLDivElement | null>;
}

export function NotesHeader(props: NotesHeaderProps) {
  const {
    courseLabel, courseColor, docTitle, saveState, clovOpen, compact, final, onBack, onShare,
    onToggleFinal, onRegenerate, regenerating, menu, onMenu, menuClosing, downloads,
    leftRef, rightRef, center,
  } = props;

  // Either reason to be narrow produces the same row — for the BUTTONS.
  const tight = clovOpen || compact;
  const m = tight ? METRICS.narrow : METRICS.wide;
  // But not for the header's own right edge. `headerRight` exists to keep the
  // row clear of Clov's panel, so it answers to the panel and nothing else.
  // Letting `compact` move it made the two feed each other: collapsing the
  // actions pulled the header in by 440px, which shrank the row that had
  // asked them to collapse, and the labels could never come back.
  const edge = (clovOpen ? METRICS.narrow : METRICS.wide).headerRight;
  const iconButton: React.CSSProperties = {
    minWidth: 36, justifyContent: "center", height: 36, boxSizing: "border-box",
    display: "inline-flex", alignItems: "center", gap: 7,
    padding: `0 ${m.headerButtonPad}`,
    transition: `padding ${SQUEEZE}, background 120ms`,
    borderRadius: 10, font: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer",
    border: "1px solid rgba(42,39,31,0.14)", background: "#FFFFFF", color: "#3F3B31",
  };

  return (
    <header className="[animation:sapFadeIn_260ms_cubic-bezier(0.2,_0.7,_0.2,_1)_820ms_both] absolute top-0 left-0 z-10 [transition:right_380ms_cubic-bezier(0.3,_0.7,_0.2,_1)] h-19 shrink-0 flex items-center gap-3.5 pt-0 pr-7 pb-0 pl-8 bg-transparent" style={{ right: edge }}>
      <button
        onClick={onBack}
        title="Back to Library"
        aria-label="Back to Library"
        data-testid="notes-back"
        className="sapHoverMint w-8.5 h-8.5 shrink-0 mt-0 -mr-2.5 mb-0 -ml-2 grid place-items-center border-0 rounded-[9px] [background:transparent] text-brand-forest cursor-pointer"
      >
        <svg
          width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        >
          <path d="M11 4L6 9l5 5" />
        </svg>
      </button>

      <div ref={leftRef} className="relative flex items-center min-w-0 flex-[0_1_auto]">
        <nav aria-label="Breadcrumb" className="flex-[0_1_auto] flex items-center gap-2.5 leading-none min-w-0 h-7 [text-shadow:0_0_2px_var(--ink-0),_0_0_8px_var(--ink-0),_0_0_14px_var(--ink-0),_0_0_22px_var(--ink-0)] text-[15px] text-text-muted whitespace-nowrap" style={{ maxWidth: m.navMax }}>
          <span className="shrink-0 inline-flex items-center gap-2 leading-none">
            <span className="block shrink-0 w-[9px] h-[9px] rounded-[50%]" style={{ background: courseColor }} />
            <span>{courseLabel}</span>
          </span>
          <span className="shrink-0">/</span>
          <span title={docTitle} className="min-w-0 text-ink-800 font-bold overflow-hidden text-ellipsis whitespace-nowrap">{docTitle}</span>
        </nav>
        <span data-testid="notes-save-state" className={cn("absolute left-0 top-[calc(100%_+_4px)] inline-flex items-center gap-1.5 whitespace-nowrap text-base [text-shadow:0_0_2px_var(--ink-0),_0_0_8px_var(--ink-0),_0_0_14px_var(--ink-0)]", saveState === "Not saved" ? "text-err" : "text-text-muted")}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3.5 8.5l3 3 6-7" fill="none"
              stroke={saveState === "Not saved" ? "#A8443F" : "#597536"}
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            />
          </svg>
          {saveState}
        </span>
      </div>

      {/* The toolbar sits here, so the row cannot put it anywhere else. */}
      {center ?? <div className="flex-1" />}

      <div ref={rightRef} className="shrink-0 flex items-center gap-1.5 ml-1">
        {!final && (
          <button
            onClick={onRegenerate}
            disabled={regenerating}
            title="Rebuild these notes from the document"
            aria-label="Regenerate notes"
            data-testid="notes-regenerate"
            className={cn("sapHoverWarm", regenerating ? "opacity-60" : "opacity-100")}
            style={{ ...iconButton }}
          >
            <svg
              width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            >
              <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
              <path d="M13.5 2.5V5H11" />
            </svg>
            {/*
              * Icon-only at every width. The handoff draws three actions
              * here — Share, Download, Finalize — and this is a fourth the
              * prototype does not have. Labelling it is what pushed the row
              * onto two lines at 1920 (measured 2026-11-27: it took ~89px of
              * a corridor that was 20px short). Its tooltip and aria-label
              * still name it, and `regenerating` shows in the glyph's spin.
              */}
          </button>
        )}

        <button
          onClick={onShare}
          title="Share"
          aria-label="Share"
          data-testid="notes-share"
          className="sapHoverWarm"
          style={iconButton}
        >
          <svg
            width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          >
            <path d="M8 10V2.5M5 5.5l3-3 3 3M3 9v3.5h10V9" />
          </svg>
          {!tight && <span>Share</span>}
        </button>

        <div className="relative">
          <button
            onClick={() => onMenu(menu === "download" ? null : "download")}
            title="Download"
            aria-label="Download"
            aria-expanded={menu === "download"}
            data-testid="notes-download"
            className="sapHoverWarm"
            style={iconButton}
          >
            <svg
              width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
            >
              <path d="M8 2.5V10M5 7l3 3 3-3M3 13.5h10" />
            </svg>
            {!tight && <span>Download</span>}
          </button>
          {menu === "download" && (
            <div role="menu" className="absolute top-11.5 right-0 z-12 w-55 [transform-origin:top_right] bg-bg-panel border border-[rgba(42,39,31,0.14)] rounded-[12px] [box-shadow:0_14px_36px_rgba(25,37,11,0.16)] p-1.5 flex flex-col gap-px" style={{ animation: menuClosing ? MENU_OUT : MENU_IN }}>
              {downloads.map(d => (
                <button
                  key={d.ext}
                  role="menuitem"
                  className="sapHoverMenu flex items-center justify-between py-[9px] px-2.5 border-0 rounded-[8px] [background:transparent] [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-ink-800 text-left cursor-pointer"
                  onClick={() => { d.run(); onMenu(null); }}
                >
                  <span>{d.label}</span>
                  <span className="[font-family:var(--font-mono)] text-sm font-normal text-ink-400">{d.ext}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onToggleFinal}
          data-testid="notes-finalize"
          className={cn(final ? "sapHoverTintStrong" : "sapHoverForestLight", "h-9 box-border inline-flex items-center gap-[7px] py-0 px-3.5 rounded-md [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-bold cursor-pointer", final ? "border border-[rgba(42,39,31,0.14)]" : "border border-brand-forest", final ? "bg-leaf-50" : "bg-brand-forest", final ? "text-leaf-800" : "text-sidenav-fg")}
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
