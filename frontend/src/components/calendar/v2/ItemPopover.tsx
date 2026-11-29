"use client";
// A dated item opened from the calendar, as a calendar app shows an event: a
// small card beside it (ui/Popover), not a panel. The page stays usable.
//
// One grid with a 20px leading column, so every line starts on the title's
// edge. Viewing:
//
//   ■  Final Project Proposal        ✎  🗑  ✕
//      Saturday, August 1, 2026 · 120 days ago
//   ◆  Exam
//   📓 CS101                 [ Add to Google Calendar ]   (when connected)
//
// Edit keeps that shape and makes it editable in place, as a calendar's quick
// edit: the title becomes an underlined field, and each row's value becomes a
// borderless control that reads as text until hovered or focused (the date
// shows as words and opens the picker). Cancel and Save sit bottom-right.
// Save writes and shows the card again; Cancel or Escape goes back.
//
// Motion: the card grows out of the item (ui/Popover), and between viewing
// and editing its height eases to the new content while the body crossfades.
// Both are off under reduced motion.
import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { deleteAssignment, exportToGoogleCalendar, type EnrolledCourse } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { Button, Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import { CustomSelect } from "@/components/CustomSelect";
import { countdown, courseLabel, longDate, parseDay, type CalItem } from "./calendarModel";
import { KindMark } from "./CalendarViews";
import { FORM_COPY, TYPES, draftOf, useSave, type Draft } from "./ItemForm";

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
  addTitle: "Add title",
  addNotes: "Add notes",
  pickDate: "Pick a date",
  save: "Save",
} as const;

/** The leading column and the gap after it: rows below the title indent by both. */
const GRID = "grid grid-cols-[20px_minmax(0,1fr)] gap-x-3";
/** A 32px icon button in the title's line. */
const ACTION = "size-8 p-0 justify-center text-text-dim hover:text-text";
/** An inline control: reads as the row's text, with a soft wash on hover and
 *  focus. The negative margin keeps its text on the title's edge. */
const INLINE =
  "-mx-2 w-[calc(100%+1rem)] rounded-sm border-0 bg-transparent px-2 py-1 text-md leading-5 text-text outline-none " +
  "hover:bg-bg-subtle focus-visible:bg-bg-subtle focus-visible:shadow-[0_0_0_2px_var(--accent-soft)] " +
  "[transition:background-color_var(--dur-fast)_var(--ease-out)]";
const EASE = [0.22, 1, 0.36, 1] as const;

function Row({ lead, label, children, editing = false }: { lead: React.ReactNode; label: string; children: React.ReactNode; editing?: boolean }) {
  return (
    <div className={cn(GRID, "items-start")}>
      <span aria-hidden className={cn("flex items-center justify-center text-text-dim", editing ? "h-7" : "h-5")}>{lead}</span>
      <div className="min-w-0 text-md leading-5 text-text">
        {!editing && <span className="sr-only">{label}: </span>}
        {children}
      </div>
    </div>
  );
}

/** The app's dropdown (CustomSelect) dressed as the row's text: no box, the
 *  same soft wash as the other inline fields on hover and focus. */
function InlineSelect({ label, value, onChange, options, testid }: {
  label: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; testid: string;
}) {
  return (
    <CustomSelect ariaLabel={label} value={value} onChange={onChange} testId={testid}
      options={options.map((o) => ({ ...o, testId: `${testid}-${o.value}` }))}
      className={cn(
        "-mx-2 w-[calc(100%+1rem)]",
        "[&>button]:border-transparent [&>button]:bg-transparent [&>button]:rounded-sm",
        "[&>button:hover]:bg-bg-subtle [&>button:focus-visible]:bg-bg-subtle [&>button:focus-visible]:outline-none",
        "[&>button:focus-visible]:shadow-[0_0_0_2px_var(--accent-soft)] [&>button[aria-expanded=true]]:bg-bg-subtle",
      )}
      triggerStyle={{ padding: "4px 8px", fontSize: 13, lineHeight: "20px" }} />
  );
}

/** The date as words; pressing it opens the browser's date picker. */
function InlineDate({ iso, onChange }: { iso: string; onChange: (iso: string) => void }) {
  const day = iso ? parseDay(iso) : null;
  return (
    <span className={cn(INLINE, "relative block cursor-pointer has-[:focus-visible]:bg-bg-subtle has-[:focus-visible]:shadow-[0_0_0_2px_var(--accent-soft)]")}>
      <span className={day ? "" : "text-text-muted"}>{day ? `${longDate(day)}, ${day.getFullYear()}` : POPOVER_COPY.pickDate}</span>
      <input type="date" aria-label={FORM_COPY.date} value={iso} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* not every browser lets a click open it */ } }}
        className="absolute inset-0 size-full cursor-pointer opacity-0" data-testid="calendar-field-date" />
    </span>
  );
}

