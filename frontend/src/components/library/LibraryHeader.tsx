"use client";
/**
 * The Library's top row: the title, the Upload split button with its New
 * menu, and the search field that carries the Sort and Type dropdowns (the
 * shared `ui/SearchFieldMenu`, so they are `ui/Menu` rather than the
 * handoff's hand-drawn popovers).
 *
 * Every value is the design handoff's literal — see `Sapling Library v2.dc.html`.
 */
import { ReturnBackLink } from "@/components/ReturnBackLink";
import React from "react";
import Link from "next/link";

import type { Document as Doc } from "@/lib/types";
import { Glyph as ToolGlyph, TOOL } from "../study/hubUi";
import { studyGuideHref } from "@/lib/toolHrefs";
import { Glyph, FolderIcon, MENU_IN, MENU_OUT, MenuDivider, MenuScrim, CONTROL_H } from "./primitives";
import { TYPE_ORDER, TYPES, SORTS, type SortKey } from "./libraryModel";
import { cn } from "@/lib/cn";
import { FOLDER_INPUT_PROPS } from "@/lib/upload/folderFiles";
import { SearchField } from "@/components/ui/SearchField";
import { SearchFieldDivider, SearchFieldMenu, type SearchFieldMenuOption } from "@/components/ui/SearchFieldMenu";
import { usePane } from "../workspace/WorkspaceContext";

/**
 * The header's one hand-built popover, the Upload split button's New menu.
 * Sort and Type are `SearchFieldMenu`s (Radix), which own their open state.
 */
export type HeaderMenu = "upload" | null;

type TypeFilter = Doc["category"] | "all";

const SORT_OPTIONS = SORTS.map(([value, label]) => ({ value, label }));
/** Each type with its colour and how many documents in view have it. */
function typeOptions(typeCounts: Record<string, number>, scopedCount: number): SearchFieldMenuOption<TypeFilter>[] {
  return [
    { value: "all", label: "All Types", swatch: "none", count: scopedCount },
    ...TYPE_ORDER.map(k => ({ value: k, label: TYPES[k].label, swatch: TYPES[k].color, count: typeCounts[k] || 0 })),
  ];
}

