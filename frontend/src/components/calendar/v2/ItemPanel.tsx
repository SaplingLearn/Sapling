"use client";
// The redesigned calendar's side-panel editor (behind `calendar_v2`), for what
// has no card to expand: a new date (More → Add a date) or an undated item
// (Set a date). A dated item is edited in its card (ItemPopover). The form is
// ItemForm, shared with the card. Save or Cancel closes it;
// Delete takes two clicks. Writes go through the calendar's routes.
import React from "react";
import { deleteAssignment, type EnrolledCourse } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { useOverlayBehaviour } from "@/components/Dialog";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { countdown, longDate, type CalItem } from "./calendarModel";
import { KindLabel, Swatch } from "./CalendarViews";
import { FORM_COPY, ItemForm, draftOf, useSave, type Draft } from "./ItemForm";
import styles from "./CalendarV2.module.css";

export const PANEL_COPY = {
  ...FORM_COPY,
  close: "Close",
  add: "Add to calendar",
  newTitle: "Add a date",
  delete: "Delete",
  confirmDelete: "Click again to delete",
  deleteFailed: "Couldn't delete that. Try again.",
} as const;

export function ItemPanel({ item, userId, courses, today, onClose, onChanged }: {
  /** The item to edit; null adds a new date. */
  item: CalItem | null;
  userId: string;
  courses: readonly EnrolledCourse[];
  today: Date;
  onClose: () => void;
  /** Something was written: reload the calendar and close. */
  onChanged: (closed: boolean) => void;
}) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  // Dialog's modal engine: scroll lock, Escape and the Tab trap (focus stays
  // in the panel while it is open). CalendarV2 hands focus back on close.
  const { panelRef, onKeyDown } = useOverlayBehaviour({ open: true, onClose, initialFocusRef: heading });
  const undated = !!item?.undated;
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(item, courses, today));
  const [delError, setDelError] = React.useState<string | null>(null);
  const firstField = React.useRef<HTMLInputElement>(null);
  const { saving, error, save } = useSave(userId, item, () => onChanged(true));
  const del = useConfirm(async () => {
    if (!item) return;
    setDelError(null);
    try {
      await deleteAssignment(item.id, userId);
      onChanged(true);
    } catch (err) {
      setDelError(humanizeError(err, PANEL_COPY.deleteFailed));
    }
  });
  React.useLayoutEffect(() => { heading.current?.focus(); }, []);
  const title = item ? item.title : PANEL_COPY.newTitle;
  return (
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden />
      <section ref={panelRef} onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-labelledby="calendar-panel-title"
        className={styles.panel} data-testid="calendar-panel">
        <div className={styles.panelHead}>
          <div className={styles.rowMain}>
            {item && (
              <div className={styles.meta}>
                <span className={styles.course}><Swatch color={item.color} />{item.course}</span>
                <KindLabel kind={item.kind} />
              </div>
            )}
            <h2 id="calendar-panel-title" ref={heading} tabIndex={-1} className={styles.panelTitle}>{title}</h2>
            {item && !undated && <p className={styles.dim}>{longDate(item.day)} · <strong>{countdown(item.day, today)}</strong></p>}
          </div>
          <Button variant="ghost" size="sm" className="size-8.5 p-0 justify-center shrink-0" aria-label={PANEL_COPY.close} onClick={onClose} data-testid="calendar-panel-close">
            <Icon name="x" size={16} />
          </Button>
        </div>

        <ItemForm draft={draft} setDraft={setDraft} courses={courses} error={error} firstRef={firstField} />

        {delError && <p role="alert" className="m-0 text-base text-err" data-testid="calendar-panel-delete-error">{delError}</p>}
        <div className={styles.panelFoot}>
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
      </section>
    </>
  );
}
