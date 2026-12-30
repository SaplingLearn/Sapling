"use client";
/**
 * The dialog a row's "⋯" opens: Open, Notes, View original, Read again, Rename,
 * Download Notes, Move, Add to Folder, Type, Scan to Knowledge Graph, Move to Trash.
 *
 * **Open** goes to the document's own page, **Read again** goes there and asks.
 *
 * Three things are not in the prototype's menu and are here deliberately:
 *
 *  - **Type** and **Scan to Knowledge Graph** are the old Library's per
 *    -document controls (`updateDocumentCategory`, `scanDocumentConcepts`).
 *    The redesign drops the detail panel they lived in, so they move to the
 *    closest matching spot, which is this menu (README §2.3).
 *  - The prototype's **Download** is a stub that only closes the menu. Sapling
 *    keeps the uploaded file (#1087), so the item is **View original**:
 *    shown only while the document has one (`has_original`), a link to
 *    `GET /api/documents/doc/{id}/original` in a new tab. Older documents
 *    have no original (their bytes were cleared after processing).
 *    **Download Notes** opens the notes page, where the exports are. In the
 *    workspace (flag `library_workspace`) Open is the original, so there is
 *    no View original, and this item is **Open Notes** or **Create Notes**.
 *  - The **summary and the key concepts** the pipeline extracted. v2 drops the
 *    preview panel they used to live in, and the prototype's menu does not
 *    show them — but they are the old Library's content, and the handoff is
 *    explicit that nothing may be dropped (README §2.3: keep it, in the
 *    closest matching spot). This dialog is that spot: it is what replaced the
 *    panel, and it already holds the panel's other controls.
 */
import React from "react";
import Link from "next/link";

import type { DocFolder, Document as Doc } from "@/lib/types";
import { documentOriginalUrl, type EnrolledCourse } from "@/lib/api";
import { usePane } from "@/components/workspace/WorkspaceContext";
import { LibraryDocNext } from "./LibraryDocNext";
import { notesHref } from "@/lib/original/notesAction";
import { TYPE_ORDER, TYPES, courseLabelWithName, documentHref, fromFile, openHref, originalStateOf } from "./libraryModel";
import { FolderIcon, Glyph, MENU_IN, MENU_OUT, MenuDivider, MenuScrim } from "./primitives";
import { cn } from "@/lib/cn";

/** Where the dialog sits, in the scroll section's own coordinates. */
export interface MenuPosition {
  top: string;
  bottom: string;
  right: string;
  maxHeight: string;
  origin: "top right" | "bottom right";
}

/**
 * Anchor the dialog to a row's button, flipping it above the button once the
 * button is past the half-way line — the prototype's rule, so a menu on the
 * last row opens upward instead of off the bottom.
 */
export function menuPositionFor(button: HTMLElement, section: HTMLElement): MenuPosition {
  const sr = section.getBoundingClientRect();
  // The section may be transform-scaled by a parent; divide it back out.
  const k = sr.width / section.offsetWidth || 1;
  const b = button.getBoundingClientRect();
  const height = section.offsetHeight;
  const top = (b.bottom - sr.top) / k + 6;
  const bottomEdge = (b.top - sr.top) / k - 6;
  const right = Math.max(0, (sr.right - b.right) / k);
  const up = top > height * 0.5;
  return up
    ? {
      top: "auto",
      bottom: `${height - bottomEdge}px`,
      right: `${right}px`,
      maxHeight: `${bottomEdge - 8}px`,
      origin: "bottom right",
    }
    : {
      top: `${top}px`,
      bottom: "auto",
      right: `${right}px`,
      maxHeight: `${height - top - 12}px`,
      origin: "top right",
    };
}

/** A plain action row (Rename, View original). */
const ACTION_ITEM = "sapHoverMenu flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left cursor-pointer";
const LINK_ITEM = cn(ACTION_ITEM, "no-underline");

export type DocMenuSub = "course" | "folder" | "type" | null;

export interface DocMenuProps {
  doc: Doc;
  position: MenuPosition;
  closing: boolean;
  courses: EnrolledCourse[];
  folders: DocFolder[];
  sub: DocMenuSub;
  onSub: (s: DocMenuSub) => void;
  onClose: () => void;
  onOpen: () => void;
  onReadAgain: () => void;
  onRename: () => void;
  /** To the notes, writing them first in the workspace when there are none. */
  onNotes: () => void;
  /** Flag `library_workspace`: Open shows the original. */
  workspace: boolean;
  onMoveCourse: (courseId: string | null) => void;
  onMoveFolder: (folderId: string | null) => void;
  onType: (c: Doc["category"]) => void;
  onScan: () => void;
  scanState: "idle" | "scanning" | "done";
  onTrash: () => void;
}