export interface LibraryHeaderProps {
  query: string;
  onQuery: (q: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  fileRef: React.RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
  onNewDocument: () => void;
  onNewFolder: () => void;
  sort: SortKey;
  onSort: (s: SortKey) => void;
  type: TypeFilter;
  onType: (t: TypeFilter) => void;
  /** Documents in view per type, for the Type menu's counts. */
  typeCounts: Record<string, number>;
  /** Documents in view, the "All Types" count. */
  scopedCount: number;
  menu: HeaderMenu;
  /** Null closes the open menu through the exit animation. */
  onMenu: (m: HeaderMenu) => void;
  menuClosing: boolean;
  /** Disabled until the student is enrolled in something to upload into. */
  canUpload: boolean;
  /** A course is in scope, so a new document has an offering to key on. */
  canNewDocument: boolean;
}

/**
 * The way out to the Study Guides hub.
 *
 * The guides used to be listed inline above the documents; the hub owns that
 * list, and the design handoff has no guides section at all (it knows "Study
 * Guide" only as a document category).
 *
 * Sized to match Upload beside it — same 48px height, 12px radius and 15/700
 * type — so the two read as one pair of page actions rather than a primary
 * button with a chip stuck to it. It keeps the Study hub's `TOOL.guide` tint
 * on the glyph, and the secondary surface, so Upload is still clearly the
 * primary of the two.
 */
function GuidesButton() {
  return (
    <Link
      href={studyGuideHref()}
      data-testid="library-guides"
      className="btn btn--sm py-0 px-4 text-md mr-2 max-md:mr-0 half:mr-0 whitespace-nowrap shrink-0 no-underline"
      style={{ height: CONTROL_H }}
    >
      <span aria-hidden="true" className="grid" style={{ color: TOOL.guide.fg }}>
        <ToolGlyph name={TOOL.guide.icon} size={14} />
      </span>
      {TOOL.guide.title}
    </Link>
  );
}

/** The upload menu's rows: Upload Documents, Upload Folder, New Folder. */
const MENU_ITEM = "sapHoverMenu flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left cursor-pointer";
const UPLOAD_GREEN = "#445D22";

export function LibraryHeader(props: LibraryHeaderProps) {
  const {
    query, onQuery, searchRef, fileRef, onFiles, onNewDocument, onNewFolder,
    sort, onSort, type, onType, typeCounts, scopedCount, menu, onMenu, menuClosing, canUpload, canNewDocument,
  } = props;
  const { active } = usePane();
  const menuAnim = menuClosing ? MENU_OUT : MENU_IN;
  // Picks a whole folder; its files are sorted like any other pick.
  const folderRef = React.useRef<HTMLInputElement>(null);

  // Escape closes whichever header menu is open. The design handoff binds
  // Escape only inside text inputs, so a menu opened by keyboard could be
  // dismissed only by clicking its scrim — which is a mouse-only exit from a
  // keyboard-reachable control. One listener covers all three menus because
  // they share `menu`/`onMenu`, and it closes through the same exit animation
  // a scrim click does.
  React.useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onMenu(null); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu, onMenu]);

  return (
    <header className="relative z-20 [animation:sapFadeIn_260ms_cubic-bezier(0.2,_0.7,_0.2,_1)_both] [grid-column:1] [grid-row:1] flex items-center gap-4 mb-6 max-md:flex-wrap max-md:gap-y-3 half:flex-wrap half:gap-y-3">
      <div className="flex flex-col gap-3.5 shrink-0">
        <h1 className="m-0 font-serif text-[34px] font-semibold tracking-[-0.02em] leading-[1.15] shrink-0">Library</h1>

      </div>

      <SearchField
        testid="library-search"
        inputRef={searchRef}
        value={query}
        onChange={onQuery}
        label="Search documents"
        placeholder="Search titles, summaries, and concepts"
        shortcut={active ? "/" : undefined}
        className="flex-1 max-w-210 ml-6 max-md:order-last max-md:basis-full max-md:ml-0 max-md:max-w-none half:order-last half:basis-full half:ml-0 half:max-w-none"
        trailing={
          <>
            <SearchFieldMenu
              label="Sort"
              testid="library-sort"
              value={sort}
              options={SORT_OPTIONS}
              onChange={onSort}
            />
            <SearchFieldDivider />
            <SearchFieldMenu
              label="Type"
              testid="library-type"
              value={type}
              options={typeOptions(typeCounts, scopedCount)}
              onChange={onType}
            />
          </>
        }
      />
        <div className="flex items-center gap-2.5 shrink-0 ml-auto max-md:relative max-md:flex-wrap max-md:max-w-full half:flex-wrap half:max-w-full">
          <GuidesButton />
          {/* Below md the menu opens from the row's left edge, not the button's:
              beside Study Guide the button starts too far right for it to fit. */}
          <div className="relative max-md:static shrink-0 flex">
            <button
              data-testid="library-upload"
              className={cn(canUpload && "sapHoverForest", "inline-flex items-center gap-2 pt-0 pr-3.5 pb-0 pl-4 border-0 [background:#445D22] text-accent-fg rounded-sm [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-md font-bold", canUpload ? "cursor-pointer" : "cursor-not-allowed [background:var(--bg-subtle)] text-ink-400")}
              onClick={() => onMenu(menu === "upload" ? null : "upload")}
              aria-haspopup="menu"
              aria-expanded={menu === "upload"}
              disabled={!canUpload}
              title={canUpload ? "Upload documents" : "Enroll in a course first"}
              style={{ height: CONTROL_H }}
            >
              <Glyph name="upload" size={14} />
              Upload
              <span className="w-px h-4.5 mt-0 mr-0.5 mb-0 ml-1.5 bg-[color-mix(in_srgb,_var(--text-on-fill)_30%,_transparent)]" />
              <Glyph name="chevronDown" size={11} />
            </button>

            <input
              ref={fileRef}
              data-testid="library-upload-input"
              type="file"
              multiple
              accept=".pdf,.pptx,.docx,.xlsx"
              onChange={e => {
                const files = [...(e.target.files || [])];
                if (files.length) onFiles(files);
              }}
              className="hidden"
            />
            <input
              ref={folderRef}
              data-testid="library-upload-folder-input"
              type="file"
              {...FOLDER_INPUT_PROPS}
              onChange={e => {
                const files = [...(e.target.files || [])];
                if (files.length) onFiles(files);
              }}
              className="hidden"
            />

            {menu === "upload" && (
              <>
                <MenuScrim onClick={() => onMenu(null)} />
                <div role="menu" className="absolute top-[calc(100%+6px)] right-0 z-31 w-59 [transform-origin:top_right] max-md:right-auto max-md:left-0 max-md:[transform-origin:top_left] bg-bg-panel border border-border-strong rounded-md [box-shadow:var(--shadow-lg)] p-1.5 flex flex-col gap-px" style={{ animation: menuAnim }}>
                  <button
                    role="menuitem" data-testid="library-upload-documents"
                    className={MENU_ITEM}
                    onClick={() => {
                      onMenu(null);
                      const el = fileRef.current;
                      if (el) { el.value = ""; el.click(); }
                    }}
                  >
                    <Glyph name="upload" size={16} fill={UPLOAD_GREEN} />
                    Upload Documents
                  </button>
                  <button
                    role="menuitem" data-testid="library-upload-folder"
                    className={MENU_ITEM}
                    onClick={() => {
                      onMenu(null);
                      const el = folderRef.current;
                      if (el) { el.value = ""; el.click(); }
                    }}
                  >
                    <Glyph name="upload" size={16} fill={UPLOAD_GREEN} />
                    Upload Folder
                  </button>
                  <MenuDivider />
                  {/* A document keys on a course offering (`documents.offering_id`
                      is NOT NULL since 0025), so a blank one needs a course the
                      same way an upload does — the upload dialog asks for one,
                      and at "All Documents" there is nobody to ask. */}
                  <button
                    role="menuitem"
                    data-testid="library-new-document"
                    disabled={!canNewDocument}
                    title={canNewDocument ? "New Document" : "Open a course first: a document belongs to one"}
                    className={cn(
                      "flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left",
                      canNewDocument ? "sapHoverMenu text-ink-800 cursor-pointer" : "text-ink-400 cursor-not-allowed",
                    )}
                    onClick={onNewDocument}
                  >
                    <svg
                      width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--brand-forest)"
                      strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"
                    >
                      <path d="M6 3h8l4 4v14H6z" />
                      <path d="M14 3v4h4" />
                    </svg>
                    New Document
                  </button>
                  <button role="menuitem" className={MENU_ITEM} onClick={onNewFolder}>
                    <FolderIcon size={16} />
                    New Folder
                  </button>
                </div>
              </>
            )}
          </div>
          {/* opened from the Tutor (`?return=`): the way back there, last as on every page that has one */}
          <ReturnBackLink />
        </div>
    </header>
  );
}
