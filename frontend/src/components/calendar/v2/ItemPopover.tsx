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
import { exportToGoogleCalendar, type EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { Button, Popover, PopoverAnchor, PopoverContent } from "@/components/ui";
import { CustomSelect } from "@/components/CustomSelect";
import { countdown, courseLabel, longDate, parseDay, type CalItem } from "./calendarModel";
import { KindMark } from "./CalendarViews";
import { FORM_COPY, TYPES, draftOf, useDeleteItem, useSave, type Draft } from "./ItemForm";
import { useCoverage, type CoveredConcept } from "./useCoverage";
import Link from "next/link";
import { useFlag } from "@/context/FlagsContext";
import { plural } from "@/lib/plural";
import { TIER_COLOR, TIER_LABEL, TIER_ORDER, type MasteryTier } from "@/lib/mastery";
import { flashcardsHref, studyHref } from "@/lib/toolHrefs";

export const POPOVER_COPY = {
  edit: "Edit",
  delete: "Delete",
  confirmDelete: "Delete?",
  confirmDeleteLabel: "Click again to delete",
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
  fromSyllabus: "From your syllabus",
  addedByYou: "Added by you",
  onGoogle: "On Google Calendar",
  covers: (n: number, mastered: number) => `Covers ${plural(n, "concept")}${mastered ? ` · ${mastered} mastered` : ""}`,
  more: (n: number) => `+ ${n} more`,
  reading: "Checking what it covers…",
  studyThese: "Study these",
  goStudy: "Go study",
} as const;

/** How many concepts the card lists before "+ N more". */
const CONCEPTS_SHOWN = 4;

/** What the item covers: a count, a bar of its concepts' mastery, then the
 *  concepts themselves, weakest first, each with its tier. Nothing when the
 *  course's outline links no concepts to it. */
function Coverage({ concepts, reading }: { concepts: CoveredConcept[] | null; reading: boolean }) {
  if (reading) {
    return <p className={cn(GRID, "m-0 text-sm text-text-muted")}><span aria-hidden />{POPOVER_COPY.reading}</p>;
  }
  if (!concepts || concepts.length === 0) return null;
  const count = (t: MasteryTier) => concepts.filter((c) => c.tier === t).length;
  const shown = concepts.slice(0, CONCEPTS_SHOWN);
  return (
    <section aria-label={POPOVER_COPY.covers(concepts.length, count("mastered"))} className="flex flex-col gap-1.5" data-testid="calendar-popover-coverage">
      <div className={GRID}>
        <span aria-hidden />
        <div className="flex flex-col gap-1.5">
          <p className="m-0 text-sm font-semibold text-text">{POPOVER_COPY.covers(concepts.length, count("mastered"))}</p>
          <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-bg-soft">
            {TIER_ORDER.map((t) => count(t) > 0 && (
              <span key={t} style={{ width: `${(count(t) / concepts.length) * 100}%`, background: TIER_COLOR[t] }} />
            ))}
          </div>
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {shown.map((c) => (
          <li key={c.id} className={cn(GRID, "items-center text-md leading-5")}>
            <span aria-hidden className="size-2 justify-self-center rounded-full" style={{ background: TIER_COLOR[c.tier] }} />
            <span className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="truncate text-text">{c.name}</span>
              <span className="shrink-0 text-sm text-text-dim">{TIER_LABEL[c.tier]}</span>
            </span>
          </li>
        ))}
        {concepts.length > shown.length && (
          <li className={cn(GRID, "text-sm text-text-dim")}><span aria-hidden />{POPOVER_COPY.more(concepts.length - shown.length)}</li>
        )}
      </ul>
    </section>
  );
}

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

/** The card while editing: each row's value made editable in place, Cancel
 *  and Save bottom-right. */
function CardEdit({ draft, set, courses, error, saving, onSave, onCancel }: {
  draft: Draft; set: <K extends keyof Draft>(k: K) => (v: Draft[K]) => void; courses: readonly EnrolledCourse[];
  error: string | null; saving: boolean; onSave: () => void; onCancel: () => void;
}) {
  return (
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
        <Button variant="ghost" size="sm" onClick={onCancel} data-testid="calendar-popover-cancel">{FORM_COPY.cancel}</Button>
        <Button variant="primary" size="sm" className="px-4" disabled={saving} onClick={onSave} data-testid="calendar-popover-save">
          {saving ? FORM_COPY.saving : POPOVER_COPY.save}
        </Button>
      </div>
    </>
  );
}

/** The card while viewing: the date, the details (kind, course and where the
 *  date came from, notes), what it covers, and the one way on to study. */
function CardView({ item, today, userId, googleConnected, delError }: {
  item: CalItem; today: Date; userId: string; googleConnected: boolean; delError: string | null;
}) {
  const [sent, setSent] = React.useState(false);
  const coverage = useCoverage(userId, item);
  const studyShown = useFlag("hide_study") !== "on";
  const studyLink = studyLinkFor(item, coverage, studyShown);
  const courseName = item.raw.course_name;
  const onGoogle = !!item.raw.google_event_id || sent;
  const provenance = provenanceOf(item, onGoogle);
  const toGoogle = () => exportToGoogleCalendar(userId, [item.id]).then(() => setSent(true)).catch(() => setSent(false));
  return (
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
      <div className="flex flex-col gap-2">
        <Row lead={<KindMark kind={item.kind} />} label={POPOVER_COPY.kind}>{item.kind}</Row>
        <Row lead={<Icon name="notebook" size={15} />} label={POPOVER_COPY.course}>
          {item.course}
          {courseName && courseName !== item.course && <span className="text-text-dim"> · {courseName}</span>}
          {provenance && (
            <span className="block text-sm text-text-dim" data-testid="calendar-popover-provenance">{provenance}</span>
          )}
        </Row>
        {item.notes && (
          <Row lead={<Icon name="menu" size={15} />} label={POPOVER_COPY.notes}>
            <span className="whitespace-pre-wrap text-text-dim">{item.notes}</span>
          </Row>
        )}
      </div>
      <Coverage concepts={coverage} reading={!!item.courseId && coverage === null} />
      {(studyLink || (googleConnected && !onGoogle)) && (
        <div className="flex items-center justify-end gap-2">
          {studyLink && (
            <Link href={studyLink.href} className="btn btn--link no-underline" data-testid="calendar-popover-study">{studyLink.label}</Link>
          )}
          {googleConnected && !onGoogle && (
            <Button size="sm" className="shrink-0" disabled={sent} onClick={() => void toGoogle()} data-testid="calendar-popover-google">
              {sent ? POPOVER_COPY.sentToGoogle : POPOVER_COPY.google}
            </Button>
          )}
        </div>
      )}
      {delError && (
        <p role="alert" className={cn(GRID, "m-0 text-sm text-err")} data-testid="calendar-popover-delete-error">
          <span aria-hidden />{delError}
        </p>
      )}
    </>
  );
}

/** One simple way on: the concepts it covers, in Flashcards; else the course
 *  in Study. None while reading what it covers, or with Study hidden. */
function studyLinkFor(item: CalItem, coverage: CoveredConcept[] | null, studyShown: boolean) {
  if (!studyShown || !item.courseId || coverage === null) return null;
  return coverage.length > 0
    ? { href: flashcardsHref(item.courseId, coverage.map((c) => c.name)), label: POPOVER_COPY.studyThese }
    : { href: studyHref(item.courseId), label: POPOVER_COPY.goStudy };
}

/** Where the date came from, and whether it is on Google: "From your syllabus · On Google Calendar". */
function provenanceOf(item: CalItem, onGoogle: boolean): string {
  const from = item.raw.source === "syllabus" ? POPOVER_COPY.fromSyllabus : item.raw.source === "manual" ? POPOVER_COPY.addedByYou : null;
  return [from, onGoogle ? POPOVER_COPY.onGoogle : null].filter(Boolean).join(" · ");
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

  const del = useDeleteItem(userId, item, () => onChanged(true));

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
                  <CardEdit draft={draft} set={set} courses={courses} error={error} saving={saving} onSave={() => void save(draft)} onCancel={stopEdit} />
                ) : (
                  <CardView item={item} today={today} userId={userId} googleConnected={googleConnected} delError={del.error} />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </PopoverContent>
    </Popover>
  );
}
