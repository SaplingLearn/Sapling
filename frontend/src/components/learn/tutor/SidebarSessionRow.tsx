"use client";
import React, { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/lib/useConfirm";
import { SESSION_NAME_MAX } from "@/lib/inputLimits";
import { Icon } from "../../Icon";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../../ui/Menu";

/** The "…" button: on the row's title line, where the course dot sits. It
 *  has no hover look of its own: appearing on the row's hover is it (owner,
 *  2026-12-05). */
/** The row menu's items: compact, sized to the sidebar's text (owner,
 *  2026-12-06: the app's 44px menu rows were far too large here). */
const ITEM = "min-h-8 gap-2 px-2.5 text-sm";

const MORE = "inline-grid size-6.5 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-muted";

/**
 * One of the sidebar's chats that the student can rename and delete (#866
 * K31; owner, 2026-12-01: kept in the Tutor). `children` is the button that
 * opens the session. On hover or keyboard focus a "…" menu takes the course
 * dot's place (owner, 2026-12-05) with Rename and Delete. Rename edits the
 * name in place: Enter or leaving the field saves, Escape keeps the old name.
 * Delete asks once more: the first pick keeps the menu open and turns the item
 * into a red "Confirm delete"; the second deletes.
 */
export function SidebarSessionRow<R extends { id: string }>({ row, title, onRename, onDelete, children }: {
  row: R;
  title: string;
  onRename: (row: R, topic: string) => void;
  onDelete: (row: R) => void;
  children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [open, setOpen] = useState(false);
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
        className="h-8.5 w-full rounded-sm border border-accent bg-bg-panel px-2 font-sans text-md text-text outline-none ring-3 ring-focus-halo"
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
    <div data-testid={`tutor-session-row-${row.id}`} data-menu={open ? "open" : undefined} className="group/row relative flex items-center">
      {children}
      <div className={cn("absolute top-1 right-1 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100",
        open && "opacity-100")}>
        <Menu open={open} onOpenChange={(next) => { setOpen(next); if (!next) del.reset(); }}>
          <MenuTrigger asChild>
            <button type="button" className={MORE} data-testid={`tutor-session-menu-${row.id}`} aria-label={`More for “${title}”`}>
              <Icon name="more" size={14} />
            </button>
          </MenuTrigger>
          <MenuContent label={`“${title}”`} align="end" width="w-32" className="p-1"
            // Rename swaps the row for its field: focus stays in the field
            onCloseAutoFocus={(e) => { if (!settled.current) e.preventDefault(); }}>
            <MenuItem className={ITEM} data-testid={`tutor-session-rename-${row.id}`}
              onSelect={() => { settled.current = false; setDraft(title); setEditing(true); }}>
              <Icon name="pencil" size={13} />Rename
            </MenuItem>
            <MenuItem data-testid={`tutor-session-delete-${row.id}`}
              aria-label={del.armed ? `Confirm delete “${title}”` : `Delete “${title}”`}
              className={cn(ITEM, "text-err [&_svg]:text-err", del.armed && "bg-err text-white data-[highlighted]:bg-err [&_svg]:text-white")}
              onSelect={(e) => { if (!del.armed) e.preventDefault(); del.trigger(); }}>
              <Icon name="trash" size={13} />{del.armed ? "Confirm delete" : "Delete"}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}
