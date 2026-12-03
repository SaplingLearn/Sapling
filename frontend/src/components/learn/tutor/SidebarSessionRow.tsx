"use client";
import React, { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/lib/useConfirm";
import { Icon } from "../../Icon";
import type { TutorSessionRow } from "./sessions";

/** A session name's cap, as the legacy Learn screen's rename field has it. */
const SESSION_NAME_MAX = 120;

const ACT = "inline-grid size-6.5 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-muted transition-colors hover:bg-bg-panel hover:text-text";

/**
 * One of the sidebar's recents that the student can rename and delete (#866
 * K31; owner, 2026-12-01: kept in the Tutor). `children` is the button that
 * opens the session. Rename and Delete show on hover or keyboard focus. Rename
 * edits the name in place: Enter or leaving the field saves, Escape keeps the
 * old name. Delete asks once more (the bin turns red) before it deletes.
 */
export function SidebarSessionRow({ row, title, onRename, onDelete, children }: {
  row: TutorSessionRow;
  title: string;
  onRename: (row: TutorSessionRow, topic: string) => void;
  onDelete: (row: TutorSessionRow) => void;
  children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  // Enter or Escape unmounts the field, which can fire its blur: an edit is
  // settled once, so that blur neither saves nor saves twice.
  const settled = useRef(true);
  const del = useConfirm(() => onDelete(row));
  const finish = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    setEditing(false);
    const next = draft.trim();
    if (keep && next && next !== title) onRename(row, next);
  };

  if (editing) {
    return (
      <input autoFocus aria-label="Session name" data-testid={`tutor-session-name-${row.id}`}
        className="h-8.5 w-full rounded-sm border border-accent bg-bg-panel px-2 font-sans text-md text-text outline-none shadow-[0_0_0_3px_var(--color-focus-halo)]"
        value={draft} maxLength={SESSION_NAME_MAX}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== "Escape") return;
          e.preventDefault();
          finish(e.key === "Enter");
        }} />
    );
  }
  return (
    <div data-testid={`tutor-session-row-${row.id}`} className="group/row relative flex items-center">
      {children}
      <div className={cn("absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100",
        del.armed && "opacity-100")}>
        <button type="button" className={ACT} data-testid={`tutor-session-rename-${row.id}`} aria-label={`Rename “${title}”`}
          onClick={() => { settled.current = false; setDraft(title); setEditing(true); }}>
          <Icon name="pencil" size={13} />
        </button>
        <button type="button" data-testid={`tutor-session-delete-${row.id}`}
          className={cn(ACT, del.armed && "bg-err text-white hover:bg-err hover:text-white")}
          aria-label={del.armed ? `Confirm delete “${title}”` : `Delete “${title}”`}
          title={del.armed ? "Click again to delete" : undefined} onClick={del.trigger}>
          <Icon name="trash" size={13} />
        </button>
      </div>
    </div>
  );
}