/**
 * What the pipeline read out of the document: its summary, and the concepts it
 * linked to the knowledge graph. The old Library showed these in a panel that
 * v2 removes; they are kept here rather than lost.
 *
 * A concept's description is markdown in the old panel. Here it is the plain
 * name — the dialog is 240px wide, and the description belongs on the Notes
 * page, which is a click away under Open.
 */
function DocumentFacts({ doc }: { doc: Doc }) {
  const concepts = doc.concept_notes ?? [];
  if (!doc.summary && !concepts.length) return null;

  return (
    <>
      <MenuDivider />
      {doc.summary && (
        <>
          <span className="pt-1.5 px-2.5 pb-1 font-sans text-md text-text-muted">Summary</span>
          <p className="m-0 pt-0 px-2.5 pb-1.5 text-md leading-[1.5] text-ink-600 text-pretty">{doc.summary}</p>
        </>
      )}
      {concepts.length > 0 && (
        <>
          <span className="pt-1.5 px-2.5 pb-1 font-sans text-md text-text-muted">Key Concepts ({concepts.length})</span>
          <div className="flex flex-wrap gap-1 pt-0 px-2.5 pb-2">
            {concepts.map((c, i) => (
              <span
                key={`${c.name}-${i}`}
                title={c.description || undefined}
                className="inline-flex items-center h-5.5 py-0 px-2 rounded-sm bg-leaf-50 text-leaf-800 text-sm font-semibold"
              >{c.name}</span>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function DocMenu(props: DocMenuProps) {
  const {
    doc, position, closing, courses, folders, sub, onSub, onClose, onOpen, onRename,
    onNotes, onReadAgain, workspace, onMoveCourse, onMoveFolder, onType, onScan, scanState, onTrash,
  } = props;

  const anim = closing ? MENU_OUT : MENU_IN;
  // In the workspace Open is the original.
  const originalShown = doc.has_original === true && !workspace;
  const notesLabel = !workspace ? "Notes" : doc.has_notes ? "Open Notes" : "Create Notes";
  const { workspace: tabs } = usePane();
  /** In the workspace a plain click goes to a tab; a new browser tab still can. */
  const follow = (go: () => void, always = false) => (e: React.MouseEvent) => {
    if ((!tabs && !always) || e.ctrlKey || e.metaKey || e.shiftKey) { onClose(); return; }
    e.preventDefault();
    go();
  };
  // A folder lives inside a course, so only this document's course offers any.
  const ownFolders = folders.filter(f => (f.course_id || null) === (doc.course_id || null));

  const expander = (label: string, key: Exclude<DocMenuSub, null>) => (
    <button
      role="menuitem"
      aria-expanded={sub === key}
      className="sapHoverMenu flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left cursor-pointer w-full"
      onClick={() => onSub(sub === key ? null : key)}
    >
      <span className="flex-1">{label}</span>
      <span className={cn("inline-flex", sub === key ? "[transform:rotate(180deg)]" : "[transform:none]")}>
        <Glyph name="chevronDown" size={11} fill="var(--text-muted)" />
      </span>
    </button>
  );

  const option = (
    key: string,
    label: string,
    on: boolean,
    pick: () => void,
    icon?: React.ReactNode,
  ) => (
    <button
      key={key}
      role="menuitemradio"
      aria-checked={on}
      className="sapHoverMenu flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] [font-family:inherit] [font-weight:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base text-left cursor-pointer"
      onClick={pick}
    >
      {icon}
      <span className="flex-1">{label}</span>
      <Glyph name="check" size={12} fill="var(--brand-forest)" style={{ opacity: on ? 1 : 0 }} />
    </button>
  );

  const subList = (children: React.ReactNode) => (
    <div role="group" className="flex flex-col gap-px pl-2.5">
      {children}
    </div>
  );

  return (
    <>
      <MenuScrim onClick={onClose} />
      <div
        role="dialog"
        aria-label="Document details"
        data-testid="library-doc-menu"
        className="absolute z-31 w-60 bg-bg-panel border border-border-strong rounded-md [box-shadow:var(--shadow-lg)] flex flex-col overflow-y-auto" style={{ transformOrigin: position.origin, animation: anim, right: position.right, top: position.top, bottom: position.bottom, maxHeight: position.maxHeight }}
      >
        <div className="p-1.5 flex flex-col gap-px">
          {/* The actions are menus inside the dialog (its facts and next steps
              between them are not menu items), so every menuitem has the
              parent ARIA requires. `display: contents` keeps the layout. */}
          <div role="menu" aria-label="Document actions" className="contents">
          <Link role="menuitem" data-testid="library-doc-open" href={openHref(doc)} className={LINK_ITEM} onClick={follow(onOpen)}>
            Open
          </Link>
          {fromFile(doc) && (
            <Link role="menuitem" data-testid="library-doc-notes" href={notesHref(doc.id)} className={LINK_ITEM} onClick={follow(onNotes, workspace)}>
              {notesLabel}
            </Link>
          )}
          {originalShown && (
            <a
              role="menuitem"
              data-testid="library-doc-original"
              href={documentOriginalUrl(doc.id)}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_ITEM}
              onClick={onClose}
            >
              View original<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          {originalStateOf(doc) === "stored" && (
            <Link role="menuitem" data-testid="library-doc-again" href={documentHref(doc.id, { again: true })} className={LINK_ITEM} onClick={follow(onReadAgain)}>
              Read again
            </Link>
          )}
          <button role="menuitem" className={ACTION_ITEM} onClick={onRename}>
            Rename
          </button>
          {!workspace && (
            <button role="menuitem" className={ACTION_ITEM} onClick={onNotes} title="Opens the notes, where you can download them">
              Download Notes
            </button>
          )}

          <MenuDivider />

          {expander("Move", "course")}
          {sub === "course" && subList(
            <>
              {courses.map(c => option(
                c.course_id,
                courseLabelWithName(c),
                doc.course_id === c.course_id,
                () => onMoveCourse(c.course_id),
                <span className={cn("w-2 h-2 rounded-[50%] box-border", c.color ? "border-0" : "border-[1.5px] border-dashed border-ink-400")} style={{ background: c.color || "transparent" }} />,
              ))}
              {option(
                "none",
                "No Course",
                !doc.course_id,
                () => onMoveCourse(null),
                <span className="w-2 h-2 rounded-[50%] bg-transparent border-[1.5px] border-dashed border-ink-400 box-border" />,
              )}
            </>,
          )}

          {ownFolders.length > 0 && (
            <>
              {expander("Add to Folder", "folder")}
              {sub === "folder" && subList(
                ownFolders.map(f => option(
                  f.id,
                  f.name,
                  doc.folder_id === f.id,
                  // Picking the folder it is already in takes it out again,
                  // which is how the prototype's toggle behaves.
                  () => onMoveFolder(doc.folder_id === f.id ? null : f.id),
                  <FolderIcon size={14} />,
                )),
              )}
            </>
          )}

          {expander("Type", "type")}
          {sub === "type" && subList(
            TYPE_ORDER.map(c => option(
              c,
              TYPES[c].label,
              doc.category === c,
              () => onType(c),
              <span className="w-2 h-2 rounded-xs box-border" style={{ background: TYPES[c].color }} />,
            )),
          )}

          <button
            role="menuitem"
            data-testid="library-detail-scan"
            className={cn("sapHoverMenu", "flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left", scanState === "scanning" ? "cursor-default" : "cursor-pointer")}
            onClick={onScan}
            disabled={scanState === "scanning"}
            title="Extend this course's concept graph from this document"
          >
            <span className="flex-1">
              {scanState === "scanning"
                ? "Scanning…"
                : scanState === "done" ? "Scanned ✓" : "Scan to Knowledge Graph"}
            </span>
          </button>
          </div>

          <DocumentFacts doc={doc} />
          <LibraryDocNext doc={doc} />

          <MenuDivider />

          <div role="menu" aria-label="Remove" className="contents">
          <button
            role="menuitem"
            data-testid="library-detail-delete"
            className="sapHoverDanger flex items-center gap-2.5 py-2 px-2.5 border-0 rounded-sm [background:transparent] [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base text-left cursor-pointer text-err font-bold"
            onClick={onTrash}
          >
            Move to Trash
          </button>
          </div>
        </div>
      </div>
    </>
  );
}
