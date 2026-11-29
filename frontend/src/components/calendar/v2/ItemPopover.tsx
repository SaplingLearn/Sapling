"use client";
// A dated item opened from the calendar, as a calendar app shows an event: a
// small card beside it (ui/Popover), not a panel. It says what the item is
// (its course's colour, title, date and countdown, kind, course, notes) and
// offers Edit (the full form, ItemPanel), Delete (click twice) and, when
// Google is connected, Add to Google Calendar. The page stays usable behind it.
import React from "react";
import { deleteAssignment, exportToGoogleCalendar } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { Icon } from "@/components/Icon";
import { Button, Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import { countdown, longDate, type CalItem } from "./calendarModel";
import { KindLabel } from "./CalendarViews";

export const POPOVER_COPY = {
  edit: "Edit",
  delete: "Delete",
  confirmDelete: "Click again to delete",
  deleteFailed: "Couldn't delete that. Try again.",
  close: "Close",
  google: "Add to Google Calendar",
  sentToGoogle: "Sent to Google Calendar",
} as const;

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
      <PopoverContent label={item.title} side="right" align="start" data-testid="calendar-popover"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (editing.current) return;
          if (anchor?.isConnected) anchor.focus();
        }}>
        <div className="flex items-center justify-end gap-1 -mt-1 -mr-1">
          <Button variant="ghost" size="sm" className="size-8 p-0 justify-center" aria-label={POPOVER_COPY.edit}
            onClick={() => { editing.current = true; onEdit(); }} data-testid="calendar-popover-edit">
            <Icon name="pencil" size={14} />
          </Button>
          <Button variant="ghost" size="sm" className="size-8 p-0 justify-center" aria-label={POPOVER_COPY.close}
            onClick={onClose} data-testid="calendar-popover-close">
            <Icon name="x" size={14} />
          </Button>
        </div>

        <div className="flex items-start gap-3">
          <span aria-hidden className="mt-1.5 size-3 shrink-0 rounded-xs" style={{ background: item.color }} />
          <div className="min-w-0">
            <h2 className="m-0 text-lg font-semibold leading-snug" data-testid="calendar-popover-title">{item.title}</h2>
            <p className="m-0 mt-0.5 text-sm text-text-dim">
              {longDate(item.day)}, {item.day.getFullYear()} · {countdown(item.day, today)}
            </p>
          </div>
        </div>

        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 items-center text-sm">
          <dt className="sr-only">Kind</dt>
          <dd className="m-0 col-span-2"><KindLabel kind={item.kind} /></dd>
          <dt className="text-text-dim">Course</dt>
          <dd className="m-0 font-semibold">{item.course}</dd>
          {item.notes && <>
            <dt className="text-text-dim">Notes</dt>
            <dd className="m-0 whitespace-pre-wrap">{item.notes}</dd>
          </>}
        </dl>

        {delError && <p role="alert" className="m-0 text-sm text-err" data-testid="calendar-popover-delete-error">{delError}</p>}
        <div className="flex items-center gap-2 pt-1">
          {googleConnected && (
            <Button size="sm" disabled={sent} onClick={() => void toGoogle()} data-testid="calendar-popover-google">
              {sent ? POPOVER_COPY.sentToGoogle : POPOVER_COPY.google}
            </Button>
          )}
          <Button variant="danger" size="sm" className="ml-auto" onClick={del.trigger} data-testid="calendar-popover-delete">
            {del.armed ? POPOVER_COPY.confirmDelete : POPOVER_COPY.delete}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
