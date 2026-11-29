"use client";
// A dated item opened from the calendar, as a calendar app shows an event: a
// small card beside it (ui/Popover), not a panel. The page stays usable.
//
// One grid with a 20px leading column, so every line of text starts on the
// title's edge:
//
//   ■  Final Project Proposal        ✎  🗑  ✕
//      Saturday, August 1, 2026 · 120 days ago
//   ◆  Exam
//   📖 CS101
//   ≡  Notes
//   ─────────────────────────────────────────
//      [ Add to Google Calendar ]          (only when connected)
//
// The leading column carries the course's colour, the kind's mark and an icon
// per row; the actions sit on the title's line, centred on its first line. Two
// weights only: the title (16px semibold), everything else 13px regular, the
// secondary line dimmer.
import React from "react";
import { deleteAssignment, exportToGoogleCalendar } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { Button, Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import { countdown, longDate, type CalItem } from "./calendarModel";
import { KindMark } from "./CalendarViews";

export const POPOVER_COPY = {
  edit: "Edit",
  delete: "Delete",
  confirmDelete: "Delete?",
  confirmDeleteLabel: "Click again to delete",
  deleteFailed: "Couldn't delete that. Try again.",
  close: "Close",
  google: "Add to Google Calendar",
  sentToGoogle: "Sent to Google Calendar",
  kind: "Kind",
  course: "Course",
  notes: "Notes",
} as const;

/** The leading column and the gap after it: rows below the title indent by both. */
const GRID = "grid grid-cols-[20px_minmax(0,1fr)] gap-x-3";
/** A 32px icon button in the title's line. */
const ACTION = "size-8 p-0 justify-center text-text-dim hover:text-text";

function Row({ lead, label, children }: { lead: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className={cn(GRID, "items-start")}>
      <span aria-hidden className="flex h-5 items-center justify-center text-text-dim">{lead}</span>
      <div className="min-w-0 text-md leading-5 text-text">
        <span className="sr-only">{label}: </span>
        {children}
      </div>
    </div>
  );
}

export function ItemPopover({ item, anchor, userId, today, googleConnected, onClose, onEdit, onChanged }: {
  item: CalItem;
  /** The pill, card or row it was opened from: the card sits beside it. */
  anchor: HTMLElement | null;
  userId: string;
  today: Date;
  googleConnected: boolean;
  onClose: () => void;
  /** Open the full form on this item. */
  onEdit: () => void;
  /** Something was written: reload the calendar (and close on a delete). */
  onChanged: (closed: boolean) => void;
}) {
  // Radix measures the anchor through a ref-shaped object.
  const anchorRef = React.useMemo(() => ({ current: anchor }), [anchor]);
  // Edit hands focus to the form: the closing card must not take it back.
  const editing = React.useRef(false);
  const [sent, setSent] = React.useState(false);
  const [delError, setDelError] = React.useState<string | null>(null);
  const del = useConfirm(async () => {
    setDelError(null);
    try {
      await deleteAssignment(item.id, userId);
      onChanged(true);
    } catch (err) {
      setDelError(humanizeError(err, POPOVER_COPY.deleteFailed));
    }
  });
  const toGoogle = () => exportToGoogleCalendar(userId, [item.id]).then(() => setSent(true)).catch(() => setSent(false));

  return (
    <Popover open onOpenChange={(open) => { if (!open && !editing.current) onClose(); }}>
      <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
      <PopoverContent label={item.title} side="right" align="start" width="w-[22rem]" className="gap-3.5 p-4 pt-3.5"
        data-testid="calendar-popover"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (editing.current) return;
          if (anchor?.isConnected) anchor.focus();
        }}>
        <div className="flex flex-col gap-0.5">
          {/* the title's line: colour · title · actions */}
          <div className="grid grid-cols-[20px_minmax(0,1fr)_auto] gap-x-3 items-start">
            <span aria-hidden className="mt-1.5 size-3 justify-self-center rounded-xs" style={{ background: item.color }} />
            <h2 className="m-0 text-lg font-semibold leading-6 text-text [overflow-wrap:anywhere]" data-testid="calendar-popover-title">{item.title}</h2>
            <div className="-mt-1 -mr-2 flex items-center">
            <Button variant="ghost" size="sm" className={ACTION} aria-label={POPOVER_COPY.edit}
              onClick={() => { editing.current = true; onEdit(); }} data-testid="calendar-popover-edit">
              <Icon name="pencil" size={15} />
            </Button>
            {del.armed ? (
              <Button variant="danger" size="sm" className="h-8 px-2.5 font-semibold" aria-label={POPOVER_COPY.confirmDeleteLabel}
                onClick={del.trigger} data-testid="calendar-popover-delete">
                {POPOVER_COPY.confirmDelete}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" className={ACTION} aria-label={POPOVER_COPY.delete}
                onClick={del.trigger} data-testid="calendar-popover-delete">
                <Icon name="trash" size={15} />
              </Button>
            )}
            <Button variant="ghost" size="sm" className={ACTION} aria-label={POPOVER_COPY.close}
              onClick={onClose} data-testid="calendar-popover-close">
              <Icon name="close" size={15} />
            </Button>
            </div>
          </div>
          {/* the date, under the title and across the card's width */}
          <p className={cn(GRID, "m-0 text-sm leading-5 text-text-dim")}>
            <span aria-hidden />
            <span>
              {longDate(item.day)}, {item.day.getFullYear()}
              <span aria-hidden className="mx-1.5">·</span>
              {countdown(item.day, today)}
            </span>
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Row lead={<KindMark kind={item.kind} />} label={POPOVER_COPY.kind}>{item.kind}</Row>
          <Row lead={<Icon name="notebook" size={15} />} label={POPOVER_COPY.course}>{item.course}</Row>
          {item.notes && (
            <Row lead={<Icon name="menu" size={15} />} label={POPOVER_COPY.notes}>
              <span className="whitespace-pre-wrap text-text-dim">{item.notes}</span>
            </Row>
          )}
        </div>

        {delError && (
          <p role="alert" className={cn(GRID, "m-0 text-sm text-err")} data-testid="calendar-popover-delete-error">
            <span aria-hidden />{delError}
          </p>
        )}

        {googleConnected && (
          <div className={cn(GRID, "-mx-4 -mb-1 border-t border-border px-4 pt-3")}>
            <span aria-hidden />
            <Button size="sm" className="justify-self-start" disabled={sent} onClick={() => void toGoogle()} data-testid="calendar-popover-google">
              {sent ? POPOVER_COPY.sentToGoogle : POPOVER_COPY.google}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
