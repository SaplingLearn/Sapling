"use client";
// The calendar's side-panel editor (behind `calendar_v2`), for what has no
// card to expand: a new date (More → Add a date) or an undated item (Set a
// date). A dated item is edited in its card (ItemPopover). The panel is the
// app's Sheet (ui/Sheet: portal, slide-in, scroll lock, focus trap, Escape,
// Close); the form is ItemForm, shared with the card. Save or Cancel closes
// it; Delete takes two clicks. Writes go through the calendar's routes.
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import { Button, Sheet } from "@/components/ui";
import type { CalItem } from "./calendarModel";
import { KindLabel, Swatch } from "./CalendarViews";
import { FORM_COPY, ItemForm, draftOf, useDeleteItem, useSave, type Draft } from "./ItemForm";

export const PANEL_COPY = {
  ...FORM_COPY,
  close: "Close",
  add: "Add to calendar",
  newTitle: "Add a date",
  delete: "Delete",
  confirmDelete: "Click again to delete",
} as const;

export function ItemPanel({ item, userId, courses, today, onClose, onChanged }: {
  /** The item to edit (an undated one); null adds a new date. */
  item: CalItem | null;
  userId: string;
  courses: readonly EnrolledCourse[];
  today: Date;
  onClose: () => void;
  /** Something was written: reload the calendar and close. */
  onChanged: (closed: boolean) => void;
}) {
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(item, courses, today));
  const firstField = React.useRef<HTMLInputElement>(null);
  const { saving, error, save } = useSave(userId, item, () => onChanged(true));
  const del = useDeleteItem(userId, item, () => onChanged(true));
  return (
    <Sheet open onClose={onClose} title={item ? item.title : PANEL_COPY.newTitle} width={440}
      initialFocusRef={firstField} testid="calendar-panel">
      <div className="flex flex-col gap-5">
        {item && (
          <div className="flex flex-wrap items-center gap-2.5 text-md text-text-dim">
            <span className="inline-flex items-center gap-1.5 font-semibold text-text"><Swatch color={item.color} />{item.course}</span>
            <KindLabel kind={item.kind} />
          </div>
        )}
        <ItemForm draft={draft} setDraft={setDraft} courses={courses} error={error} firstRef={firstField} />
        {del.error && <p role="alert" className="m-0 text-base text-err" data-testid="calendar-panel-delete-error">{del.error}</p>}
        <div className="flex items-center gap-2.5 border-t border-border pt-4">
          <Button variant="primary" disabled={saving} onClick={() => void save(draft)} data-testid="calendar-panel-save">
            {saving ? PANEL_COPY.saving : item ? PANEL_COPY.save : PANEL_COPY.add}
          </Button>
          <Button onClick={onClose} data-testid="calendar-panel-cancel">{PANEL_COPY.cancel}</Button>
          {item && (
            <Button variant="danger" className="ml-auto" onClick={del.trigger} data-testid="calendar-panel-delete">
              {del.armed ? PANEL_COPY.confirmDelete : PANEL_COPY.delete}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