const kindOfType = (t: string): CalItem["kind"] => (t === "exam" ? "Exam" : t === "quiz" ? "Quiz" : "Homework");

/** Height that eases to whatever its content is (ResizeObserver-measured).
 *  A callback ref: Radix mounts the card's content after this component, so
 *  the observer attaches when the element appears, not on first render. */
function useMeasuredHeight() {
  const [height, setHeight] = React.useState<number | "auto">("auto");
  const observer = React.useRef<ResizeObserver | null>(null);
  const ref = React.useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.current.observe(el);
  }, []);
  React.useEffect(() => () => observer.current?.disconnect(), []);
  return { ref, height };
}

export function ItemPopover({ item, anchor, userId, courses, today, googleConnected, onClose, onChanged }: {
  item: CalItem;
  /** The pill, card or row it was opened from: the card sits beside it. */
  anchor: HTMLElement | null;
  userId: string;
  courses: readonly EnrolledCourse[];
  today: Date;
  googleConnected: boolean;
  /** `outside`: closed by a press elsewhere (another item, say), so focus
   *  stays where that press put it instead of going back to this item. */
  onClose: (how?: "outside") => void;
  /** Something was written: reload the calendar (and close on a delete). */
  onChanged: (closed: boolean) => void;
}) {
  const reduced = useReducedMotion();
  // Radix measures the anchor through a ref-shaped object.
  const anchorRef = React.useMemo(() => ({ current: anchor }), [anchor]);
  // A press outside the card closes it; focus then belongs to what was pressed.
  const pressedOutside = React.useRef(false);
  const { ref: body, height } = useMeasuredHeight();
  const [resizing, setResizing] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(item, courses, today));
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // Each switch removes the control just used: focus moves to the title
  // field, or back to Edit.
  const titleField = React.useRef<HTMLInputElement>(null);
  const editButton = React.useRef<HTMLButtonElement>(null);
  const switched = React.useRef(false);
  React.useEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    (editing ? titleField.current : editButton.current)?.focus();
  }, [editing]);
  const startEdit = () => { setDraft(draftOf(item, courses, today)); switched.current = true; setEditing(true); };
  const { saving, error, save, reset } = useSave(userId, item, () => { onChanged(false); switched.current = true; setEditing(false); });
  const stopEdit = () => { reset(); switched.current = true; setEditing(false); };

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

  const fade = reduced ? { duration: 0 } : { duration: 0.14, ease: EASE };
  return (
    <Popover open onOpenChange={(open) => { if (!open) onClose(pressedOutside.current ? "outside" : undefined); }}>
      <PopoverAnchor virtualRef={anchorRef as React.RefObject<HTMLElement>} />
      <PopoverContent label={item.title} side="right" align="start" width="w-[22rem]" className="gap-0 p-0"
        data-testid="calendar-popover"
        // Escape closes an open dropdown list first; while editing it then goes
        // back to the card; on the card it closes it.
        onEscapeKeyDown={(e) => {
          if (document.querySelector('[data-testid="calendar-popover"] [role="listbox"]')) { e.preventDefault(); return; }
          if (editing) { e.preventDefault(); stopEdit(); }
        }}
        onPointerDownOutside={() => { pressedOutside.current = true; }}
        // Focus never goes back from here: the card also unmounts when another
        // item opens (it is swapped, not dismissed), and focusing the old item
        // then would close the new card. CalendarV2's closeItem returns focus
        // on a real dismiss (Escape, Close), and not on a press elsewhere.
        onCloseAutoFocus={(e) => e.preventDefault()}>
        {/* clips only while it resizes, so an open dropdown's list can run past the card */}
        <motion.div initial={false} animate={{ height }} transition={reduced ? { duration: 0 } : { duration: 0.22, ease: EASE }}
          style={{ overflow: resizing ? "hidden" : "visible" }}
          onAnimationStart={() => setResizing(true)} onAnimationComplete={() => setResizing(false)}>
          <div ref={body} className="flex flex-col gap-3.5 p-4 pt-3.5">
            {/* the title's line: colour · title (a field while editing) · actions */}
            <div className="flex flex-col gap-0.5">
              <div className="grid grid-cols-[20px_minmax(0,1fr)_auto] gap-x-3 items-start">
                <span aria-hidden className="mt-1.5 size-3 justify-self-center rounded-xs" style={{ background: item.color }} />
                {editing ? (
                  <input ref={titleField} aria-label={FORM_COPY.name} placeholder={POPOVER_COPY.addTitle} value={draft.title} maxLength={200}
                    onChange={(e) => set("title")(e.target.value)} data-testid="calendar-field-title"
                    className="w-full min-w-0 border-0 border-b-2 border-border bg-transparent px-0 pb-1 text-lg font-semibold leading-6 text-text outline-none placeholder:text-text-muted focus:border-accent [transition:border-color_var(--dur-fast)_var(--ease-out)]" />
                ) : (
                  <h2 className="m-0 text-lg font-semibold leading-6 text-text [overflow-wrap:anywhere]" data-testid="calendar-popover-title">{item.title}</h2>
                )}
                <div className="-mt-1 -mr-2 flex items-center">
                  {!editing && (
                    <Button ref={editButton} variant="ghost" size="sm" className={ACTION} aria-label={POPOVER_COPY.edit}
                      onClick={startEdit} data-testid="calendar-popover-edit">
                      <Icon name="pencil" size={15} />
                    </Button>
                  )}
                  {editing ? null : del.armed ? (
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
                    onClick={() => onClose()} data-testid="calendar-popover-close">
                    <Icon name="close" size={15} />
                  </Button>
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={editing ? "edit" : "view"} className="flex flex-col gap-3.5"
                initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -2 }} transition={fade}>
                {editing ? (
                  <>
                    <div className="flex flex-col gap-1.5" data-testid="calendar-panel-form">
                      <Row editing lead={<Icon name="date" size={15} />} label={FORM_COPY.date}>
                        <InlineDate iso={draft.iso} onChange={set("iso")} />
                      </Row>
                      <Row editing lead={<KindMark kind={kindOfType(draft.type)} />} label={FORM_COPY.type}>
                        <InlineSelect label={FORM_COPY.type} value={draft.type} onChange={set("type")} testid="calendar-field-type"
                          options={TYPES.map(([value, label]) => ({ value, label }))} />
                      </Row>
                      <Row editing lead={<Icon name="notebook" size={15} />} label={FORM_COPY.course}>
                        <InlineSelect label={FORM_COPY.course} value={draft.courseId} onChange={set("courseId")} testid="calendar-field-course"
                          options={courses.map((c) => ({ value: c.course_id, label: courseLabel(c) }))} />
                      </Row>
                      <Row editing lead={<Icon name="menu" size={15} />} label={FORM_COPY.notes}>
                        <textarea aria-label={FORM_COPY.notes} placeholder={POPOVER_COPY.addNotes} rows={2} value={draft.notes} maxLength={2000}
                          onChange={(e) => set("notes")(e.target.value)} className={cn(INLINE, "block resize-none placeholder:text-text-muted")}
                          data-testid="calendar-field-notes" />
                      </Row>
                      {error && (
                        <p role="alert" className={cn(GRID, "m-0 text-sm text-err")}><span aria-hidden />{error}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button variant="ghost" size="sm" onClick={stopEdit} data-testid="calendar-popover-cancel">{FORM_COPY.cancel}</Button>
                      <Button variant="primary" size="sm" className="px-4" disabled={saving} onClick={() => void save(draft)} data-testid="calendar-popover-save">
                        {saving ? FORM_COPY.saving : POPOVER_COPY.save}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* the date, tucked under the title. It is part of the body that swaps,
                        so view and edit trade places in one height change. */}
                    <p className={cn(GRID, "m-0 -mt-3 text-sm leading-5 text-text-dim")}>
                      <span aria-hidden />
                      <span>
                        {longDate(item.day)}, {item.day.getFullYear()}
                        <span aria-hidden className="mx-1.5">·</span>
                        {countdown(item.day, today)}
                      </span>
                    </p>
                    {/* the details, with Add to Google (when connected) in the bottom-right corner */}
                    <div className="flex items-end gap-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <Row lead={<KindMark kind={item.kind} />} label={POPOVER_COPY.kind}>{item.kind}</Row>
                        <Row lead={<Icon name="notebook" size={15} />} label={POPOVER_COPY.course}>{item.course}</Row>
                        {item.notes && (
                          <Row lead={<Icon name="menu" size={15} />} label={POPOVER_COPY.notes}>
                            <span className="whitespace-pre-wrap text-text-dim">{item.notes}</span>
                          </Row>
                        )}
                      </div>
                      {googleConnected && (
                        <Button size="sm" className="shrink-0" disabled={sent} onClick={() => void toGoogle()} data-testid="calendar-popover-google">
                          {sent ? POPOVER_COPY.sentToGoogle : POPOVER_COPY.google}
                        </Button>
                      )}
                    </div>
                    {delError && (
                      <p role="alert" className={cn(GRID, "m-0 text-sm text-err")} data-testid="calendar-popover-delete-error">
                        <span aria-hidden />{delError}
                      </p>
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}
